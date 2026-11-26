import {spawn, type ChildProcess} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {Readable} from 'node:stream';
import express, {type NextFunction, type Request, type Response} from 'express';
import {createServer as createViteServer} from 'vite';
import {createLiveApiRouter} from './src/server/liveApi';

function resolveServerPort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (
    process.env.NODE_ENV === 'production' &&
    Number.isFinite(envPort) &&
    envPort > 0 &&
    envPort !== nginxPort
  ) {
    return envPort;
  }
  return Number(process.env.DEFAULT_APP_PORT || 3000);
}

const PORT = resolveServerPort();
const FASTAPI_HOST = '127.0.0.1';
// Default to 8001 so FastAPI never collides with platform control-plane services on port 8000.
const FASTAPI_PORT = Number(process.env.FASTAPI_PORT || 8001);
const BACKEND_DIR = path.resolve(process.cwd(), 'airsense', 'backend');
const DB_PATH = path.join(BACKEND_DIR, 'airsense.db');

let backendProc: ChildProcess | null = null;
let fastApiReady = false;

async function isFastApiHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`http://${FASTAPI_HOST}:${FASTAPI_PORT}/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as {status?: string; version?: string};
    return data.status === 'ok' && typeof data.version === 'string';
  } catch {
    return false;
  }
}

async function maybeStartPythonBackend(): Promise<void> {
  if (await isFastApiHealthy()) {
    fastApiReady = true;
    return;
  }

  const venvUvicorn = path.join(BACKEND_DIR, '.venv', 'bin', 'uvicorn');
  if (!fs.existsSync(venvUvicorn)) {
    fastApiReady = false;
    console.log('[server] Python .venv not present; serving AirSense live Node API directly.');
    return;
  }

  try {
    backendProc = spawn(
      venvUvicorn,
      ['airsense.api.main:app', '--host', FASTAPI_HOST, '--port', String(FASTAPI_PORT)],
      {
        cwd: BACKEND_DIR,
        env: {
          ...process.env,
          PYTHONPATH: path.join(BACKEND_DIR, 'src'),
          DATABASE_URL: process.env.DATABASE_URL || `sqlite:///${DB_PATH}`,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    backendProc.on('error', (err) => {
      console.warn(`[fastapi] spawn failed (${err.message}); falling back to live Node API.`);
      backendProc = null;
      fastApiReady = false;
    });

    backendProc.stdout?.on('data', (chunk: Buffer) => {
      process.stdout.write(`[fastapi] ${chunk.toString()}`);
    });
    backendProc.stderr?.on('data', (chunk: Buffer) => {
      process.stderr.write(`[fastapi] ${chunk.toString()}`);
    });
    backendProc.on('exit', (code) => {
      console.warn(`[fastapi] exited with code ${code}; falling back to live Node API.`);
      backendProc = null;
      fastApiReady = false;
    });

    for (let i = 0; i < 30; i += 1) {
      if (!backendProc) return;
      if (await isFastApiHealthy()) {
        fastApiReady = true;
        console.log(`[server] Connected to Python FastAPI backend on :${FASTAPI_PORT}`);
        return;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  } catch (err) {
    console.warn(`[fastapi] startup error: ${String(err)}`);
    fastApiReady = false;
  }
}

function proxyToFastApi(req: Request, res: Response, next: NextFunction): void {
  if (!fastApiReady) {
    next();
    return;
  }

  const targetPath = req.originalUrl.replace(/^\/api/, '') || '/';
  const headers: http.OutgoingHttpHeaders = {...req.headers};
  headers.host = `${FASTAPI_HOST}:${FASTAPI_PORT}`;

  const proxyReq = http.request(
    {
      hostname: FASTAPI_HOST,
      port: FASTAPI_PORT,
      path: targetPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode || 502);
      for (const [k, v] of Object.entries(proxyRes.headers)) {
        if (v !== undefined) res.setHeader(k, v);
      }
      if ((proxyRes.headers['content-type'] || '').includes('text/event-stream')) {
        res.flushHeaders();
      }
      proxyRes.pipe(res);
    },
  );

  proxyReq.on('error', () => {
    fastApiReady = false;
    if (!res.headersSent) {
      next();
    } else {
      res.end();
    }
  });

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    Readable.from(req).pipe(proxyReq);
  } else {
    proxyReq.end();
  }
}

async function startServer(): Promise<void> {
  void maybeStartPythonBackend();

  const app = express();
  const liveApiRouter = createLiveApiRouter();

  // Prefer Python FastAPI when running on FASTAPI_PORT; seamlessly fall back to live Express API.
  app.use('/api', proxyToFastApi, liveApiRouter);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`AirSense server running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    if (backendProc) {
      backendProc.kill('SIGTERM');
    }
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void startServer();

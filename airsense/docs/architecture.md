# AirSense System Architecture

```mermaid
flowchart LR
  subgraph Sources["External Data Sources"]
    OAQ["OpenAQ v3\n(Station Ground Truth)"]
    OMAQ["Open-Meteo Air Quality\n(Gridded Features + Fallback)"]
    OMW["Open-Meteo Weather & Archive\n(Temp, RH, Wind, Pressure, Precip)"]
  end

  subgraph Backend["Python 3.11 FastAPI + ML Core"]
    ING["Ingest & Quality Gate\n(drop <0, >1000, 12h+ stuck, ffill<=3h)"]
    DB[(SQLite / PostgreSQL\nstations, readings, weather,\nforecasts, subscriptions)]
    FEAT["Causal Feature Builder\n(lags, rolling, wind sin/cos, Diwali)"]
    ML["Direct Multi-Horizon Models\n(Persistence, Naive, Ridge, XGBoost, LSTM)"]
    SVC["Deterministic Services\n(Locality Resolver, CPCB AQI, Advice, Best-Time)"]
    AG["Gemini Flash Agent\n(4 Typed Tools, 5-Step Cap, SSE)"]
    BOT["Telegram Bot + Hourly Notifier\n(12h Alert Cooldown)"]
  end

  subgraph Frontend["React + TypeScript + Tailwind"]
    UI["6-View Web App\n(Dashboard, Chat, Map, Alerts, Insights, Onboarding)"]
  end

  OAQ --> ING
  OMAQ --> ING
  OMW --> ING
  ING --> DB
  DB --> FEAT --> ML --> DB
  DB --> SVC
  SVC --> AG
  SVC --> BOT
  SVC --> UI
  AG -->|SSE /chat| UI
```

## Key Design Boundaries
- **Tool-Only Numerics**: Gemini Flash (`gemini-4-hydrogen`) runs strictly server-side behind `/chat` and quotes numbers exclusively from `get_aqi`, `get_forecast`, `get_health_advice`, and `best_time_window`.
- **Zero Future Leakage**: Feature generation at `t` uses strictly `<= t` pollutant lags and meteorological observations; targets `y(t+h)` are trained independently per horizon `{1, 6, 12, 24, 48}` without recursive forecasting.
- **Deterministic Health Guidance**: All advice tiers (`Good` through `Severe` × 6 health profiles) come from a fixed CPCB/WHO matrix with `"Not medical advice."` disclosures.

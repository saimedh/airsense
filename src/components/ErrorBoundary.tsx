import {Component, type ErrorInfo, type ReactNode} from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(error.message) as {error?: string; operationType?: string};
      if (parsed.error) {
        readable = parsed.error.includes('Missing or insufficient permissions')
          ? 'Your account does not have permission for that household record. Try signing in again.'
          : parsed.error;
      }
    } catch {
      // Standard Error message
    }
    return {hasError: true, message: readable};
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('AirSense ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0C0C0B] text-stone-950 dark:text-stone-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-6 space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-rose-600 dark:text-rose-400">
              AirSense Recovery
            </div>
            <h1 className="font-display text-xl font-medium">
              Something interrupted this view
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({hasError: false, message: ''})}
              className="px-4 py-2 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
            >
              Restore Workspace
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

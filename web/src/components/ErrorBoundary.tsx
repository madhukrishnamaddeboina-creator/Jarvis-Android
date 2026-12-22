import { Component, type ErrorInfo, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorId: string | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, errorId: null };

  static getDerivedStateFromError(): State {
    return { hasError: true, errorId: crypto.randomUUID() };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Best-effort report. RLS allows admin-only insert; swallow any failure.
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session) return;
        await supabase.from('marketing_logs').insert({
          item_id: null,
          channel: 'system',
          status: 'failed',
          generated_copy: null,
          response_meta: {
            kind: 'ui_error',
            message: error?.message?.slice(0, 500) || 'unknown',
            componentStack: (info.componentStack || '').slice(0, 1000),
            errorId: this.state.errorId,
          },
        });
      } catch {
        // ignore
      }
    })();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center">
            <div className="text-3xl mb-3">⚠️</div>
            <h1 className="text-xl font-semibold">Something went wrong</h1>
            <p className="mt-2 text-sm text-slate-400">
              The page hit an unexpected error. Your data is safe. Try reloading.
            </p>
            {this.state.errorId && (
              <p className="mt-2 text-xs text-slate-500">Error ID: {this.state.errorId}</p>
            )}
            <div className="mt-5 flex gap-3 justify-center">
              <button
                className="rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-sm font-medium"
                onClick={() => window.location.reload()}
              >
                Reload
              </button>
              <button
                className="rounded-lg bg-slate-800 hover:bg-slate-700 px-4 py-2 text-sm font-medium"
                onClick={() => {
                  window.location.hash = '';
                  this.setState({ hasError: false, errorId: null });
                }}
              >
                Go to storefront
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

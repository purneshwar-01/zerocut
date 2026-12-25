import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "@/lib/sentry";

interface Props {
  children: ReactNode;
  variant?: "app" | "studio";
}
interface State {
  error: Error | null;
}

/* Paper & Ink themed crash guard. Wraps the whole app and <StudioApp />. */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ZeroCut crashed:", error, info.componentStack);
    reportError(error, { variant: this.props.variant ?? "app" });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const studio = this.props.variant === "studio";
    return (
      <div className="min-h-screen grid place-items-center bg-paper text-ink px-5">
        <div className="card-ink max-w-lg w-full p-8 text-center">
          <div className="font-mono text-xs font-bold uppercase tracking-[0.25em] text-brand mb-3">
            {studio ? "studio crashed" : "something broke"}
          </div>
          <h1 className="font-display font-extrabold text-4xl leading-tight">
            This take got cut.
          </h1>
          <p className="text-dune-600 text-base mt-4 leading-relaxed break-words">
            {error.message || "An unexpected error interrupted the editor."}{" "}
            Your saved projects are safe in this browser — reload and reopen them
            from the Library.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <button
              onClick={() => window.location.reload()}
              className="btn btn-primary px-6 py-3 text-sm"
            >
              {studio ? "Reload Studio" : "Reload page"}
            </button>
            <a href="/" className="btn btn-ghost px-6 py-3 text-sm">
              Back home
            </a>
          </div>
        </div>
      </div>
    );
  }
}

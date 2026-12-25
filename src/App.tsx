import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import ErrorBoundary from "@/components/ErrorBoundary";
import { AuthProvider } from "@/lib/auth";
import Landing from "@/pages/Landing";
import NotFound from "@/pages/NotFound";

// Lazy-load the heavy Studio bundle so Landing stays ultra-lightweight
const Studio = lazy(() => import("@/pages/Studio"));

function StudioLoadingFallback() {
  return (
    <div className="min-h-screen bg-ink text-cream flex flex-col items-center justify-center gap-3 p-6">
      <img src="/icon.svg" alt="ZeroCut" className="w-10 h-10" />
      <div className="font-display font-bold text-lg tracking-tight">
        Opening Zero<span className="text-accent">Cut</span> Studio…
      </div>
      <div className="font-mono text-xs text-dune-400">
        Loading local editor — nothing is uploaded
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary variant="app">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route
              path="/studio"
              element={
                <Suspense fallback={<StudioLoadingFallback />}>
                  <Studio />
                </Suspense>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

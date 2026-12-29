import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import ErrorBoundary from "@/components/ErrorBoundary";
import { AuthProvider } from "@/lib/auth";
import Landing from "@/pages/Landing";
import NotFound from "@/pages/NotFound";

// Lazy-load secondary routes so the Landing bundle stays ultra-lightweight
const Studio = lazy(() => import("@/pages/Studio"));
const Privacy = lazy(() => import("@/pages/Privacy"));
const Terms = lazy(() => import("@/pages/Terms"));
const Refund = lazy(() => import("@/pages/Refund"));
const Billing = lazy(() => import("@/pages/Billing"));
const DeleteAccount = lazy(() => import("@/pages/DeleteAccount"));

function RouteFallback({ dark = false }: { dark?: boolean }) {
  return (
    <div
      className={`min-h-screen flex flex-col items-center justify-center gap-3 p-6 ${
        dark ? "bg-ink text-cream" : "bg-paper text-ink"
      }`}
    >
      <img src="/icon.svg" alt="ZeroCut" className="w-10 h-10" />
      <div className="font-display font-bold text-lg tracking-tight">
        Loading Zero<span className={dark ? "text-accent" : "text-brand"}>Cut</span>…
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
                <Suspense fallback={<RouteFallback dark />}>
                  <Studio />
                </Suspense>
              }
            />
            <Route
              path="/privacy"
              element={
                <Suspense fallback={<RouteFallback />}>
                  <Privacy />
                </Suspense>
              }
            />
            <Route
              path="/terms"
              element={
                <Suspense fallback={<RouteFallback />}>
                  <Terms />
                </Suspense>
              }
            />
            <Route
              path="/refund"
              element={
                <Suspense fallback={<RouteFallback />}>
                  <Refund />
                </Suspense>
              }
            />
            <Route
              path="/billing"
              element={
                <Suspense fallback={<RouteFallback />}>
                  <Billing />
                </Suspense>
              }
            />
            <Route
              path="/delete-account"
              element={
                <Suspense fallback={<RouteFallback />}>
                  <DeleteAccount />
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

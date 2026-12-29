import ErrorBoundary from "@/components/ErrorBoundary";
import StudioApp from "@/components/studio/StudioApp";

/* ZeroCut V3.0A: 100% Free Forever · No Login · Opens Studio directly on-device. */
export default function Studio() {
  return (
    <ErrorBoundary variant="studio">
      <StudioApp />
    </ErrorBoundary>
  );
}

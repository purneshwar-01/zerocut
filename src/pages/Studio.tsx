import ErrorBoundary from "@/components/ErrorBoundary";
import StudioApp from "@/components/studio/StudioApp";

export default function Studio() {
  return (
    <ErrorBoundary variant="studio">
      <StudioApp />
    </ErrorBoundary>
  );
}

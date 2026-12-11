export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 pt-6" aria-busy="true" aria-label="Loading">
      <div className="h-8 w-40 animate-pulse rounded-xl bg-muted" />
      <div className="h-32 animate-pulse rounded-2xl bg-muted" />
      <div className="h-32 animate-pulse rounded-2xl bg-muted" />
    </div>
  );
}

export function PageHeader({ title, description, action, kicker }: { title: string; description?: string; action?: React.ReactNode; kicker?: string }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
      <div>
        {kicker && <p className="mb-2 font-mono text-xs text-muted-foreground">{kicker}</p>}
        <h1 className="font-display text-5xl font-black leading-[0.9] sm:text-6xl">{title}</h1>
        {description && <p className="mt-3 max-w-xl text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

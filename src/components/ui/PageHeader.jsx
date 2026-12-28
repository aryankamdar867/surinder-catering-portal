export default function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <header className="mb-8 flex flex-col gap-4 border-b border-ivory-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && (
          <p className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.22em] text-gold-600">
            <span className="h-px w-6 bg-gold-500" aria-hidden="true" />
            {eyebrow}
          </p>
        )}
        <h1 className="mt-2 text-4xl font-semibold text-maroon-800 sm:text-5xl">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-ink-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
    </header>
  )
}

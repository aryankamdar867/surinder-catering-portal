/** One line of the owner's "Delivery of version N" card: icon, label, details and an action. */
export default function DeliveryRow({ icon: Icon, tone, label, children, action }) {
  const color = { good: 'text-maroon-700', bad: 'text-danger-700', muted: 'text-ink-400', whatsapp: 'text-[#177a40]' }[tone]
  return (
    <div className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <Icon className={`size-5 shrink-0 ${color}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-ink-900">{label}</p>
        <div className="break-words text-ink-500">{children}</div>
      </div>
      {action}
    </div>
  )
}

import { Link } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { cn } from '@/utils/cn.js'

const variants = {
  primary: 'bg-maroon-800 text-ivory-50 hover:bg-maroon-700 shadow-sm shadow-maroon-900/15 hover:shadow-md hover:shadow-maroon-900/15',
  secondary: 'bg-ivory-50 text-maroon-800 border border-ivory-300 hover:border-maroon-700 hover:bg-maroon-50',
  accent: 'bg-gold-500 text-maroon-900 hover:bg-gold-400 shadow-sm shadow-gold-700/15',
  ghost: 'text-maroon-800 hover:bg-maroon-50',
  danger: 'bg-danger-50 text-danger-700 hover:bg-danger-600 hover:text-ivory-50',
}

const sizes = {
  sm: 'h-9 px-3.5 text-sm pointer-coarse:h-11', // 44px tap target on touch screens
  md: 'h-11 px-5 text-sm',
  lg: 'h-12 px-7 text-base',
}

/**
 * Shared button. Renders a <Link> when `to` is given, otherwise a <button>.
 */
export default function Button({
  as,
  to,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className,
  children,
  ...props
}) {
  const classes = cn(
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold tracking-wide',
    'transition-[color,background-color,border-color,box-shadow] duration-200 disabled:pointer-events-none disabled:opacity-50',
    variants[variant],
    sizes[size],
    className,
  )

  const content = (
    <>
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </>
  )

  if (to) {
    return (
      <Link to={to} className={classes} {...props}>
        {content}
      </Link>
    )
  }

  const Component = as ?? 'button'
  return (
    <Component className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {content}
    </Component>
  )
}

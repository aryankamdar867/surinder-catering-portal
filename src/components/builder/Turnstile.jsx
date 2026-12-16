import { useEffect, useRef } from 'react'

// Cloudflare Turnstile (CAPTCHA). The token is verified by /api/public-enquiry on the server.
// VITE_TURNSTILE_SITE_KEY is a PUBLIC site key. Without it (local development) Cloudflare's
// documented always-pass test key is used, which only works with the test secret on the server.
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || '1x00000000000000000000AA'
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

let loading = null
function loadScript() {
  if (window.turnstile) return Promise.resolve()
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.async = true
    s.onload = resolve
    s.onerror = () => {
      loading = null
      reject(new Error('Security check could not load'))
    }
    document.head.appendChild(s)
  })
  return loading
}

/** Renders the widget; calls onToken(token) when solved and onToken('') when it expires. */
export default function Turnstile({ onToken, onError, resetKey = 0 }) {
  const ref = useRef(null)
  const cb = useRef({ onToken, onError })
  useEffect(() => {
    cb.current = { onToken, onError }
  })

  useEffect(() => {
    let widget = null
    let cancelled = false
    loadScript().then(
      () => {
        if (cancelled || !ref.current) return
        widget = window.turnstile.render(ref.current, {
          sitekey: SITE_KEY,
          callback: (t) => cb.current.onToken(t),
          'expired-callback': () => cb.current.onToken(''),
          'error-callback': () => cb.current.onError?.(),
        })
      },
      () => cb.current.onError?.(),
    )
    return () => {
      cancelled = true
      if (widget !== null) window.turnstile?.remove(widget)
    }
  }, [resetKey])

  // No fixed height: the widget sizes itself (a non-interactive challenge takes no space).
  return <div ref={ref} data-security-check />
}

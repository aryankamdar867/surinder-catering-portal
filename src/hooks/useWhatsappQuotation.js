import { useAsync } from '@/hooks/useAsync.js'
import { getCustomerPhone, getPackageVersion } from '@/services/quotationService.js'
import { quotationShareStatus, quotationWhatsapp } from '@/utils/quotationWhatsapp.js'

async function load(quotation, version) {
  const [customer, pkg] = await Promise.all([
    quotation.customer_id ? getCustomerPhone(quotation.customer_id) : null,
    version.pricing_mode === 'package' ? getPackageVersion(version.id) : null,
  ])
  return { customer, functions: pkg?.functions ?? [] }
}

/**
 * Owner: the "Send via WhatsApp" link for a quotation's current sent version.
 * Returns { href, message, phone, reason, loading }; `href` is null (with a `reason`) when the
 * quotation isn't approved and valid, or the customer has no valid Indian mobile number.
 * Only reads data: the customer's registered phone and the package functions.
 */
export function useWhatsappQuotation(quotation, version) {
  const share = quotationShareStatus(quotation, version)
  const { data, error, loading } = useAsync(
    () => (share.ok ? load(quotation, version) : Promise.resolve(null)),
    [quotation.id, version?.id, share.ok],
  )
  if (!share.ok) return { href: null, reason: share.reason, loading: false }
  if (loading && !data) return { href: null, reason: null, loading: true }
  if (error) return { href: null, reason: "Couldn't load the customer's number", loading: false }
  return { ...quotationWhatsapp({ quotation, version, ...data, origin: window.location.origin }), loading: false }
}

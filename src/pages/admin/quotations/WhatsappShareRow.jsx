import { useState } from 'react'
import { toast } from 'sonner'
import Button from '@/components/ui/Button.jsx'
import { useAsync } from '@/hooks/useAsync.js'
import { useWhatsappQuotation } from '@/hooks/useWhatsappQuotation.js'
import { fetchQuotationPdf, saveBlob } from '@/services/quotationService.js'
import { getErrorMessage } from '@/utils/errors.js'
import { canSharePdf, pdfFile, sharePdf } from '@/utils/sharePdf.js'
import { WHATSAPP_LINK_ATTRS } from '@/utils/whatsapp.js'
import Row from './DeliveryRow.jsx'

/** The WhatsApp glyph (the brand mark isn't in lucide). Inherits the text colour. */
function WhatsAppIcon({ className = 'size-4' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true" focusable="false">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  )
}

// WhatsApp green, darkened so white text passes WCAG AA (5.4:1); keeps the portal's pill shape.
const GREEN = 'bg-[#177a40] text-white hover:bg-[#12653a] shadow-sm shadow-[#177a40]/20 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#177a40]'
const LABEL = 'Send via WhatsApp'

// The same generated PDF the Download button gets (/api/quotation-pdf, with the admin's session).
// Sent versions never change, so one fetch per version is reused for sharing and downloading.
const pdfCache = new Map()
function preparePdf(quotationId, versionId) {
  if (!pdfCache.has(versionId)) {
    const pending = fetchQuotationPdf(quotationId, versionId)
    pending.catch(() => pdfCache.delete(versionId))
    pdfCache.set(versionId, pending)
  }
  return pdfCache.get(versionId)
}

const openChat = (href) => window.open(href, '_blank', 'noopener,noreferrer')
const formatPhone = (p) => `+${p.slice(0, 2)} ${p.slice(2, 7)} ${p.slice(7)}`

/**
 * Owner: "Send via WhatsApp" for the current approved version.
 *  - Phones and tablets (and desktops with a system share sheet): the native share sheet opens
 *    with the quotation PDF and the message; the admin picks WhatsApp and the customer's chat.
 *  - Elsewhere: the customer's chat opens in a new tab with the message filled in and the PDF is
 *    downloaded, so the admin can attach it.
 * Either way the admin presses Send in WhatsApp; nothing is sent from here and no link to the PDF
 * is created.
 */
export default function WhatsappShareRow({ quotation, version }) {
  const state = useWhatsappQuotation(quotation, version)
  const [shareMode] = useState(() => canSharePdf())
  const [retried, setRetried] = useState(false)
  const ready = Boolean(state.href)
  const pdf = useAsync(
    () => (shareMode && ready ? preparePdf(quotation.id, version.id) : Promise.resolve(null)),
    [quotation.id, version.id, shareMode, ready],
  )
  const canShareNow = shareMode && ready && Boolean(pdf.data) && !pdf.error

  function downloadForChat() {
    const id = toast.loading('Downloading the quotation PDF…')
    preparePdf(quotation.id, version.id)
      .then(({ blob, filename }) => {
        saveBlob(blob, filename)
        toast.success('PDF downloaded. Attach it in the WhatsApp chat, then press Send.', { id })
      })
      .catch((err) => toast.error(getErrorMessage(err), { id }))
  }

  function fallBack() {
    saveBlob(pdf.data.blob, pdf.data.filename)
    openChat(state.href)
    toast.info('Sharing isn’t available here, so the PDF was downloaded. Attach it in the WhatsApp chat, then press Send.', {
      action: { label: 'Open chat', onClick: () => openChat(state.href) },
    })
  }

  function share() {
    // share() must start inside the tap, so the PDF was prepared in advance.
    const result = sharePdf({ file: pdfFile(pdf.data.blob, pdf.data.filename), text: state.message, title: quotation.quotation_number })
    // A safety net for apps that drop the text when a file is shared (WhatsApp on some iPhones).
    const copied = Promise.resolve()
      .then(() => navigator.clipboard.writeText(state.message))
      .then(() => true, () => false)
    result.then(async (outcome) => {
      if (outcome === 'shared') {
        setRetried(false)
        toast.success(
          (await copied)
            ? 'Shared. Check the message in WhatsApp and press Send. If the text is missing, paste it: it’s copied.'
            : 'Shared. Check the message in WhatsApp and press Send.',
        )
      } else if (outcome === 'retry' && !retried) {
        setRetried(true)
        toast.info(`Tap “${LABEL}” again to share the PDF.`)
      } else if (outcome !== 'cancelled') {
        fallBack()
      }
    })
  }

  let action
  let text
  if (!ready) {
    action = (
      <Button size="sm" className={GREEN} disabled loading={state.loading} title={state.reason ?? undefined}>
        {!state.loading && <WhatsAppIcon />}
        {LABEL}
      </Button>
    )
    text = state.loading ? 'Checking the customer’s number…' : state.reason
  } else if (shareMode && !pdf.error) {
    action = (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" className={GREEN} onClick={share} loading={!canShareNow} title={canShareNow ? undefined : 'Preparing the PDF…'}>
          {canShareNow && <WhatsAppIcon />}
          {canShareNow ? LABEL : 'Preparing PDF…'}
        </Button>
        <Button as="a" href={state.href} {...WHATSAPP_LINK_ATTRS} variant="ghost" size="sm" onClick={downloadForChat}>
          Open chat &amp; download PDF
        </Button>
      </div>
    )
    text = (
      <>
        Shares the quotation PDF with the message through your device’s share sheet: choose WhatsApp, then{' '}
        {formatPhone(state.phone)}’s chat, and press Send.
      </>
    )
  } else {
    action = (
      <Button as="a" href={state.href} {...WHATSAPP_LINK_ATTRS} size="sm" className={GREEN} onClick={downloadForChat}>
        <WhatsAppIcon />
        {LABEL}
      </Button>
    )
    text = (
      <>
        Opens a chat with {formatPhone(state.phone)} with the message filled in, and downloads the quotation PDF. Attach the PDF
        in WhatsApp, then press Send.
        {pdf.error && <span className="block text-xs text-ink-400">The PDF couldn’t be prepared for sharing ({getErrorMessage(pdf.error)}).</span>}
      </>
    )
  }

  return (
    <Row icon={WhatsAppIcon} tone={ready ? 'whatsapp' : 'muted'} label="WhatsApp" action={action}>
      {text}
    </Row>
  )
}

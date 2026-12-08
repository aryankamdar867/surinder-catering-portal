import { createClient } from '@supabase/supabase-js'
import { loadQuotationVersion, UUID_RE } from './_lib/quotationData.js'
import { pdfFilename, renderQuotationPdf } from './_lib/quotationPdf.js'

// GET /api/quotation-pdf?quotation=<uuid>&version=<uuid> – one quotation version as a PDF.
//
// Guarantees:
//  * Only signed-in users can call it (Supabase session token in the Authorization header).
//  * Every row is read WITH THE CALLER'S TOKEN, so RLS decides access: customers get only
//    sent (or superseded) versions of their own quotations; the owner can also preview drafts.
//    No secret key is used here.
//  * Anything the caller can't see is a plain 404, so the endpoint never reveals whether a
//    quotation exists.
//  * Amounts are the totals saved by the database; the PDF never recalculates them.

const fail = (status, error) =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

export async function GET(request) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!supabaseUrl || !supabaseKey) {
    console.error('quotation-pdf: Supabase settings are missing')
    return fail(503, "PDF downloads aren't available right now. Please try again later.")
  }

  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return fail(401, 'Please sign in to download the quotation.')

  const params = new URL(request.url).searchParams
  const quotationId = params.get('quotation') ?? ''
  const versionId = params.get('version') ?? ''
  if (!UUID_RE.test(quotationId) || !UUID_RE.test(versionId)) return fail(400, 'Invalid quotation link.')

  const supabase = createClient(supabaseUrl, supabaseKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: auth, error: authError } = await supabase.auth.getUser(token)
  if (authError || !auth?.user) return fail(401, 'Your session has expired. Please sign in again.')

  let loaded
  try {
    loaded = await loadQuotationVersion(supabase, quotationId, versionId)
  } catch (error) {
    console.error('quotation-pdf: query failed', error.code, error.message)
    return fail(502, "We couldn't load the quotation. Please try again.")
  }
  if (!loaded) return fail(404, 'Quotation not found.')
  const { quotation, version, enquiry, event } = loaded

  let pdf
  try {
    pdf = await renderQuotationPdf({ quotation, version, enquiry, event })
  } catch (err) {
    console.error('quotation-pdf: render failed', err?.stack ?? err)
    return fail(500, "We couldn't create the PDF. Please try again.")
  }

  return new Response(pdf, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${pdfFilename(quotation, version)}"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

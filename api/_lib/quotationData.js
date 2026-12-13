// Loads one quotation version with everything the PDF needs. Shared by /api/quotation-pdf
// (portal download) and /api/quotation-email (emailed copy), so both produce the same PDF.
// `supabase` must be a client carrying the caller's own token: RLS decides what is visible.

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const VERSION_COLUMNS =
  'id, quotation_id, version_number, status, pricing_mode, guest_count, per_person_rate, items_total, subtotal, ' +
  'additional_charges, additional_charges_total, discount_type, discount_value, discount_amount, taxable_amount, ' +
  'gst_rate, gst_amount, total_amount, advance_amount, balance_amount, terms, notes_to_customer, valid_until, sent_at, pricing_pending, ' +
  'items:quotation_items(dish_name, description, category_name, unit_price, pricing_unit, quantity, line_total, sort_order, quotation_function_id), ' +
  'functions:quotation_functions(id, name, function_date, function_time, guest_count, food_preference, package_name, rate, ' +
  'billable_guests, package_amount, addons_amount, adjustment, adjustment_note, total, pricing_pending, notes, sort_order, ' +
  'lines:quotation_addon_lines(name, pricing_method, is_included, unit_price, quantity, amount, sort_order))'

const QUOTATION_COLUMNS =
  'id, quotation_number, status, approval_status, customer_id, current_version_id, responded_at, ' +
  'enquiry:enquiries(enquiry_number, contact_name, contact_phone, contact_email, company_name, gst_number, address, ' +
  'event:event_details(event_type, event_type_other, event_date, event_time, venue_name, venue_address, service_type))'

/**
 * Resolves to { quotation, version, enquiry, event } or null when the caller can't see it.
 * Throws the Supabase error when a query fails.
 */
export async function loadQuotationVersion(supabase, quotationId, versionId) {
  const [quotationResult, versionResult] = await Promise.all([
    supabase.from('quotations').select(QUOTATION_COLUMNS).eq('id', quotationId).maybeSingle(),
    supabase.from('quotation_versions').select(VERSION_COLUMNS).eq('id', versionId).eq('quotation_id', quotationId).maybeSingle(),
  ])
  for (const { error } of [quotationResult, versionResult]) if (error) throw error
  const quotation = quotationResult.data
  const version = versionResult.data
  if (!quotation || !version) return null
  const enquiry = quotation.enquiry
  const event = Array.isArray(enquiry?.event) ? enquiry.event[0] : enquiry?.event
  return { quotation, version, enquiry, event }
}

import { supabase } from '@/lib/supabase.js'

// Manual advance payments. Only active admins record or void (database functions);
// assigned salespersons can read. Payments are never edited or deleted.

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

export async function getPayments(enquiryId) {
  const [payments, summary] = await Promise.all([
    run(supabase.from('advance_payments').select('id, amount, paid_on, method, reference, notes, recorded_at, voided_at, void_reason, recorder:profiles!advance_payments_recorded_by_fkey(full_name)').eq('enquiry_id', enquiryId).order('paid_on')),
    run(supabase.from('event_payment_summary').select('quotation_id, quotation_total, paid_amount, balance_amount').eq('enquiry_id', enquiryId).maybeSingle()),
  ])
  return { payments, summary }
}

export function recordPayment(enquiryId, { amount, paidOn, method, reference, notes }) {
  return run(supabase.rpc('record_advance_payment', { p_enquiry_id: enquiryId, p_amount: String(amount), p_paid_on: paidOn, p_method: method, p_reference: reference || null, p_notes: notes || null }))
}

export function voidPayment(paymentId, reason) {
  return run(supabase.rpc('void_advance_payment', { p_payment_id: paymentId, p_reason: reason }))
}

export function listPaymentSummaries() {
  return run(supabase.from('event_payment_summary').select('enquiry_id, quotation_total, paid_amount, balance_amount').not('quotation_id', 'is', null))
}

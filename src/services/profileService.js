import { supabase } from '@/lib/supabase.js'

const PROFILE_COLUMNS =
  'id, email, full_name, phone, address, company_name, gst_number, role, is_active, created_at, updated_at, ' +
  'whatsapp_opt_in, whatsapp_consent_at, whatsapp_consent_source, whatsapp_withdrawn_at'

// Columns a user may edit. `role`, `is_active`, `email` and WhatsApp consent are protected by the database.
const EDITABLE = ['full_name', 'phone', 'address', 'company_name', 'gst_number']

export async function fetchProfile(userId) {
  const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).single()
  if (error) throw error
  return data
}

export async function updateProfile(userId, changes) {
  const payload = Object.fromEntries(Object.entries(changes).filter(([key]) => EDITABLE.includes(key)))
  const { data, error } = await supabase
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select(PROFILE_COLUMNS)
    .single()
  if (error) throw error
  return data
}

/**
 * Give or withdraw the signed-in user's own WhatsApp consent. `phone` is the number they were
 * shown when agreeing; it is saved to the profile if the profile has none.
 * Returns the profile's phone and whatsapp_* columns, to merge into the loaded profile.
 */
export async function setWhatsappConsent(optIn, { source = 'profile', phone = null } = {}) {
  const { data, error } = await supabase.rpc('set_whatsapp_consent', { p_opt_in: optIn, p_source: source, p_phone: phone })
  if (error) throw error
  return data
}

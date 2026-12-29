import { supabase } from '@/lib/supabase.js'

// AI priority dishes (admin only; RLS refuses everyone else, including reads). The public AI
// Menu Planner reads active rows on the server; customers never see this list.

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

export const listPriorityDishes = () =>
  run(supabase.from('ai_priority_dishes').select('dish_id, is_active, updated_at').order('updated_at', { ascending: false }))

/** Adds dishes as active priorities (re-activates any that were switched off). */
export const addPriorityDishes = (dishIds) =>
  run(supabase.from('ai_priority_dishes').upsert(dishIds.map((dish_id) => ({ dish_id, is_active: true })), { onConflict: 'dish_id' }).select('dish_id, is_active, updated_at'))

export const setPriorityActive = (dishId, isActive) =>
  run(supabase.from('ai_priority_dishes').update({ is_active: isActive }).eq('dish_id', dishId).select('dish_id, is_active, updated_at').single())

export const removePriorityDish = (dishId) => run(supabase.from('ai_priority_dishes').delete().eq('dish_id', dishId))

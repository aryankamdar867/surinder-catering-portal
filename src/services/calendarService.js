import { supabase } from '@/lib/supabase.js'
import { eventTitle } from '@/constants/enquiry.js'
import { getEvent } from '@/services/eventService.js'
import { getPayments } from '@/services/paymentService.js'
import { CALENDAR_STATUSES, buildEntries } from '@/utils/calendar.js'

// Owner's booking calendar. Read-only, straight from the booking records (no calendar table):
// confirmed events' functions by date. Row-level security decides what comes back; the page
// itself is behind RequireAdmin. See src/utils/calendar.js for the rules.

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

/** Final events between two dates (inclusive, YYYY-MM-DD) as a Map date → entries. */
export async function listCalendarEntries({ from, to }) {
  const [functions, events] = await Promise.all([
    run(
      supabase
        .from('event_functions')
        .select('id, name, function_date, function_time, guest_count, enquiry:enquiries!inner(id, enquiry_number, status, contact_name, event:event_details(venue_name))')
        .in('enquiry.status', CALENDAR_STATUSES)
        .gte('function_date', from)
        .lte('function_date', to),
    ),
    // Events with no functions (customer-account enquiries) are placed on their event date.
    run(
      supabase
        .from('enquiries')
        .select('id, enquiry_number, status, contact_name, event:event_details!inner(event_type, event_type_other, event_date, event_time, guest_count, venue_name), functions:event_functions(id)')
        .in('status', CALENDAR_STATUSES)
        .gte('event.event_date', from)
        .lte('event.event_date', to),
    ),
  ])
  const eventsWithoutFunctions = events
    .filter((e) => e.functions.length === 0)
    .map((e) => ({ ...e, event: { ...e.event, title: eventTitle(e.event) } }))
  return buildEntries({ functions, eventsWithoutFunctions })
}

/** Everything the calendar's detail view shows: event, functions, quotation, salesperson, payments. */
export async function getCalendarEvent(enquiryId) {
  const [event, assignee, payments] = await Promise.all([
    getEvent(enquiryId),
    run(supabase.from('enquiries').select('assignee:profiles!enquiries_assigned_to_fkey(full_name, email, phone)').eq('id', enquiryId).maybeSingle()),
    getPayments(enquiryId),
  ])
  return { event, assignee: assignee?.assignee ?? null, payments }
}

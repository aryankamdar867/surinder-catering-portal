import { supabase } from '@/lib/supabase.js'
import { fetchAllRows } from '@/export/fetchAll.js'
import { EXPORTS, buildExportSheets, masterRows } from '@/export/sheets.js'
import { XLSX_MIME, buildWorkbook } from '@/export/xlsx.js'
import { todayInIndia } from '@/utils/dates.js'

// Owner-only Excel exports. READ-ONLY: only SELECT queries run, with the signed-in owner's
// session. Row Level Security is what guarantees owner-only access (a non-admin's queries
// would return only their own rows); the is_admin() check below additionally refuses to
// build a file at all for a non-admin, so nobody gets a misleading partial "full" export.

const TABLES = {
  profiles: 'profiles',
  enquiries: 'enquiries',
  eventDetails: 'event_details',
  menuSelections: 'menu_selections',
  statusHistory: 'enquiry_status_history',
  adminNotes: 'admin_notes',
  quotations: 'quotations',
  quotationVersions: 'quotation_versions',
  quotationItems: 'quotation_items',
  quotationNegotiations: 'quotation_negotiations',
  dishes: 'dishes',
  categories: 'categories',
  cuisines: 'cuisines',
}

export const EXPORT_KINDS = Object.keys(EXPORTS)

async function assertAdmin() {
  const { data, error } = await supabase.rpc('is_admin')
  if (error) throw error
  if (data !== true) throw Object.assign(new Error('Only the owner can export business data.'), { code: '42501' })
}

/** Every row of every table the export needs. Throws rather than returning partial data. */
async function fetchExportData(kind, { onProgress, signal } = {}) {
  const spec = EXPORTS[kind]
  if (!spec) throw new Error(`Unknown export: ${kind}`)
  await assertAdmin()

  const data = {}
  let done = 0
  const total = spec.tables.length
  // A few tables at a time: quick, without flooding the API.
  const queue = [...spec.tables]
  async function worker() {
    while (queue.length) {
      const key = queue.shift()
      data[key] = await fetchAllRows(supabase, TABLES[key], {
        signal,
        onPage: (rows) => onProgress?.({ table: key, rows, done, total }),
      })
      done += 1
      onProgress?.({ table: key, rows: data[key].length, done, total })
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, total) }, worker))
  return data
}

/** All rows for the Customer & Event Master page. */
export async function loadMasterRows() {
  return masterRows(await fetchExportData('master'))
}

/**
 * Fetches every row the export needs and returns { bytes, filename, sheets }.
 * `onProgress({ table, rows, done, total })` is called as tables load.
 */
export async function createExport(kind, { onProgress, signal, generatedBy } = {}) {
  const data = await fetchExportData(kind, { onProgress, signal })
  const sheets = buildExportSheets(kind, data, { generatedAt: new Date().toISOString(), generatedBy })
  const bytes = buildWorkbook(sheets)
  return { bytes, sheets, filename: `surinder-caterers-${EXPORTS[kind].file}-${todayInIndia()}.xlsx` }
}

/** Hands the file to the browser as a download. */
export function saveFile(bytes, filename) {
  const url = URL.createObjectURL(new Blob([bytes], { type: XLSX_MIME }))
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

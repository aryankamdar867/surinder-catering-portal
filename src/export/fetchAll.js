// Reads every row of a table through PostgREST, however many there are.
//
// Keyset pagination on the primary key: each page asks for rows with id > the last id seen.
// Unlike offset paging, rows added or removed while the export runs can't shift a page and
// cause a row to be skipped or repeated. The loop stops only on an EMPTY page, never on a
// "short" one, so a server row cap (Supabase's max-rows, 1000 by default) that is smaller
// than PAGE_SIZE can't end the export early.

export const PAGE_SIZE = 1000

/** `select` must include `id`. `filter(query)` can narrow the rows, e.g. to one customer. */
export async function fetchAllRows(client, table, { pageSize = PAGE_SIZE, select = '*', filter, onPage, signal } = {}) {
  const rows = []
  let lastId = null
  for (;;) {
    if (signal?.aborted) throw signal.reason ?? new Error('Export cancelled.')
    let query = client.from(table).select(select).order('id', { ascending: true }).limit(pageSize)
    if (filter) query = filter(query)
    if (lastId !== null) query = query.gt('id', lastId)
    const { data, error } = await query
    if (error) throw Object.assign(new Error(error.message), { code: error.code, table })
    if (!data?.length) return rows
    const nextId = data[data.length - 1].id
    if (nextId === undefined || nextId === null || (lastId !== null && nextId <= lastId)) {
      throw new Error(`Paging through ${table} did not advance; export stopped to avoid an incomplete file.`)
    }
    rows.push(...data)
    lastId = nextId
    onPage?.(rows.length)
  }
}

// Bestseller dishes (20261230090000): the flag, the marking from the workbook list, the public
// catalogue and who may change it. Runs every migration on a local in-memory PostgreSQL
// (see harness.js); nothing touches a real project.
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { as, createDatabase, createUser } from './harness.js'

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261230090000_bestseller_dishes.sql', import.meta.url), 'utf8')
// The (category, dish) pairs the migration marks.
const LISTED = [...MIGRATION.matchAll(/^ {4}\('((?:[^']|'')*)', '((?:[^']|'')*)'\)/gm)].map((m) => [m[1].replaceAll("''", "'"), m[2].replaceAll("''", "'")])

let db
const ids = {}
const one = async (conn, sql, params) => (await conn.query(sql, params)).rows[0]
const marked = async () => Number((await one(db, 'select count(*) from public.dishes where is_bestseller')).count)

before(async () => {
  db = await createDatabase()
  ids.admin = await createUser(db, 'owner@example.com', { fullName: 'Owner', role: 'admin' })
  ids.customer = await createUser(db, 'guest@example.com')
  ids.cuisine = (await one(db, 'select id from public.cuisines limit 1')).id
})

after(() => db?.close())

async function addDish(category, name) {
  const cat =
    (await one(db, 'select id from public.categories where lower(name) = lower($1)', [category]))?.id ??
    (await one(db, 'insert into public.categories (name) values ($1) returning id', [category])).id
  return (await one(db, "insert into public.dishes (name, category_id, cuisine_id, dietary_labels) values ($1, $2, $3, '{vegetarian}') returning id", [name, cat, ids.cuisine])).id
}

describe('bestseller dishes', () => {
  test('the workbook list has 85 dishes and a fresh database (no imported menu) marks none', async () => {
    assert.equal(LISTED.length, 85)
    assert.equal(new Set(LISTED.map(([c, d]) => `${c}|${d}`.toLowerCase())).size, 85)
    assert.equal(await marked(), 0)
  })

  test('with only part of the menu present the migration fails and marks nothing', async () => {
    const [category, name] = LISTED[0]
    await addDish(category, name)
    await assert.rejects(db.exec(MIGRATION), /not found in the catalogue/)
    assert.equal(await marked(), 0)
  })

  test('with the menu present it marks exactly the listed dishes, and re-running is safe', async () => {
    for (const [category, name] of LISTED.slice(1)) await addDish(category, name)
    // Same name in another category (Pudina Raita is also a Salad) stays unmarked.
    ids.other = await addDish('Salads', 'Pudina Raita')
    ids.plain = await addDish('Soups', 'Not A Bestseller Soup')
    await db.exec(MIGRATION)
    assert.equal(await marked(), 85)
    assert.equal((await one(db, 'select is_bestseller from public.dishes where id = $1', [ids.other])).is_bestseller, false)
    await db.exec(MIGRATION)
    assert.equal(await marked(), 85)
  })

  test('the public catalogue says which dishes are bestsellers', async () => {
    const c = (await as(db, 'anon', (tx) => one(tx, 'select public.get_public_catalogue() as c'))).c
    const flags = Object.fromEntries(c.dishes.map((d) => [d.id, d.is_bestseller]))
    assert.equal(c.dishes.filter((d) => d.is_bestseller).length, 85)
    assert.equal(flags[ids.plain], false)
  })

  test('admins can change the flag; customers cannot', async () => {
    await as(db, ids.customer, async (tx) => {
      const { rowCount } = await tx.query('update public.dishes set is_bestseller = true where id = $1', [ids.plain])
      assert.equal(rowCount, 0)
    })
    assert.equal((await one(db, 'select is_bestseller from public.dishes where id = $1', [ids.plain])).is_bestseller, false)
    await as(db, ids.admin, (tx) => tx.query('update public.dishes set is_bestseller = true where id = $1', [ids.plain]))
    assert.equal((await one(db, 'select is_bestseller from public.dishes where id = $1', [ids.plain])).is_bestseller, true)
  })
})

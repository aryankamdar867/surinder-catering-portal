// AI Priority Dishes (20261228100000): admin-only, internal, audited. Runs every migration
// on a local in-memory PostgreSQL (see harness.js); nothing touches a real project.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { as, createDatabase, createUser, rejects } from './harness.js'

let db
const ids = {}
const one = async (conn, sql, params) => (await conn.query(sql, params)).rows[0]
const count = async (tx) => Number((await one(tx, 'select count(*) from public.ai_priority_dishes')).count)

before(async () => {
  db = await createDatabase()
  ids.admin = await createUser(db, 'owner@example.com', { fullName: 'Owner', role: 'admin' })
  ids.customer = await createUser(db, 'guest@example.com')
  ids.sales = await createUser(db, 'sales@example.com')
  await as(db, ids.admin, (tx) => tx.query('select public.admin_register_staff($1, $2)', [ids.sales, 'Sales One']))
  const cat = (await one(db, "select id from public.categories where name = 'Starters'")).id
  const cui = (await one(db, 'select id from public.cuisines limit 1')).id
  ids.kebab = (await one(db, "insert into public.dishes (name, category_id, cuisine_id, dietary_labels) values ('Hara Bhara Kebab', $1, $2, '{vegetarian}') returning id", [cat, cui])).id
  ids.tikka = (await one(db, "insert into public.dishes (name, category_id, cuisine_id, dietary_labels) values ('Paneer Tikka', $1, $2, '{vegetarian}') returning id", [cat, cui])).id
})

after(() => db?.close())

describe('ai_priority_dishes', () => {
  test('an admin can add, switch off and on, read and remove priority dishes', async () => {
    await as(db, ids.admin, async (tx) => {
      await tx.query('insert into public.ai_priority_dishes (dish_id) values ($1), ($2)', [ids.kebab, ids.tikka])
      await tx.query('update public.ai_priority_dishes set is_active = false where dish_id = $1', [ids.tikka])
      const rows = (await tx.query('select dish_id, is_active, updated_by from public.ai_priority_dishes order by is_active desc')).rows
      assert.deepEqual(rows.map((r) => [r.dish_id, r.is_active]), [[ids.kebab, true], [ids.tikka, false]])
      assert.ok(rows.every((r) => r.updated_by === ids.admin), 'records who changed it')
      await tx.query('update public.ai_priority_dishes set is_active = true where dish_id = $1', [ids.tikka])
    })
  })

  test('customers, salespeople and anonymous visitors cannot see or change it', async () => {
    for (const who of [ids.customer, ids.sales]) {
      await as(db, who, async (tx) => {
        assert.equal(await count(tx), 0, 'rows are invisible')
        await rejects(tx.query('insert into public.ai_priority_dishes (dish_id) values ($1)', [ids.kebab]), '42501')
        const upd = await tx.query('update public.ai_priority_dishes set is_active = false')
        const del = await tx.query('delete from public.ai_priority_dishes')
        assert.equal(upd.affectedRows ?? 0, 0)
        assert.equal(del.affectedRows ?? 0, 0)
      })
    }
    await as(db, 'anon', (tx) => rejects(tx.query('select * from public.ai_priority_dishes'), '42501'))
    await as(db, ids.admin, async (tx) => assert.equal(Number((await one(tx, 'select count(*) from public.ai_priority_dishes where is_active')).count), 2, 'nothing changed'))
  })

  test('the public catalogue does not expose priority', async () => {
    const catalogue = (await as(db, 'anon', (tx) => one(tx, 'select public.get_public_catalogue() as c'))).c
    assert.ok(!JSON.stringify(catalogue).includes('priority'))
  })

  test('the planner (service role) can read active priorities', async () => {
    const rows = await as(db, 'service_role', async (tx) => (await tx.query('select dish_id from public.ai_priority_dishes where is_active')).rows)
    assert.equal(rows.length, 2)
  })

  test('changes are audited with the dish name; unchanged updates are not', async () => {
    const before = Number((await one(db, "select count(*) from public.audit_log where entity_table = 'ai_priority_dishes'")).count)
    await as(db, ids.admin, (tx) => tx.query('update public.ai_priority_dishes set is_active = true where dish_id = $1', [ids.kebab]))
    await as(db, ids.admin, (tx) => tx.query('update public.ai_priority_dishes set is_active = false where dish_id = $1', [ids.kebab]))
    const rows = (await db.query("select action, actor_role, metadata, after_data from public.audit_log where entity_table = 'ai_priority_dishes' order by id")).rows
    assert.equal(rows.length, before + 1)
    const last = rows.at(-1)
    assert.equal(last.action, 'ai_priority.update')
    assert.equal(last.actor_role, 'admin')
    assert.equal(last.metadata.dish, 'Hara Bhara Kebab')
    assert.deepEqual(last.after_data, { is_active: false })
  })

  test('one row per dish, and deleting a dish removes its priority', async () => {
    await as(db, ids.admin, (tx) => rejects(tx.query('insert into public.ai_priority_dishes (dish_id) values ($1)', [ids.tikka]), '23505'))
    await db.query('delete from public.dishes where id = $1', [ids.tikka])
    await as(db, ids.admin, async (tx) => assert.equal(await count(tx), 1))
  })
})

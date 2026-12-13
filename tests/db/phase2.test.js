// Phase 2 database tests: roles, salesperson ownership, deactivation, grants and the audit log.
// Runs every migration on an in-memory PostgreSQL (PGlite) that imitates Supabase's roles and
// default grants (see harness.js), then acts as each kind of API caller. No network, no keys.
//
//   npm run test:db
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { as, createDatabase, createUser, rejects } from './harness.js'

let db
const ids = {}
const futureDate = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10)

const one = async (tx, sql, params) => (await tx.query(sql, params)).rows[0]
const count = async (tx, sql, params) => (await tx.query(sql, params)).rows.length
const rpc = (tx, sql, params) => tx.query(sql, params)

function enquiryPayload(name, email) {
  return {
    event: { event_type: 'wedding', event_date: futureDate, venue_name: `${name} venue`, guest_count: 100, service_type: 'buffet' },
    contact: { contact_name: name, contact_phone: '+91 98765 43210', contact_email: email },
    dishes: [{ dish_id: ids.dish, quantity: 100 }],
  }
}

async function submitEnquiry(customer, name, email) {
  return as(db, customer, async (tx) => {
    const row = await one(tx, 'select public.submit_enquiry($1) as r', [enquiryPayload(name, email)])
    return row.r.id ?? row.r.enquiry_id ?? row.r
  })
}

before(async () => {
  db = await createDatabase()

  ids.admin = await createUser(db, 'owner@example.com', { fullName: 'Owner', role: 'admin' })
  ids.admin2 = await createUser(db, 'second-owner@example.com', { fullName: 'Second Owner', role: 'admin' })
  ids.c1 = await createUser(db, 'c1@example.com', { fullName: 'Customer One' })
  ids.c2 = await createUser(db, 'c2@example.com', { fullName: 'Customer Two' })
  // Staff accounts start as fresh sign-ups (customer profiles), as api/staff.js creates them.
  ids.sA = await createUser(db, 'sales-a@example.com')
  ids.sB = await createUser(db, 'sales-b@example.com')
  ids.sC = await createUser(db, 'sales-c@example.com')

  const cat = await one(db, "select id from public.categories where name = 'Main Course'")
  const cui = await one(db, 'select id from public.cuisines limit 1')
  ids.dish = (await one(db, `insert into public.dishes (name, category_id, cuisine_id, price, pricing_unit, dietary_labels)
                              values ('Paneer Tikka', $1, $2, 250, 'per_person', '{vegetarian}') returning id`, [cat.id, cui.id])).id

  ids.e1 = await submitEnquiry(ids.c1, 'Customer One', 'c1@example.com')
  ids.e2 = await submitEnquiry(ids.c2, 'Customer Two', 'c2@example.com')
  ids.e3 = await submitEnquiry(ids.c1, 'Customer One', 'c1@example.com') // stays unassigned
})

after(async () => {
  await db?.close()
})

describe('staff accounts', () => {
  test('an active admin turns new accounts into salespersons (actor recorded)', async () => {
    await as(db, ids.admin, async (tx) => {
      for (const [key, name] of [['sA', 'Sales A'], ['sB', 'Sales B'], ['sC', 'Sales C']]) {
        const r = await one(tx, 'select public.admin_register_staff($1, $2) as s', [ids[key], name])
        assert.equal(r.s.role, 'salesperson')
        assert.equal(r.s.is_active, true)
        assert.equal(r.s.created_by, ids.admin)
      }
    })
    const log = await one(db, "select * from public.audit_log where action = 'staff.created' and entity_id = $1", [ids.sA])
    assert.equal(log.actor_id, ids.admin)
    assert.equal(log.actor_role, 'admin')
    assert.equal(log.before_data.role, 'customer')
    assert.equal(log.after_data.role, 'salesperson')
  })

  test('a customer with enquiries can never be turned into staff', async () => {
    await as(db, ids.admin, (tx) => rejects(rpc(tx, 'select public.admin_register_staff($1, $2)', [ids.c1, 'Nope']), '22023'))
  })

  test('salespersons and customers cannot create staff accounts or change roles', async () => {
    const fresh = await createUser(db, 'someone@example.com')
    for (const who of [ids.sA, ids.c1]) {
      await as(db, who, (tx) => rejects(rpc(tx, 'select public.admin_register_staff($1, $2)', [fresh, 'Fake Staff']), '42501'))
      await as(db, who, (tx) => rejects(rpc(tx, 'select public.admin_set_staff_active($1, false)', [ids.sB]), '42501'))
    }
    // Own role / status: column privileges refuse it before RLS is even consulted.
    await as(db, ids.sA, (tx) => rejects(rpc(tx, "update public.profiles set role = 'admin' where id = $1", [ids.sA]), '42501'))
    await as(db, ids.sA, (tx) => rejects(rpc(tx, 'update public.profiles set is_active = true where id = $1', [ids.sA]), '42501'))
    await as(db, ids.c1, (tx) => rejects(rpc(tx, "update public.profiles set role = 'salesperson' where id = $1", [ids.c1]), '42501'))
    // Even an admin cannot change roles through the API (promotion stays in the SQL editor).
    await as(db, ids.admin, (tx) => rejects(rpc(tx, "update public.profiles set role = 'admin' where id = $1", [ids.sA]), '42501'))
    assert.equal((await one(db, 'select role from public.profiles where id = $1', [ids.sA])).role, 'salesperson')
  })

  test('admins cannot deactivate themselves or other admins through the API', async () => {
    await as(db, ids.admin, (tx) => rejects(rpc(tx, 'select public.admin_set_staff_active($1, false)', [ids.admin]), '42501'))
    await as(db, ids.admin, (tx) => rejects(rpc(tx, 'select public.admin_set_staff_active($1, false)', [ids.admin2]), '42501'))
  })
})

describe('assignment', () => {
  test('admin assigns enquiries; salesperson is notified; audit records it', async () => {
    await as(db, ids.admin, async (tx) => {
      await rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e1, ids.sA])
      await rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e2, ids.sB])
    })
    const e1 = await one(db, 'select assigned_to, assigned_at from public.enquiries where id = $1', [ids.e1])
    assert.equal(e1.assigned_to, ids.sA)
    assert.ok(e1.assigned_at)
    const n = await one(db, 'select * from public.notifications where recipient_id = $1', [ids.sA])
    assert.match(n.link, /^\/sales\/enquiries\//)
    const log = await one(db, "select * from public.audit_log where action = 'enquiry.assigned' and entity_id = $1", [ids.e1])
    assert.equal(log.actor_id, ids.admin)
    assert.equal(log.after_data.assigned_to, ids.sA)
  })

  test('reassignment and unassignment are audited with before/after', async () => {
    await as(db, ids.admin, async (tx) => {
      await rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e3, ids.sB])
      await rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e3, ids.sA])
      await rpc(tx, 'select public.assign_enquiry($1, null)', [ids.e3])
    })
    const actions = (await db.query("select action, before_data, after_data from public.audit_log where entity_id = $1 and action like 'enquiry.%assigned' order by id", [ids.e3])).rows
    assert.deepEqual(actions.map((a) => a.action), ['enquiry.assigned', 'enquiry.reassigned', 'enquiry.unassigned'])
    assert.equal(actions[1].before_data.assigned_to, ids.sB)
    assert.equal(actions[1].after_data.assigned_to, ids.sA)
  })

  test('only active salespersons can be assigned; only via assign_enquiry()', async () => {
    await as(db, ids.admin, (tx) => rejects(rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e3, ids.c2]), '22023'))
    await as(db, ids.admin, (tx) => rejects(rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e3, ids.admin2]), '22023'))
    // A direct API update is refused even for an admin (bypasses validation and audit context).
    await as(db, ids.admin, (tx) => rejects(rpc(tx, 'update public.enquiries set assigned_to = $1 where id = $2', [ids.sA, ids.e3]), '42501'))
    // Salespersons cannot assign anything, including to themselves.
    await as(db, ids.sA, (tx) => rejects(rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e2, ids.sA]), '42501'))
    await as(db, ids.sA, async (tx) => {
      const r = await tx.query('update public.enquiries set assigned_to = $1 where id = $2 returning id', [ids.sA, ids.e2])
      assert.equal(r.rows.length, 0, 'RLS hides the row from the salesperson, so nothing is updated')
    })
  })
})

describe('admin access (test 1)', () => {
  test('admin reads everything, including audit history and admin notes', async () => {
    await as(db, ids.admin, async (tx) => {
      assert.equal(await count(tx, 'select id from public.enquiries'), 3)
      assert.ok(await count(tx, 'select id from public.audit_log') > 0)
      await rpc(tx, "insert into public.admin_notes (enquiry_id, body) values ($1, 'Internal margin note')", [ids.e1])
      assert.equal(await count(tx, 'select id from public.admin_notes'), 1)
      assert.equal(await count(tx, "select id from public.profiles where role = 'salesperson'"), 3)
    })
  })

  test('admin prepares and sends (approves) a quotation; the version and outcome are audited', async () => {
    await as(db, ids.admin, async (tx) => {
      ids.q1 = (await one(tx, 'select public.create_quotation($1) as id', [ids.e1])).id
      await rpc(tx, 'select public.save_quotation_draft($1, $2)', [ids.q1, {
        pricing_mode: 'itemised', guest_count: '100', discount_type: 'none', gst_rate: '5', advance_amount: '1000',
        valid_until: futureDate, items: [{ dish_id: ids.dish, dish_name: 'Paneer Tikka', unit_price: '230', pricing_unit: 'per_person', quantity: '100' }],
      }])
      await rpc(tx, 'select public.send_quotation($1)', [ids.q1])
    })
    const sent = await one(db, "select * from public.audit_log where action = 'quotation.version_sent' order by id desc limit 1")
    assert.equal(sent.actor_id, ids.admin)
    assert.equal(Number(sent.after_data.total_amount), 24150)
    assert.deepEqual(sent.metadata.price_overrides.map((o) => [o.dish_name, Number(o.catalogue_price), Number(o.quoted_price)]), [['Paneer Tikka', 250, 230]])
    assert.ok(await one(db, "select 1 from public.audit_log where action = 'quotation.sent' and entity_id = $1", [ids.q1]))
  })
})

describe('salesperson access (tests 2 and 3)', () => {
  test('reads only the assigned enquiry and everything under it', async () => {
    await as(db, ids.sA, async (tx) => {
      assert.deepEqual((await tx.query('select id from public.enquiries')).rows.map((r) => r.id), [ids.e1])
      assert.equal(await count(tx, 'select id from public.event_details where enquiry_id = $1', [ids.e1]), 1)
      assert.equal(await count(tx, 'select id from public.menu_selections where enquiry_id = $1', [ids.e1]), 1)
      assert.ok(await count(tx, 'select id from public.enquiry_status_history where enquiry_id = $1', [ids.e1]) > 0)
      assert.equal(await count(tx, 'select id from public.quotations'), 1)
      assert.equal(await count(tx, 'select id from public.quotation_versions'), 1)
      assert.equal(await count(tx, 'select id from public.quotation_items'), 1)
      // Profiles: self + the assigned customer only.
      const visible = (await tx.query('select id from public.profiles order by email')).rows.map((r) => r.id).sort()
      assert.deepEqual(visible, [ids.c1, ids.sA].sort())
      // Own notifications only: assigned e1, e3 during the reassignment test, and (upgrade
      // workflow) "approved & sent" for the quotation on their event.
      const links = (await tx.query('select recipient_id, link from public.notifications')).rows
      assert.equal(links.length, 3)
      assert.ok(links.every((n) => n.recipient_id === ids.sA && n.link.startsWith('/sales/enquiries/')))
    })
  })

  test("cannot read another salesperson's records, even by id", async () => {
    await as(db, ids.sA, async (tx) => {
      assert.equal(await count(tx, 'select id from public.enquiries where id = $1', [ids.e2]), 0)
      assert.equal(await count(tx, 'select id from public.enquiries where id = $1', [ids.e3]), 0, 'unassigned')
      assert.equal(await count(tx, 'select id from public.event_details where enquiry_id = $1', [ids.e2]), 0)
      assert.equal(await count(tx, 'select id from public.menu_selections where enquiry_id = $1', [ids.e2]), 0)
      assert.equal(await count(tx, 'select id from public.profiles where id = $1', [ids.c2]), 0)
      assert.equal(await count(tx, 'select id from public.profiles where id = $1', [ids.sB]), 0)
      assert.equal(await count(tx, 'select id from public.notifications where recipient_id = $1', [ids.sB]), 0)
      assert.equal((await one(tx, 'select public.is_assigned_enquiry($1) as ok', [ids.e2])).ok, false)
    })
    await as(db, ids.sB, async (tx) => {
      assert.equal(await count(tx, 'select id from public.quotations where id = $1', [ids.q1]), 0)
      assert.equal(await count(tx, 'select id from public.quotation_versions where quotation_id = $1', [ids.q1]), 0)
      assert.equal(await count(tx, 'select id from public.quotation_items'), 0)
      assert.equal(await count(tx, 'select id from public.profiles where id = $1', [ids.c1]), 0)
    })
  })

  test('cannot read admin-only notes, email logs or the audit log', async () => {
    await as(db, ids.sA, async (tx) => {
      assert.equal(await count(tx, 'select id from public.admin_notes'), 0)
      assert.equal(await count(tx, 'select id from public.quotation_emails'), 0)
      assert.equal(await count(tx, 'select id from public.audit_log'), 0)
    })
  })

  test('cannot create enquiries in their own name', async () => {
    await as(db, ids.sA, (tx) => rejects(rpc(tx, 'select public.submit_enquiry($1)', [enquiryPayload('Sales A', 'sales-a@example.com')]), '42501'))
  })
})

describe('approval and pricing are admin-only (test 4)', () => {
  test('salesperson cannot send (approve), price, withdraw or set status; prepares only on assigned events', async () => {
    // Upgrade workflow: the ASSIGNED salesperson may open the quotation (returns the existing one)
    // and start a revision; an unassigned salesperson may not.
    await as(db, ids.sB, async (tx) => {
      await rejects(rpc(tx, 'select public.create_quotation($1)', [ids.e1]), '42501')
      await rejects(rpc(tx, 'select public.create_quotation_revision($1)', [ids.q1]), '42501')
    })
    await as(db, ids.sA, async (tx) => {
      assert.equal((await one(tx, 'select public.create_quotation($1) as id', [ids.e1])).id, ids.q1)
      await rejects(rpc(tx, 'select public.send_quotation($1)', [ids.q1]), '42501')
      await rejects(rpc(tx, 'select public.save_quotation_draft($1, $2)', [ids.q1, { pricing_mode: 'per_person' }]), '42501')
      await rejects(rpc(tx, 'select public.withdraw_quotation($1)', [ids.q1]), '42501')
      await rejects(rpc(tx, 'select public.set_enquiry_status($1, $2)', [ids.e1, 'declined']), '42501')
      await rejects(rpc(tx, 'select public.reject_quotation_request($1)', [ids.q1]), '42501')
    })
    await as(db, ids.sA, (tx) => rejects(rpc(tx, "update public.quotations set status = 'accepted' where id = $1", [ids.q1]), '42501'))
    await as(db, ids.sA, (tx) => rejects(rpc(tx, 'update public.quotation_versions set total_amount = 1'), '42501'))
    await as(db, ids.sA, (tx) => rejects(rpc(tx, 'update public.quotation_items set unit_price = 1'), '42501'))
    // Customer acceptance is the customer's alone.
    const v = await one(db, 'select current_version_id from public.quotations where id = $1', [ids.q1])
    await as(db, ids.sA, (tx) => rejects(rpc(tx, "select public.respond_to_quotation($1, $2, 'accept')", [ids.q1, v.current_version_id]), 'P0002'))
  })

  test('salesperson cannot change package pricing', async () => {
    await as(db, ids.sA, async (tx) => {
      const r = await tx.query('update public.dishes set price = 1 where id = $1 returning id', [ids.dish])
      assert.equal(r.rows.length, 0)
      await rejects(rpc(tx, "insert into public.dishes (name, category_id, cuisine_id, price) select 'X', category_id, cuisine_id, 1 from public.dishes limit 1"), '42501')
    })
    assert.equal(Number((await one(db, 'select price from public.dishes where id = $1', [ids.dish])).price), 250)
  })
})

describe('deactivation (test 6)', () => {
  test('a deactivated salesperson loses access immediately, with the same session', async () => {
    await as(db, ids.admin, async (tx) => {
      await rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e3, ids.sC])
      const r = await one(tx, "select public.admin_set_staff_active($1, false, 'Left the company') as s", [ids.sC])
      assert.equal(r.s.is_active, false)
    })
    await as(db, ids.sC, async (tx) => {
      assert.equal(await count(tx, 'select id from public.enquiries'), 0)
      assert.equal(await count(tx, 'select id from public.event_details'), 0)
      assert.equal(await count(tx, 'select id from public.notifications'), 0)
      assert.equal(await count(tx, 'select id from public.dishes'), 0)
      // Own profile stays readable so the app can explain; nothing else.
      assert.deepEqual((await tx.query('select id, is_active from public.profiles')).rows, [{ id: ids.sC, is_active: false }])
      const own = await tx.query("update public.profiles set full_name = 'Changed' where id = $1 returning id", [ids.sC]).catch((e) => e)
      assert.ok(own instanceof Error, 'own profile cannot be edited while deactivated')
      assert.equal((await one(tx, 'select public.is_salesperson() as ok')).ok, false)
    })
    const log = await one(db, "select * from public.audit_log where action = 'staff.deactivated' and entity_id = $1", [ids.sC])
    assert.equal(log.actor_id, ids.admin)
    assert.equal(log.metadata.reason, 'Left the company')
  })

  test('deactivated users cannot be assigned work; reactivation restores access', async () => {
    const fresh = await submitEnquiry(ids.c2, 'Customer Two', 'c2@example.com')
    await as(db, ids.admin, (tx) => rejects(rpc(tx, 'select public.assign_enquiry($1, $2)', [fresh, ids.sC]), '22023'))
    await as(db, ids.admin, (tx) => rpc(tx, 'select public.admin_set_staff_active($1, true)', [ids.sC]))
    await as(db, ids.sC, async (tx) => assert.equal(await count(tx, 'select id from public.enquiries'), 1))
    assert.ok(await one(db, "select 1 from public.audit_log where action = 'staff.activated' and entity_id = $1", [ids.sC]))
  })

  test('a deactivated admin (set in the SQL editor) loses every admin power', async () => {
    await db.query('update public.profiles set is_active = false where id = $1', [ids.admin2])
    await as(db, ids.admin2, async (tx) => {
      assert.equal((await one(tx, 'select public.is_admin() as ok')).ok, false)
      assert.equal(await count(tx, 'select id from public.audit_log'), 0)
      assert.equal(await count(tx, 'select id from public.enquiries'), 0)
      await rejects(rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e2, ids.sA]), '42501')
      await rejects(rpc(tx, 'select public.admin_set_staff_active($1, false)', [ids.sA]), '42501')
    })
    const log = await one(db, "select * from public.audit_log where action = 'staff.deactivated' and entity_id = $1", [ids.admin2])
    assert.equal(log.actor_role, 'system', 'SQL-editor changes are still audited')
  })
})

describe('anonymous visitors (tests 7 and 8)', () => {
  test('have no privilege on any table in public', async () => {
    const grants = await db.query("select table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon'")
    assert.deepEqual(grants.rows, [])
    const tables = (await db.query("select tablename from pg_tables where schemaname = 'public'")).rows.map((r) => r.tablename)
    for (const t of tables) {
      await as(db, 'anon', (tx) => rejects(tx.query(`select * from public.${t} limit 1`), '42501'))
    }
  })

  test('cannot insert into private event / customer tables or call the enquiry functions', async () => {
    await as(db, 'anon', (tx) => rejects(rpc(tx, "insert into public.enquiries (customer_id, contact_name, contact_phone, contact_email) values ($1, 'Anon', '+91 99999 99999', 'a@example.com')", [ids.c1]), '42501'))
    await as(db, 'anon', (tx) => rejects(rpc(tx, "insert into public.event_details (enquiry_id, event_type, event_date, venue_name, guest_count, service_type) values ($1, 'wedding', $2, 'X', 10, 'buffet')", [ids.e1, futureDate]), '42501'))
    await as(db, 'anon', (tx) => rejects(rpc(tx, "insert into public.profiles (id, email) values (gen_random_uuid(), 'x@example.com')"), '42501'))
    await as(db, 'anon', (tx) => rejects(rpc(tx, "insert into public.audit_log (actor_role, action, entity_table) values ('system', 'x.y', 't')"), '42501'))
    await as(db, 'anon', (tx) => rejects(rpc(tx, 'select public.submit_enquiry($1)', [enquiryPayload('Anon', 'a@example.com')]), '42501'))
    await as(db, 'anon', (tx) => rejects(rpc(tx, 'select public.assign_enquiry($1, $2)', [ids.e1, ids.sA]), '42501'))
  })

  test('signed-in users cannot insert enquiries or event details directly either', async () => {
    await as(db, ids.c1, (tx) => rejects(rpc(tx, "insert into public.enquiries (customer_id, contact_name, contact_phone, contact_email) values ($1, 'Direct', '+91 99999 99999', 'c1@example.com')", [ids.c1]), '42501'))
    await as(db, ids.c1, (tx) => rejects(rpc(tx, "insert into public.event_details (enquiry_id, event_type, event_date, venue_name, guest_count, service_type) values ($1, 'wedding', $2, 'X', 10, 'buffet')", [ids.e1, futureDate]), '42501'))
  })

  test('no API role can TRUNCATE any table', async () => {
    const t = await db.query("select table_name, grantee from information_schema.role_table_grants where table_schema = 'public' and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES') and grantee in ('anon', 'authenticated')")
    assert.deepEqual(t.rows, [])
  })
})

describe('audit log protection (test 9)', () => {
  test('salespersons and customers cannot read, write, change or delete it', async () => {
    for (const who of [ids.sA, ids.c1]) {
      await as(db, who, async (tx) => {
        assert.equal(await count(tx, 'select id from public.audit_log'), 0)
        await rejects(rpc(tx, "insert into public.audit_log (actor_role, action, entity_table) values ('admin', 'fake.entry', 'x')"), '42501')
        await rejects(rpc(tx, "update public.audit_log set action = 'x.y'"), '42501')
        await rejects(rpc(tx, 'delete from public.audit_log'), '42501')
        await rejects(rpc(tx, "select public.write_audit('fake.entry', 'x', null)"), '42501')
      })
    }
  })

  test('admins and the service role cannot change it either; even postgres is stopped by the trigger', async () => {
    await as(db, ids.admin, (tx) => rejects(rpc(tx, "update public.audit_log set action = 'x.y'"), '42501'))
    await as(db, ids.admin, (tx) => rejects(rpc(tx, 'delete from public.audit_log'), '42501'))
    await as(db, 'service_role', (tx) => rejects(rpc(tx, 'delete from public.audit_log'), '42501'))
    await as(db, 'service_role', (tx) => rejects(rpc(tx, "insert into public.audit_log (actor_role, action, entity_table) values ('system', 'x.y', 't')"), '42501'))
    await rejects(db.query("update public.audit_log set action = 'x.y'"), '42501')
    await rejects(db.query('delete from public.audit_log'), '42501')
    await rejects(db.query('truncate public.audit_log'), '42501')
  })

  test('credentials are never stored, at any depth', async () => {
    await db.query(`select public.write_audit('test.redaction', 't', '1', '{"password":"p","nested":{"api_key":"k","ok":1}}'::jsonb,
                     '{"list":[{"access_token":"t","name":"n"}]}'::jsonb, '{"secret":"s","note":"kept"}'::jsonb)`)
    const r = await one(db, "select before_data, after_data, metadata from public.audit_log where action = 'test.redaction'")
    assert.deepEqual(r.before_data, { nested: { ok: 1 } })
    assert.deepEqual(r.after_data, { list: [{ name: 'n' }] })
    assert.deepEqual(r.metadata, { note: 'kept' })
  })

  test('dish price changes are audited with before/after', async () => {
    await as(db, ids.admin, (tx) => rpc(tx, 'update public.dishes set price = 275 where id = $1', [ids.dish]))
    const r = await one(db, "select * from public.audit_log where action = 'pricing.dish_price_changed'")
    assert.equal(Number(r.before_data.price), 250)
    assert.equal(Number(r.after_data.price), 275)
    assert.equal(r.actor_id, ids.admin)
  })
})

describe('existing customer and quotation behaviour (test 10)', () => {
  test('customers still see only their own records, and never drafts or notes', async () => {
    await as(db, ids.c2, async (tx) => {
      assert.ok((await tx.query('select customer_id from public.enquiries')).rows.every((r) => r.customer_id === ids.c2))
      assert.equal(await count(tx, 'select id from public.quotations where id = $1', [ids.q1]), 0)
      assert.equal(await count(tx, 'select id from public.admin_notes'), 0)
      assert.equal(await count(tx, 'select id from public.profiles'), 1)
    })
  })

  test('customer negotiates, admin counters, customer accepts; every step still works and is audited', async () => {
    let v = await one(db, 'select current_version_id from public.quotations where id = $1', [ids.q1])
    await as(db, ids.c1, async (tx) => {
      assert.equal(await count(tx, 'select id from public.quotations where id = $1', [ids.q1]), 1)
      await rpc(tx, "select public.request_quotation_change($1, $2, array['price'], 'Too high', '20000')", [ids.q1, v.current_version_id])
    })
    // The assigned salesperson sees the request too, but can't answer it.
    await as(db, ids.sA, async (tx) => assert.equal(await count(tx, 'select id from public.quotation_negotiations'), 1))
    await as(db, ids.admin, async (tx) => {
      await rpc(tx, 'select public.create_quotation_revision($1)', [ids.q1])
      await rpc(tx, 'select public.save_quotation_draft($1, $2)', [ids.q1, {
        pricing_mode: 'itemised', guest_count: '100', discount_type: 'amount', discount_value: '1000', gst_rate: '5',
        advance_amount: '1000', valid_until: futureDate,
        items: [{ dish_id: ids.dish, dish_name: 'Paneer Tikka', unit_price: '220', pricing_unit: 'per_person', quantity: '100' }],
      }])
      await rpc(tx, "select public.send_quotation($1, 'counter', 'Best we can do')", [ids.q1])
    })
    v = await one(db, 'select current_version_id from public.quotations where id = $1', [ids.q1])
    await as(db, ids.c1, (tx) => rpc(tx, "select public.respond_to_quotation($1, $2, 'accept')", [ids.q1, v.current_version_id]))

    assert.equal((await one(db, 'select status from public.enquiries where id = $1', [ids.e1])).status, 'confirmed')
    const sent = (await db.query("select before_data, after_data from public.audit_log where action = 'quotation.version_sent' order by id")).rows
    assert.equal(sent.length, 2)
    assert.equal(Number(sent[1].before_data.total_amount), 24150, 'previous version totals kept as "before"')
    assert.equal(Number(sent[1].after_data.total_amount), 22050)
    const accepted = await one(db, "select * from public.audit_log where action = 'quotation.accepted'")
    assert.equal(accepted.actor_id, ids.c1)
    assert.equal(accepted.actor_role, 'customer')
    assert.ok(await one(db, "select 1 from public.audit_log where action = 'booking.status_changed' and after_data ->> 'status' = 'confirmed'"))
  })

  test('customer can still cancel their own enquiry and edit their own profile', async () => {
    const e = await submitEnquiry(ids.c2, 'Customer Two', 'c2@example.com')
    await as(db, ids.c2, async (tx) => {
      await rpc(tx, 'select public.cancel_enquiry($1)', [e])
      const r = await tx.query("update public.profiles set full_name = 'Customer Two Renamed' where id = $1 returning full_name", [ids.c2])
      assert.equal(r.rows[0].full_name, 'Customer Two Renamed')
    })
  })

  test('new sign-ups are still customers', async () => {
    const id = await createUser(db, 'new-signup@example.com')
    const p = await one(db, 'select role, is_active from public.profiles where id = $1', [id])
    assert.deepEqual(p, { role: 'customer', is_active: true })
  })
})

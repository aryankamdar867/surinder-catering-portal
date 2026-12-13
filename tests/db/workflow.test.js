// Upgrade workflow tests (Phases 3–9) on the local PGlite database with every migration applied:
// public enquiry without login → admin assignment → salesperson quotation with package pricing →
// approval → Final → advance payments → email claim. No network, no keys.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { as, createDatabase, createUser, rejects } from './harness.js'

let db
const ids = {}
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const one = async (tx, sql, params) => (await tx.query(sql, params)).rows[0]
const num = (v) => (v === null || v === undefined ? v : Number(v))
const CLIENT = 'iphash-0000000000000001'

function publicPayload(key, overrides = {}) {
  return {
    idempotency_key: key,
    customer: { full_name: 'Neha Shah', phone: '+91 98200 11111', email: 'neha@example.com' },
    event: { event_type: 'wedding', venue_name: 'Juhu Lawn, Mumbai' },
    functions: [
      { name: 'Mehendi', function_date: day(30), guest_count: 40, food_preference: 'veg', package_id: ids.basic, dishes: [ids.vegStarter], addons: [{ addon_id: ids.chai }, { addon_id: ids.jain }] },
      { name: 'Wedding', function_date: day(31), function_time: '19:30', guest_count: 250, food_preference: 'both', package_id: ids.medium, dishes: [ids.vegStarter, ids.chicken] },
    ],
    ...overrides,
  }
}

before(async () => {
  db = await createDatabase()
  ids.admin = await createUser(db, 'owner@example.com', { fullName: 'Owner', role: 'admin' })
  for (const k of ['sA', 'sB']) {
    ids[k] = await createUser(db, `${k}@example.com`)
    await as(db, ids.admin, (tx) => tx.query('select public.admin_register_staff($1, $2)', [ids[k], `Sales ${k}`]))
  }
  const cat = (await one(db, "select id from public.categories where name = 'Starters'")).id
  const cui = (await one(db, 'select id from public.cuisines limit 1')).id
  ids.vegStarter = (await one(db, `insert into public.dishes (name, category_id, cuisine_id, dietary_labels) values ('Hara Bhara Kebab', $1, $2, '{vegetarian}') returning id`, [cat, cui])).id
  ids.chicken = (await one(db, `insert into public.dishes (name, category_id, cuisine_id, dietary_labels) values ('Chicken Tikka', $1, $2, '{non_vegetarian}') returning id`, [cat, cui])).id
  for (const code of ['basic', 'medium', 'high', 'custom']) ids[code] = (await one(db, 'select id from public.packages where code = $1', [code])).id
  ids.chai = (await one(db, "select id from public.addons where name = 'Kulhad Chai Bar'")).id
  ids.jain = (await one(db, "select id from public.addons where name = 'Jain'")).id
})

after(async () => db?.close())

describe('public catalogue and prices (scenarios 2, 3)', () => {
  test('anonymous visitors get published rates, never internal fields', async () => {
    const cat = await as(db, 'anon', async (tx) => (await one(tx, 'select public.get_public_catalogue() c')).c)
    const rates = Object.fromEntries(cat.packages.map((p) => [p.code, Object.fromEntries(p.rates.map((r) => [r.food_preference, num(r.rate)]))]))
    assert.deepEqual(rates.basic, { veg: 550, non_veg: 750, both: null })
    assert.deepEqual(rates.medium, { veg: 800, non_veg: 1050, both: null })
    assert.deepEqual(rates.high, { veg: 1200, non_veg: 1600, both: null })
    assert.equal(cat.min_guest_count, 50)
    assert.ok(!JSON.stringify(cat).includes('tier_label'), 'internal tier mapping not published')
    assert.ok(cat.dishes.every((d) => !('price' in d)), 'dish prices not published')
  })

  test('Both has its own rate, never the Non-Veg one; admin sets it; minimum guests applies', async () => {
    const r = await one(db, "select * from public.package_rate($1, 'both')", [ids.medium])
    assert.equal(r.rate, null)
    await as(db, ids.admin, (tx) => tx.query("update public.package_rates set rate = 950 where package_id = $1 and food_preference = 'both' and segment = 'standard'", [ids.high]))
    assert.equal(num((await one(db, "select * from public.package_rate($1, 'both')", [ids.high])).rate), 950)
    assert.ok(await one(db, "select 1 from public.audit_log where action = 'pricing.package_rates_update'"), 'rate change audited')
  })

  test('salespersons and customers cannot change prices', async () => {
    const r = await as(db, ids.sA, (tx) => tx.query("update public.package_rates set rate = 1 where package_id = $1 returning id", [ids.basic]))
    assert.equal(r.rows.length, 0)
    await as(db, ids.sA, (tx) => rejects(tx.query("update public.addons set price = 1 where id = $1 returning id", [ids.chai]).then((x) => { if (!x.rows.length) throw Object.assign(new Error('no rows'), { code: '42501' }) }), '42501'))
  })
})

describe('public enquiry without login (scenarios 1, 4, 5, 6, 24)', () => {
  test('anonymous visitors cannot call the submit function or touch the tables', async () => {
    await as(db, 'anon', (tx) => rejects(tx.query('select public.submit_public_enquiry($1, $2)', [publicPayload(crypto.randomUUID()), CLIENT]), '42501'))
    await as(db, 'anon', (tx) => rejects(tx.query('select * from public.customers'), '42501'))
    await as(db, 'anon', (tx) => rejects(tx.query('select * from public.event_functions'), '42501'))
  })

  test('server submits a two-function enquiry; admins are notified', async () => {
    ids.key1 = crypto.randomUUID()
    const res = await as(db, 'service_role', async (tx) => {
      assert.equal((await one(tx, 'select public.claim_public_enquiry_slot($1) ok', [CLIENT])).ok, true)
      return (await one(tx, 'select public.submit_public_enquiry($1, $2) r', [publicPayload(ids.key1), CLIENT])).r
    })
    assert.equal(res.duplicate, false)
    ids.pub = res.enquiry_id
    const e = await one(db, 'select status, source, customer_id, contact_email from public.enquiries where id = $1', [ids.pub])
    assert.deepEqual(e, { status: 'submitted', source: 'public', customer_id: null, contact_email: 'neha@example.com' })
    const fns = (await db.query('select name, guest_count, food_preference, (select count(*)::int from public.function_dishes d where d.function_id = f.id) dishes, (select count(*)::int from public.function_addons a where a.function_id = f.id) addons from public.event_functions f where enquiry_id = $1 order by sort_order', [ids.pub])).rows
    assert.deepEqual(fns.map((f) => [f.name, f.guest_count, f.food_preference, f.dishes, f.addons]), [['Mehendi', 40, 'veg', 1, 2], ['Wedding', 250, 'both', 2, 0]])
    const summary = await one(db, 'select event_date, guest_count, venue_name from public.event_details where enquiry_id = $1', [ids.pub])
    assert.equal(summary.guest_count, 250)
    assert.ok(await one(db, "select 1 from public.notifications where recipient_id = $1 and type = 'enquiry_submitted' and enquiry_id = $2", [ids.admin, ids.pub]))
  })

  test('a repeated submission (same idempotency key) returns the original, nothing duplicated', async () => {
    const res = await as(db, 'service_role', async (tx) => (await one(tx, 'select public.submit_public_enquiry($1, $2) r', [publicPayload(ids.key1), CLIENT])).r)
    assert.equal(res.duplicate, true)
    assert.equal(res.enquiry_id, ids.pub)
    assert.equal((await one(db, "select count(*)::int n from public.enquiries where source = 'public'")).n, 1)
  })

  test('validation: veg function with a non-veg dish, dish outside the package, past date', async () => {
    const bad = [
      { functions: [{ ...publicPayload('x').functions[0], dishes: [ids.chicken] }] },
      { functions: [{ ...publicPayload('x').functions[0], function_date: day(0) }] },
      { customer: { full_name: 'No Email', phone: '+91 98200 11111' } },
    ]
    for (const o of bad) {
      await as(db, 'service_role', (tx) => rejects(tx.query('select public.submit_public_enquiry($1, $2)', [publicPayload(crypto.randomUUID(), o), 'iphash-validation-000001']), '22023'))
    }
  })

  test('rate limit: 3 attempts per 10 minutes per IP hash, failures included', async () => {
    const key = 'iphash-ratelimit-0000001'
    const results = []
    for (let i = 0; i < 4; i++) results.push((await as(db, 'service_role', (tx) => one(tx, 'select public.claim_public_enquiry_slot($1) ok', [key]))).ok)
    assert.deepEqual(results, [true, true, true, false])
  })

  test('a Custom-package enquiry is stored and shows as pending admin pricing', async () => {
    const res = await as(db, 'service_role', async (tx) => (await one(tx, 'select public.submit_public_enquiry($1, $2) r', [publicPayload(crypto.randomUUID(), {
      customer: { full_name: 'Raj Custom', phone: '+91 98200 22222', email: 'raj@example.com' },
      functions: [{ name: 'Reception', function_date: day(45), guest_count: 120, food_preference: 'non_veg', package_id: ids.custom, dishes: [ids.chicken, ids.vegStarter] }],
    }), 'iphash-custom-0000000001'])).r)
    ids.custom_enq = res.enquiry_id
    await as(db, ids.admin, async (tx) => {
      const q = (await one(tx, 'select public.create_quotation($1) id', [ids.custom_enq])).id
      const v = await one(tx, 'select pricing_mode, pricing_pending, total_amount from public.quotation_versions where quotation_id = $1', [q])
      assert.equal(v.pricing_mode, 'package')
      assert.equal(v.pricing_pending, true)
      await rejects(tx.query('select public.send_quotation($1)', [q]), '22023')
    })
  })
})

describe('assignment and salesperson isolation (scenarios 6–9)', () => {
  test('admin sees the website enquiry and assigns it to Sales A only', async () => {
    await as(db, ids.admin, (tx) => tx.query('select public.assign_enquiry($1, $2)', [ids.pub, ids.sA]))
    await as(db, ids.sA, async (tx) => {
      assert.equal((await tx.query('select id from public.enquiries where id = $1', [ids.pub])).rows.length, 1)
      assert.equal((await tx.query('select id from public.event_functions where enquiry_id = $1', [ids.pub])).rows.length, 2)
      assert.equal((await tx.query('select id from public.customers')).rows.length, 1, 'only the assigned customer')
    })
    await as(db, ids.sB, async (tx) => {
      assert.equal((await tx.query('select id from public.enquiries where id = $1', [ids.pub])).rows.length, 0)
      assert.equal((await tx.query('select id from public.customers')).rows.length, 0)
      assert.equal((await tx.query('select id from public.event_functions where enquiry_id = $1', [ids.pub])).rows.length, 0)
      await rejects(tx.query('select public.create_quotation($1)', [ids.pub]), '42501')
      await rejects(tx.query('select public.staff_save_event($1, $2)', [ids.pub, { event: {}, functions: [] }]), 'P0002')
    })
  })

  test('salesperson creates a walk-in event with the same builder rules; it is theirs alone', async () => {
    ids.walkin = (await as(db, ids.sB, (tx) => one(tx, 'select public.staff_save_event(null, $1) id', [{
      source: 'phone', customer: { full_name: 'Walk In Corp', phone: '+91 90000 00001', company_name: 'Acme' },
      event: { event_type: 'corporate', venue_name: 'Office' },
      functions: [{ name: 'Conference lunch', function_date: day(0), guest_count: 30, food_preference: 'veg', segment: 'corporate', package_id: ids.basic, dishes: [] }],
    }]))).id
    const e = await one(db, 'select assigned_to, source, created_by, status from public.enquiries where id = $1', [ids.walkin])
    assert.deepEqual(e, { assigned_to: ids.sB, source: 'phone', created_by: ids.sB, status: 'under_review' })
    await as(db, ids.sA, async (tx) => assert.equal((await tx.query('select id from public.enquiries where id = $1', [ids.walkin])).rows.length, 0))
  })
})

describe('quotation engine and approval (scenarios 10–13)', () => {
  test('salesperson prepares a package quotation; prices come from the catalogue', async () => {
    ids.q = (await as(db, ids.sA, (tx) => one(tx, 'select public.create_quotation($1) id', [ids.pub]))).id
    const fns = (await db.query('select f.name, f.rate, f.billable_guests, f.package_amount, f.addons_amount, f.total, f.pricing_pending from public.quotation_functions f join public.quotation_versions v on v.id = f.version_id where v.quotation_id = $1 order by f.sort_order', [ids.q])).rows
    // Mehendi: Basic veg 550 × max(40, 50) = 27,500; chai add-on has no price yet → pending.
    assert.deepEqual([fns[0].name, num(fns[0].rate), fns[0].billable_guests, num(fns[0].package_amount), fns[0].pricing_pending], ['Mehendi', 550, 50, 27500, true])
    // Wedding: Medium Both rate not set → pending.
    assert.deepEqual([fns[1].name, fns[1].rate, fns[1].billable_guests, fns[1].pricing_pending], ['Wedding', null, 250, true])
    const v = await one(db, 'select gst_rate, pricing_pending, status from public.quotation_versions where quotation_id = $1', [ids.q])
    assert.deepEqual([num(v.gst_rate), v.pricing_pending, v.status], [0, true, 'draft'])
  })

  test('salesperson cannot change prices, discounts or approve', async () => {
    const fn = await one(db, 'select f.id from public.quotation_functions f join public.quotation_versions v on v.id = f.version_id where v.quotation_id = $1 order by f.sort_order limit 1', [ids.q])
    await as(db, ids.sA, async (tx) => {
      await rejects(tx.query('select public.save_package_quotation($1, $2)', [ids.q, { functions: [{ id: fn.id, rate_override: '1' }] }]), '42501')
      await rejects(tx.query('select public.save_package_quotation($1, $2)', [ids.q, { discount_type: 'percent', discount_value: '50' }]), '42501')
      await rejects(tx.query('select public.send_quotation($1)', [ids.q]), '42501')
      await rejects(tx.query("select public.review_quotation($1, 'reject')", [ids.q]), '42501')
      await tx.query('select public.save_package_quotation($1, $2)', [ids.q, { notes_to_customer: 'Looking forward to your event.' }])
    })
  })

  test('submit → admin requests changes → salesperson resubmits → admin prices and approves (sends)', async () => {
    await as(db, ids.sA, (tx) => tx.query("select public.submit_quotation_for_approval($1, 'Please approve')", [ids.q]))
    assert.equal((await one(db, 'select approval_status from public.quotations where id = $1', [ids.q])).approval_status, 'pending_approval')
    await as(db, ids.sA, (tx) => rejects(tx.query('select public.save_package_quotation($1, $2)', [ids.q, { notes_to_customer: 'x' }]), '22023'))
    await as(db, ids.admin, (tx) => tx.query("select public.review_quotation($1, 'request_changes', 'Add the guest count for haldi')", [ids.q]))
    const note = await one(db, "select title, link from public.notifications where recipient_id = $1 and type = 'quotation_review'", [ids.sA])
    assert.match(note.title, /Changes requested/)
    await as(db, ids.sA, (tx) => tx.query('select public.submit_quotation_for_approval($1)', [ids.q]))

    // Admin prices the pending items: Both rate override, chai add-on price, then approves.
    const fns = (await db.query('select f.id, f.name from public.quotation_functions f join public.quotation_versions v on v.id = f.version_id where v.quotation_id = $1 order by f.sort_order', [ids.q])).rows
    const chai = await one(db, "select l.id from public.quotation_addon_lines l where l.quotation_function_id = $1 and l.name = 'Kulhad Chai Bar'", [fns[0].id])
    await as(db, ids.admin, async (tx) => {
      await rejects(tx.query('select public.send_quotation($1)', [ids.q]), '22023') // still pending pricing
      await tx.query('select public.save_package_quotation($1, $2)', [ids.q, {
        functions: [{ id: fns[1].id, rate_override: '1000' }, { id: fns[0].id, adjustment: '-500', adjustment_note: 'Loyalty' }],
        addon_lines: [{ id: chai.id, price_override: '40' }],
        valid_until: day(20),
      }])
      await tx.query('select public.send_quotation($1)', [ids.q])
    })
    const v = await one(db, 'select v.status, v.subtotal, v.gst_amount, v.total_amount, q.approval_status, q.status qs from public.quotation_versions v join public.quotations q on q.id = v.quotation_id where q.id = $1', [ids.q])
    // Mehendi 27,500 + chai 40 × 40 guests = 1,600 + Jain 0 − 500 = 28,600; Wedding 1,000 × 250 = 250,000.
    assert.deepEqual([v.status, num(v.subtotal), num(v.gst_amount), num(v.total_amount), v.approval_status, v.qs], ['sent', 278600, 0, 278600, 'approved', 'sent'])
    const reviews = (await db.query('select action from public.quotation_reviews where quotation_id = $1 order by id', [ids.q])).rows.map((r) => r.action)
    assert.deepEqual(reviews, ['submitted', 'changes_requested', 'submitted', 'approved'])
    const logged = await one(db, "select metadata from public.audit_log where action = 'quotation.version_sent' and entity_id = (select current_version_id::text from public.quotations where id = $1)", [ids.q])
    assert.ok(logged.metadata.price_overrides.length >= 2, 'rate override and add-on price recorded')
    assert.equal((await one(db, 'select status from public.enquiries where id = $1', [ids.pub])).status, 'quoted')
  })

  test('a sent version is locked, even for the admin', async () => {
    await as(db, ids.admin, (tx) => rejects(tx.query('select public.save_package_quotation($1, $2)', [ids.q, { notes_to_customer: 'x' }]), '22023'))
    await rejects(db.query('update public.quotation_functions set adjustment = 1 where version_id = (select current_version_id from public.quotations where id = $1)', [ids.q]), '42501')
  })

  test('rejection path: admin rejects; salesperson can revise and resubmit', async () => {
    const q = (await as(db, ids.sB, (tx) => one(tx, 'select public.create_quotation($1) id', [ids.walkin]))).id
    await as(db, ids.sB, (tx) => tx.query('select public.submit_quotation_for_approval($1)', [q]))
    await as(db, ids.admin, (tx) => tx.query("select public.review_quotation($1, 'reject', 'Corporate rate not agreed')", [q]))
    assert.equal((await one(db, 'select approval_status from public.quotations where id = $1', [q])).approval_status, 'rejected')
    await as(db, ids.sB, (tx) => tx.query('select public.submit_quotation_for_approval($1)', [q]))
    assert.equal((await one(db, 'select approval_status from public.quotations where id = $1', [q])).approval_status, 'pending_approval')
  })
})

describe('email claim (scenarios 15, 16)', () => {
  test('approved quotation emails go to the customer record; duplicates blocked; admin resend gets a new key', async () => {
    await as(db, ids.sA, (tx) => rejects(tx.query('select public.begin_quotation_email($1)', [ids.q]), '42501'))
    const first = await as(db, ids.admin, async (tx) => (await one(tx, 'select public.begin_quotation_email($1) r', [ids.q])).r)
    assert.equal(first.action, 'send')
    assert.equal(first.recipient, 'neha@example.com')
    await as(db, ids.admin, (tx) => tx.query("select public.finish_quotation_email($1, 'sent', 'msg_1')", [first.version_id]))
    const again = await as(db, ids.admin, async (tx) => (await one(tx, 'select public.begin_quotation_email($1) r', [ids.q])).r)
    assert.equal(again.action, 'already_sent')
    const resend = await as(db, ids.admin, async (tx) => (await one(tx, 'select public.begin_quotation_email($1, true) r', [ids.q])).r)
    assert.equal(resend.action, 'send')
    assert.notEqual(resend.idempotency_key, first.idempotency_key)
  })

  test('a draft (tentative) quotation can never be emailed', async () => {
    const q = (await one(db, 'select id from public.quotations where enquiry_id = $1', [ids.walkin])).id
    await as(db, ids.admin, (tx) => rejects(tx.query('select public.begin_quotation_email($1)', [q]), '22023'))
  })
})

describe('Final and payments (scenarios 17–20)', () => {
  test('payments need an approved quotation; salesperson cannot record', async () => {
    await as(db, ids.sA, (tx) => rejects(tx.query("select public.record_advance_payment($1, '1000', current_date, 'upi')", [ids.pub]), '42501'))
    await as(db, ids.admin, (tx) => rejects(tx.query("select public.record_advance_payment($1, '1000', current_date, 'upi')", [ids.walkin]), '22023'))
  })

  test('assigned salesperson marks the approved event Final; admin sees it', async () => {
    await as(db, ids.sB, (tx) => rejects(tx.query("select public.mark_event_final($1, 'x')", [ids.pub]), 'P0002'))
    await as(db, ids.sA, (tx) => tx.query("select public.mark_event_final($1, 'Customer confirmed by phone')", [ids.pub]))
    const r = await as(db, ids.admin, (tx) => one(tx, 'select e.status, q.status qs from public.enquiries e join public.quotations q on q.enquiry_id = e.id where e.id = $1', [ids.pub]))
    assert.deepEqual(r, { status: 'confirmed', qs: 'accepted' })
    assert.ok(await one(db, "select 1 from public.notifications where recipient_id = $1 and title like 'Event final:%'", [ids.admin]))
    assert.ok(await one(db, "select 1 from public.audit_log where action = 'booking.status_changed' and entity_id = $1 and actor_id = $2", [ids.pub, ids.sA]))
  })

  test('admin records advances; balance is correct; overpayment refused; void instead of delete', async () => {
    // (A server-side cleanup delete is allowed: see 20261212090500; app users never can.)
    await as(db, ids.admin, async (tx) => {
      ids.pay1 = (await one(tx, "select public.record_advance_payment($1, '100000', current_date, 'bank_transfer', 'UTR123', 'First advance') id", [ids.pub])).id
      await tx.query("select public.record_advance_payment($1, '50000.50', current_date, 'upi', 'UPI-77')", [ids.pub])
      await rejects(tx.query("select public.record_advance_payment($1, '200000', current_date, 'cash')", [ids.pub]), '22023')
      await rejects(tx.query("select public.record_advance_payment($1, '-5', current_date, 'cash')", [ids.pub]), '22023')
      await rejects(tx.query("select public.record_advance_payment($1, '5', current_date + 3, 'cash')", [ids.pub]), '22023')
    })
    let s = await as(db, ids.admin, (tx) => one(tx, 'select quotation_total, paid_amount, balance_amount from public.event_payment_summary where enquiry_id = $1', [ids.pub]))
    assert.deepEqual([num(s.quotation_total), num(s.paid_amount), num(s.balance_amount)], [278600, 150000.5, 128599.5])
    await as(db, ids.admin, (tx) => tx.query("select public.void_advance_payment($1, 'Entered twice')", [ids.pay1]))
    s = await as(db, ids.sA, (tx) => one(tx, 'select paid_amount, balance_amount from public.event_payment_summary where enquiry_id = $1', [ids.pub]))
    assert.deepEqual([num(s.paid_amount), num(s.balance_amount)], [50000.5, 228599.5], 'assigned salesperson can read the balance')
    await as(db, ids.sB, async (tx) => assert.equal((await tx.query('select id from public.advance_payments')).rows.length, 0))
    await as(db, ids.admin, (tx) => rejects(tx.query('delete from public.advance_payments where id = $1', [ids.pay1]), '42501'))
    await as(db, ids.admin, (tx) => rejects(tx.query('select 1 from public.advance_payments where id = $1 for update', [ids.pay1]).then(() => tx.query('delete from public.advance_payments where id = $1', [ids.pay1])), '42501'))
    await as(db, ids.admin, (tx) => rejects(tx.query('update public.advance_payments set amount = 1'), '42501'))
    assert.ok(await one(db, "select 1 from public.audit_log where action = 'payment.voided'"))
  })
})

describe('deactivation and history (scenarios 21, 22)', () => {
  test('a deactivated salesperson can no longer create events or quotations', async () => {
    await as(db, ids.admin, (tx) => tx.query('select public.admin_set_staff_active($1, false)', [ids.sB]))
    await as(db, ids.sB, async (tx) => {
      await rejects(tx.query('select public.staff_save_event(null, $1)', [{ functions: [] }]), '42501')
      await rejects(tx.query('select public.create_quotation($1)', [ids.walkin]), '42501')
      assert.equal((await tx.query('select id from public.enquiries')).rows.length, 0)
    })
  })

  test('migration-era enquiries keep their legacy quotation path', async () => {
    const c = await createUser(db, 'legacy@example.com', { phone: '+91 91111 22222' })
    const r = await as(db, c, (tx) => one(tx, 'select public.submit_enquiry($1) r', [{ event: { event_type: 'birthday', event_date: day(20), venue_name: 'Home', guest_count: 60, service_type: 'buffet' }, contact: { contact_name: 'Legacy', contact_phone: '+91 91111 22222', contact_email: 'legacy@example.com' }, dishes: [{ dish_id: ids.vegStarter, quantity: 60 }] }]))
    const enq = r.r.id ?? r.r.enquiry_id
    const q = (await as(db, ids.admin, (tx) => one(tx, 'select public.create_quotation($1) id', [enq]))).id
    assert.equal((await one(db, 'select pricing_mode from public.quotation_versions where quotation_id = $1', [q])).pricing_mode, 'itemised')
    await as(db, ids.admin, async (tx) => {
      await tx.query('select public.save_quotation_draft($1, $2)', [q, { pricing_mode: 'per_person', guest_count: '60', per_person_rate: '700', gst_rate: '5', valid_until: day(10), items: [{ dish_name: 'Hara Bhara Kebab', pricing_unit: 'per_person', quantity: '60' }] }])
      await tx.query('select public.send_quotation($1)', [q])
    })
    assert.equal(num((await one(db, 'select total_amount from public.quotation_versions where quotation_id = $1', [q])).total_amount), 44100)
    const mail = await as(db, ids.admin, async (tx) => (await one(tx, 'select public.begin_quotation_email($1) r', [q])).r)
    assert.equal(mail.recipient, 'legacy@example.com', 'account customers still get the email at their account address')
  })
})

// The staging guard must refuse anything that could reach the production project.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assertStagingEnv, PRODUCTION_PROJECT_REF } from '../../config/supabaseProjects.js'

const ok = { SUPABASE_ENVIRONMENT: 'staging', VITE_SUPABASE_URL: 'https://stagingref123.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_staging' }

test('accepts a marked, non-production staging project', () => {
  assert.equal(assertStagingEnv(ok, { productionSecret: 'sb_secret_prod' }), 'stagingref123')
})

test('refuses the production URL, the production key, or a missing marker', () => {
  assert.throws(() => assertStagingEnv({ ...ok, VITE_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co` }), /PRODUCTION/)
  assert.throws(() => assertStagingEnv(ok, { productionSecret: ok.SUPABASE_SECRET_KEY }), /production secret/)
  assert.throws(() => assertStagingEnv({ ...ok, SUPABASE_ENVIRONMENT: 'production' }), /SUPABASE_ENVIRONMENT=staging/)
  assert.throws(() => assertStagingEnv({ ...ok, VITE_SUPABASE_URL: '' }), /missing/)
})

// Which Supabase project is which. Used to keep staging work away from production.
//
// The production project ref is not a secret (it is part of the public Supabase URL and is
// already in .env.example). Keys are never stored here.

export const PRODUCTION_PROJECT_REF = 'drgmqxrniqrusvagktpw'

/** Directory holding the staging env files (git-ignored except the example). */
export const STAGING_ENV_DIR = 'env/staging'

export function projectRef(url) {
  try {
    return new URL(url).hostname.split('.')[0]
  } catch {
    return null
  }
}

/**
 * Throws unless `env` clearly points at a staging project:
 *  * SUPABASE_ENVIRONMENT=staging is set explicitly,
 *  * the URL is a real Supabase URL that is NOT the production project,
 *  * the secret key (if any) is not the one used for production (`productionSecret`).
 */
export function assertStagingEnv(env, { productionSecret } = {}) {
  const url = env.VITE_SUPABASE_URL
  const ref = projectRef(url)
  if (env.SUPABASE_ENVIRONMENT !== 'staging') {
    throw new Error(`Staging settings must set SUPABASE_ENVIRONMENT=staging (in ${STAGING_ENV_DIR}/.env.staging.local).`)
  }
  if (!url || !ref) throw new Error(`VITE_SUPABASE_URL is missing in ${STAGING_ENV_DIR}/.env.staging.local.`)
  if (ref === PRODUCTION_PROJECT_REF || url.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error('Refusing to continue: the staging settings point at the PRODUCTION Supabase project.')
  }
  if (productionSecret && env.SUPABASE_SECRET_KEY && env.SUPABASE_SECRET_KEY === productionSecret) {
    throw new Error('Refusing to continue: the staging secret key is the production secret key.')
  }
  return ref
}

// Adds a folder of dish images to the live menu.
//
//   node scripts/dish-images/import_dish_images.mjs <pack folder>           (dry run: changes nothing)
//   node scripts/dish-images/import_dish_images.mjs <pack folder> --apply
//
// The folder needs a manifest.csv with dish_name, menu_group (Vegetarian / Non-vegetarian)
// and image_file columns. An image is used only when exactly one dish has exactly that name,
// its veg/non-veg label agrees with menu_group, and it has no image yet. Everything else is
// skipped and reported. Only dishes.image_path is written. Safe to re-run.
//
// Server-side only: reads SUPABASE_SECRET_KEY from .env.local. Never import this from src/.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'

const BUCKET = 'dish-images'
const MAX_BYTES = 5 * 1024 * 1024 // the bucket's own limit
const LABELS = { Vegetarian: 'vegetarian', 'Non-vegetarian': 'non_vegetarian' }

const apply = process.argv.includes('--apply')
const folder = process.argv.slice(2).find((a) => !a.startsWith('--'))
if (!folder) {
  console.error('Usage: node scripts/dish-images/import_dish_images.mjs <pack folder> [--apply]')
  process.exit(1)
}

const env = loadEnv('production', process.cwd(), '')
if (!env.VITE_SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new Error('VITE_SUPABASE_URL and SUPABASE_SECRET_KEY must be set in .env.local.')
const db = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

function parseCsv(text) {
  const rows = [[]]
  let cell = ''
  let quoted = false
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (source[i + 1] === '"') cell += source[++i]
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',' || c === '\n') {
      rows.at(-1).push(cell)
      cell = ''
      if (c === '\n') rows.push([])
    } else cell += c
  }
  rows.at(-1).push(cell)
  const [header, ...body] = rows.filter((r) => r.some(Boolean))
  return body.map((r) => Object.fromEntries(header.map((name, i) => [name, r[i] ?? ''])))
}

function readImage(file) {
  const full = path.resolve(folder, file)
  if (!full.startsWith(path.resolve(folder) + path.sep)) throw new Error('image is outside the pack folder')
  const bytes = readFileSync(full)
  if (bytes.length > MAX_BYTES) throw new Error('image is larger than 5 MB')
  if (bytes.subarray(0, 3).toString('hex') !== 'ffd8ff') throw new Error('not a JPEG file')
  return bytes
}

/** Returns the dish to update, or throws with the reason to skip this row. */
async function findDish({ dish_name: name, menu_group: group }) {
  const label = LABELS[group]
  if (!label) throw new Error(`unknown menu_group "${group}"`)
  const { data, error } = await db.from('dishes').select('id, name, dietary_labels, image_path').eq('name', name)
  if (error) throw error
  if (data.length === 0) throw new Error('no dish with exactly this name')
  if (data.length > 1) throw new Error(`ambiguous: ${data.length} dishes have this name`)
  const [dish] = data
  if (!dish.dietary_labels.includes(label)) throw new Error(`the menu lists it as ${dish.dietary_labels.join(', ') || 'unlabelled'}, the manifest as ${label}`)
  if (dish.image_path) throw new Error('already has an image')
  return dish
}

async function addImage(dish, bytes) {
  const imagePath = `dishes/${randomUUID()}.jpg` // same scheme as uploads from the admin form
  const upload = await db.storage.from(BUCKET).upload(imagePath, bytes, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false })
  if (upload.error) throw upload.error
  // "image_path is null" again here, so an image added meanwhile is never overwritten.
  const { data, error } = await db.from('dishes').update({ image_path: imagePath }).eq('id', dish.id).is('image_path', null).select('id')
  if (error || data.length !== 1) {
    await db.storage.from(BUCKET).remove([imagePath])
    throw error ?? new Error('an image was added to this dish meanwhile')
  }
  return imagePath
}

const rows = parseCsv(readFileSync(path.join(folder, 'manifest.csv'), 'utf8'))
const repeated = (key, value) => rows.filter((r) => r[key] === value).length > 1
let done = 0
for (const row of rows) {
  try {
    if (repeated('dish_name', row.dish_name)) throw new Error('listed more than once in the manifest')
    const bytes = readImage(row.image_file)
    const dish = await findDish(row)
    const result = apply ? await addImage(dish, bytes) : 'would be added'
    done++
    console.log(`OK    ${row.dish_name} (${row.menu_group}): ${result}`)
  } catch (error) {
    console.log(`SKIP  ${row.dish_name}: ${error.message}`)
  }
}
console.log(`\n${apply ? 'Added' : 'Dry run: would add'} ${done} of ${rows.length} images; ${rows.length - done} skipped.`)

// How the public menu presents categories: meal order and friendlier names. Display only:
// the category names in the database (and everywhere else) are unchanged. Keys are the
// database names; a category not listed here keeps its name and goes after the listed ones,
// in the database's own order.

export const MENU_CATEGORY_DISPLAY = [
  // Drinks
  ['Beverages', 'Drinks'],
  ['Beverages - Mocktails', 'Mocktails'],
  ['Beverages - Healthy', 'Healthy Drinks'],
  // Soups
  ['Soups', 'Soups'],
  // Starters
  ['Starters', 'Starters'],
  ['Starters - Indian', 'Indian Starters'],
  ['Starters - International', 'International Starters'],
  // Salads
  ['Salads', 'Salads'],
  // Mains
  ['Main Course', 'Mains'],
  ['Mains - Indian', 'Indian Mains'],
  ['Mains - International', 'International Mains'],
  // Seafood
  ['Seafood - Indian', 'Indian Seafood'],
  ['Seafood - International', 'International Seafood'],
  // Dal
  ['Dal - Indian', 'Dal'],
  // Rice
  ['Rice', 'Rice'],
  ['Rice & Biryani', 'Rice & Biryani'],
  // Breads
  ['Breads / Roti', 'Breads & Roti'],
  ['Breads', 'Breads'],
  // Raita
  ['Raita', 'Raita'],
  ['Accompaniments', 'Accompaniments'],
  // Live counters
  ['Live Counters', 'Live Counters'],
  ['Counter - Chaat Bazaar', 'Chaat Bazaar'],
  ['Counter - Punjabi Fusion', 'Punjabi Fusion'],
  ['Counter - South Indian', 'South Indian Counter'],
  ['Counter - International', 'International Counter'],
  ['Counter - Thai', 'Thai Counter'],
  ['Counter - Lebanese', 'Lebanese Counter'],
  ['Counter - Live & Tapas', 'Live & Tapas'],
  // Desserts
  ['Desserts', 'Desserts'],
]

const POSITION = new Map(MENU_CATEGORY_DISPLAY.map(([name], i) => [name, i]))
const DISPLAY_NAME = new Map(MENU_CATEGORY_DISPLAY)

/** Menu display name: listed names are mapped; otherwise a "Counter - " prefix is dropped. */
export const menuCategoryName = (name) => DISPLAY_NAME.get(name) ?? name.replace(/^Counter\s*-\s*/i, '')

/** Categories in meal order, each with a `displayName`. Stable for unlisted categories. */
export function orderMenuCategories(categories) {
  return categories
    .map((c, i) => ({ ...c, displayName: menuCategoryName(c.name), rank: POSITION.get(c.name) ?? MENU_CATEGORY_DISPLAY.length + i }))
    .sort((a, b) => a.rank - b.rank)
}

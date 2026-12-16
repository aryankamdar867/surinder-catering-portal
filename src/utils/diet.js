/** 'Vegetarian' / 'Non-vegetarian' / 'Contains egg', or null when a dish is marked neither way. */
export function dietLabel(labels = []) {
  const veg = labels.includes('vegetarian') || labels.includes('vegan') || labels.includes('jain')
  const nonVeg = labels.includes('non_vegetarian')
  const egg = labels.includes('eggetarian')
  if (!veg && !nonVeg && !egg) return null
  return veg && !nonVeg && !egg ? 'Vegetarian' : nonVeg ? 'Non-vegetarian' : 'Contains egg'
}

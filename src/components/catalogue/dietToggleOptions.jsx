import DietMark from '@/components/catalogue/DietMark.jsx'
import { DIET_FILTERS } from '@/utils/catalogue.js'

const MARKS = { veg: ['vegetarian'], nonveg: ['non_vegetarian'] }

/** DIET_FILTERS as ToggleGroup options, with "All" first and the veg / non-veg marks. */
export const DIET_TOGGLE_OPTIONS = [
  { value: '', label: 'All' },
  ...DIET_FILTERS.map(([value, label]) => ({
    value,
    label,
    icon: MARKS[value] ? <DietMark labels={MARKS[value]} /> : undefined,
  })),
]

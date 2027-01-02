import {
  CakeSlice,
  ChefHat,
  Coffee,
  ConciergeBell,
  CookingPot,
  Croissant,
  CupSoda,
  Flame,
  GlassWater,
  IceCreamCone,
  Leaf,
  Salad,
  Soup,
  Sparkles,
  Sprout,
  Utensils,
  Wheat,
} from 'lucide-react'

/** Subtle botanical leaf sprig tucked into the top-right corner of package and add-on cards. */
export function CardLeafWatermark() {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className="pointer-events-none absolute -right-2 -top-2 size-28 select-none text-ivory-300/60"
    >
      <path
        d="M112 6C96 24 82 48 76 76M98 20C84 18 72 24 66 36C79 38 90 32 98 20ZM86 44C71 42 59 50 54 63C68 65 80 57 86 44ZM102 44C106 58 100 72 88 79C85 65 91 52 102 44Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.18"
      />
    </svg>
  )
}

/** Delicate botanical corner branches framing the Add-ons section header. */
export function SectionLeaves() {
  const branch = (
    <svg viewBox="0 0 220 180" fill="none" className="h-40 w-48 sm:h-48 sm:w-56">
      <path
        d="M10 170C42 122 86 78 154 38M46 122C34 102 36 80 52 66C62 84 60 105 46 122ZM76 92C68 72 74 52 92 42C98 62 92 81 76 92ZM112 64C108 46 116 28 134 20C138 38 130 56 112 64ZM68 112C88 112 106 102 114 86C94 84 76 94 68 112ZM104 82C126 84 144 74 154 56C134 54 114 64 104 82Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.16"
      />
    </svg>
  )
  return (
    <>
      <div aria-hidden="true" className="pointer-events-none absolute -left-6 top-2 select-none text-ivory-300/75">
        {branch}
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute -right-6 top-2 -scale-x-100 select-none text-ivory-300/75">
        {branch}
      </div>
    </>
  )
}

/** Framed horizontal hairline flanking a centered icon at the top of a card. */
export function OrnamentalRule({ children }) {
  return (
    <div className="flex items-center gap-3">
      <span className="h-px flex-1 bg-ivory-200" aria-hidden="true" />
      <span className="shrink-0">{children}</span>
      <span className="h-px flex-1 bg-ivory-200" aria-hidden="true" />
    </div>
  )
}

/** Outline leaf ornament used on the Basic package card. */
export function OutlineLeafMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-5 text-maroon-800">
      <path
        d="M19.5 4.5C12.5 4.5 7 8.4 5.5 14.5C5 16.5 5.4 18.2 6.3 19.2C7.3 19.9 9 20.2 11 19.7C17 18.2 20.5 12.6 19.5 4.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M5 19.5C8.5 16 12.5 12 17 7.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

/** Filled maroon leaf ornament used on the Medium and High package cards. */
export function FilledLeafMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-5 text-maroon-800">
      <path
        d="M19.5 4.5C12.5 4.5 7 8.4 5.5 14.5C5 16.5 5.4 18.2 6.3 19.2C7.3 19.9 9 20.2 11 19.7C17 18.2 20.5 12.6 19.5 4.5Z"
        fill="currentColor"
      />
      <path d="M5 19.5C8.5 16 12.5 12 17 7.5" stroke="#fffdf9" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

const COURSE_ICONS = [
  ['welcome', Coffee],
  ['beverage', Coffee],
  ['soup', Soup],
  ['starter', ConciergeBell],
  ['main', CookingPot],
  ['dal', Soup],
  ['rice', Wheat],
  ['bread', Croissant],
  ['raita', GlassWater],
  ['salad', Salad],
  ['dessert', CakeSlice],
]

export function CourseIcon({ label }) {
  const key = String(label ?? '').toLowerCase()
  const Icon = COURSE_ICONS.find(([match]) => key.includes(match))?.[1] ?? Utensils
  return <Icon className="size-4 shrink-0 text-maroon-700/80" strokeWidth={1.6} aria-hidden="true" />
}

export function AddonCategoryIcon({ code }) {
  const Icon =
    code === 'beverage_bars' ? Coffee
      : code === 'desserts' ? CakeSlice
        : code === 'theme_counters' ? Flame
          : ChefHat
  return <Icon className="size-5 text-maroon-700" strokeWidth={1.6} aria-hidden="true" />
}

export function OptionCategoryIcon({ code }) {
  const Icon = code === 'dietary' ? Leaf : Utensils
  return <Icon className="size-5 text-maroon-700" strokeWidth={1.7} aria-hidden="true" />
}

const ADDON_ITEM_ICONS = [
  ['chai', Coffee],
  ['coffee', Coffee],
  ['tea', Coffee],
  ['mocktail', GlassWater],
  ['juice', CupSoda],
  ['lassi', CupSoda],
  ['chaas', CupSoda],
  ['ice cream', IceCreamCone],
  ['kulfi', IceCreamCone],
  ['jalebi', Flame],
  ['malpua', Flame],
  ['paan', Leaf],
  ['dhaba', CookingPot],
  ['kulcha', Croissant],
  ['chaat', Salad],
  ['south indian', Soup],
  ['lebanese', Utensils],
  ['noodle', Soup],
  ['tapas', ChefHat],
  ['jain', Sprout],
  ['garlic', Leaf],
  ['onion', Leaf],
  ['ghee', Flame],
]

export function AddonItemIcon({ name, categoryCode }) {
  const key = String(name ?? '').toLowerCase()
  const fallback =
    categoryCode === 'beverage_bars' ? CupSoda
      : categoryCode === 'desserts' ? Sparkles
        : categoryCode === 'dietary' ? Leaf
          : Utensils
  const Icon = ADDON_ITEM_ICONS.find(([match]) => key.includes(match))?.[1] ?? fallback
  return <Icon className="mt-0.5 size-4 shrink-0 text-maroon-700/75" strokeWidth={1.6} aria-hidden="true" />
}

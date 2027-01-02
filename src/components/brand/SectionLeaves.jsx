/** Delicate botanical corner branches for section and page backgrounds. */
export default function SectionLeaves() {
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

import { strToU8, zipSync } from 'fflate'

// Minimal Office Open XML (.xlsx) writer for data exports.
//
// Why not a spreadsheet library: the only maintained SheetJS builds are not on npm and the
// npm `xlsx` package has unpatched advisories; ExcelJS is ~1 MB. An export only needs typed
// cells, a header row, column widths, a frozen header and filters, which is a few XML parts
// zipped together (fflate is already a dependency of the PDF stack).
//
// Every text value is written as an inline string, never as a formula, so a value such as
// "=HYPERLINK(...)" entered by a customer is shown as text and never runs in Excel.
//
// Column types: text (default) · number · integer · money · percent · date (YYYY-MM-DD) ·
// datetime (ISO timestamp, shown in India time) · boolean (Yes/No).

const MAX_CELL_CHARS = 32_767 // Excel's limit per cell
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
const EXCEL_EPOCH_DAYS = 25_569 // 1970-01-01 as an Excel serial date
const DAY_MS = 86_400_000

// Style ids (index into cellXfs in styles.xml below).
const STYLE = { text: 0, header: 1, date: 2, datetime: 3, money: 4, integer: 5, number: 0, percent: 6, boolean: 0 }

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="dd mmm yyyy"/><numFmt numFmtId="165" formatCode="dd mmm yyyy hh:mm"/><numFmt numFmtId="166" formatCode="0.00&quot;%&quot;"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3D2B"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

// Characters XML 1.0 can't contain: control characters, U+FFFE/U+FFFF and lone surrogates
// (a matched surrogate pair, i.e. an emoji, is kept).
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g
const keepPairs = (match) => (match.length === 2 ? match : '')

export function escapeXml(value) {
  return String(value)
    .replace(INVALID_XML, keepPairs)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function columnName(index) {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

/** "2027-02-14" → Excel serial day number (no time zone involved). */
export function dateToSerial(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso))
  if (!m) return null
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS + EXCEL_EPOCH_DAYS
}

/** ISO timestamp → Excel serial date-time in India Standard Time. */
export function timestampToSerial(value) {
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? (ms + IST_OFFSET_MS) / DAY_MS + EXCEL_EPOCH_DAYS : null
}

/** Excel sheet names: ≤ 31 characters, none of []:*?/\ , unique (case-insensitive). */
export function sheetNames(names) {
  const used = new Set()
  return names.map((raw) => {
    const base = (String(raw).replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'Sheet').slice(0, 31)
    let name = base
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - String(i).length - 1)} ${i}`
    used.add(name.toLowerCase())
    return name
  })
}

function textOf(value) {
  if (Array.isArray(value)) return value.filter((v) => v !== null && v !== undefined && v !== '').join(', ')
  return String(value)
}

/** One cell's XML, or '' for an empty value. */
export function cellXml(ref, value, type = 'text') {
  if (value === null || value === undefined || value === '') return ''
  let serial = null
  switch (type) {
    case 'number':
    case 'integer':
    case 'money':
    case 'percent': {
      const n = typeof value === 'number' ? value : Number(value)
      if (Number.isFinite(n)) return `<c r="${ref}" s="${STYLE[type]}"><v>${n}</v></c>`
      break // not a number: fall through to text so nothing is lost
    }
    case 'date':
      serial = dateToSerial(value)
      break
    case 'datetime':
      serial = timestampToSerial(value)
      break
    case 'boolean':
      return inlineString(ref, value ? 'Yes' : 'No')
  }
  if (serial !== null) return `<c r="${ref}" s="${STYLE[type]}"><v>${serial}</v></c>`
  const text = textOf(value)
  return text === '' ? '' : inlineString(ref, text)
}

function inlineString(ref, text, style = 0) {
  const s = style ? ` s="${style}"` : ''
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text.slice(0, MAX_CELL_CHARS))}</t></is></c>`
}

const WIDTH_SAMPLE = 200
const DEFAULT_WIDTH = { date: 13, datetime: 18, money: 14, integer: 10, number: 11, percent: 9, boolean: 8 }

function columnWidth(column, rows) {
  let longest = column.header.length
  if (!DEFAULT_WIDTH[column.type]) {
    for (const row of rows.slice(0, WIDTH_SAMPLE)) {
      const v = column.value(row)
      if (v !== null && v !== undefined) longest = Math.max(longest, textOf(v).split('\n')[0].length)
    }
  } else {
    longest = Math.max(longest, DEFAULT_WIDTH[column.type])
  }
  return Math.min(Math.max(longest + 2, 8), 60)
}

/** A worksheet part. `sheet` = { columns: [{ header, type?, value(row) }], rows: [...] }. */
export function worksheetXml({ columns, rows }) {
  const lastCol = columnName(Math.max(columns.length - 1, 0))
  const lastRow = rows.length + 1
  const header = columns.map((c, i) => inlineString(`${columnName(i)}1`, c.header, STYLE.header)).join('')
  const body = rows
    .map((row, r) => {
      const n = r + 2
      const cells = columns
        .map((c, i) => cellXml(`${columnName(i)}${n}`, c.value(row), c.typeOf ? c.typeOf(row) : c.type))
        .join('')
      return `<row r="${n}">${cells}</row>`
    })
    .join('')
  const cols = columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${columnWidth(c, rows)}" customWidth="1"/>`)
    .join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    (cols ? `<cols>${cols}</cols>` : '') +
    `<sheetData><row r="1">${header}</row>${body}</sheetData>` +
    (columns.length ? `<autoFilter ref="A1:${lastCol}${lastRow}"/>` : '') +
    '</worksheet>'
  )
}

/**
 * Builds a complete .xlsx file. `sheets` = [{ name, columns, rows }].
 * Returns the file as a Uint8Array.
 */
export function buildWorkbook(sheets) {
  if (!sheets.length) throw new Error('A workbook needs at least one sheet.')
  const names = sheetNames(sheets.map((s) => s.name))
  const files = {}

  files['[Content_Types].xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('') +
      '</Types>',
  )
  files['_rels/.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
  )

  const filters = sheets
    .map((s, i) =>
      s.columns.length
        ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">` +
          `${escapeXml(`'${names[i].replace(/'/g, "''")}'`)}!$A$1:$${columnName(s.columns.length - 1)}$${s.rows.length + 1}</definedName>`
        : '',
    )
    .join('')
  files['xl/workbook.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<bookViews><workbookView/></bookViews><sheets>' +
      names.map((name, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
      '</sheets>' +
      (filters ? `<definedNames>${filters}</definedNames>` : '') +
      '</workbook>',
  )
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>',
  )
  files['xl/styles.xml'] = strToU8(STYLES_XML)
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(worksheetXml(sheet))
  })

  return zipSync(files, { level: 6 })
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

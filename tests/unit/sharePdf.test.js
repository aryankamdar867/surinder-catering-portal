// Unit tests for sharing the quotation PDF (src/utils/sharePdf.js) on a phone and on desktops,
// with stand-in browsers. Run with `npm run test:unit`.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { canSharePdf, pdfFile, sharePdf } from '../../src/utils/sharePdf.js'

const domError = (name) => Object.assign(new Error(name), { name })

/** A browser whose share sheet accepts files (Android Chrome, iOS Safari, Chrome/Edge on Windows). */
function phone({ fail = null } = {}) {
  const calls = []
  return {
    calls,
    canShare: (data) => Array.isArray(data?.files) && data.files.every((f) => f.type === 'application/pdf'),
    share: async (data) => {
      calls.push(data)
      if (fail) throw domError(fail)
    },
  }
}
/** Desktop Firefox / Linux: no Web Share at all. */
const desktopNoShare = {}
/** A browser that can share links and text but not files (e.g. older desktop Safari). */
const desktopTextOnly = { share: async () => {}, canShare: (data) => !data?.files?.length }

describe('pdfFile', () => {
  test('wraps the generated PDF as a .pdf File', () => {
    const f = pdfFile(new Blob(['%PDF-1.7']), 'Quotation-Q-2027-0001-v2.pdf')
    assert.equal(f.name, 'Quotation-Q-2027-0001-v2.pdf')
    assert.equal(f.type, 'application/pdf')
    assert.equal(pdfFile(new Blob(['x']), 'Q-1').name, 'Q-1.pdf')
    assert.equal(pdfFile(new Blob(['x']), null).name, 'quotation.pdf')
  })
})

describe('canSharePdf', () => {
  test('mobile (and desktops with a share sheet): file sharing is available', () => {
    assert.equal(canSharePdf(phone()), true)
  })
  test('desktop without Web Share, or text-only sharing, falls back', () => {
    assert.equal(canSharePdf(desktopNoShare), false)
    assert.equal(canSharePdf(desktopTextOnly), false)
    assert.equal(canSharePdf(undefined), false)
    assert.equal(canSharePdf({ share() {}, canShare() { throw new TypeError('bad') } }), false)
    assert.equal(canSharePdf(phone(), null), false)
  })
})

describe('sharePdf', () => {
  const file = pdfFile(new Blob(['%PDF-1.7']), 'Quotation.pdf')

  test('mobile: shares exactly the PDF and the pre-filled message', async () => {
    const nav = phone()
    assert.equal(await sharePdf({ file, text: 'Hi Priya,\nTotal ₹2,75,000', title: 'Q-2027-0001', nav }), 'shared')
    assert.equal(nav.calls.length, 1)
    assert.deepEqual(nav.calls[0].files, [file])
    assert.equal(nav.calls[0].text, 'Hi Priya,\nTotal ₹2,75,000')
    assert.equal(nav.calls[0].title, 'Q-2027-0001')
    assert.equal(nav.calls[0].url, undefined) // no link to the file is ever shared
  })

  test('closing the share sheet is a cancel, not an error', async () => {
    assert.equal(await sharePdf({ file, text: 'x', nav: phone({ fail: 'AbortError' }) }), 'cancelled')
  })

  test('an expired tap asks for another tap', async () => {
    assert.equal(await sharePdf({ file, text: 'x', nav: phone({ fail: 'NotAllowedError' }) }), 'retry')
  })

  test('desktop / unsupported: tells the caller to download and open the chat instead', async () => {
    assert.equal(await sharePdf({ file, text: 'x', nav: desktopTextOnly }), 'unsupported')
    assert.equal(await sharePdf({ file, text: 'x', nav: desktopNoShare }), 'unsupported')
    assert.equal(await sharePdf({ file, text: 'x', nav: phone({ fail: 'DataError' }) }), 'unsupported')
    assert.equal(await sharePdf({ file, text: 'x', nav: phone({ fail: 'TypeError' }) }), 'unsupported')
  })
})

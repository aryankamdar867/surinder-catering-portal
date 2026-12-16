// Business details printed on quotation PDFs (api/quotation-pdf.js) and the website footer.
//
// ⚠ FILL THESE IN BEFORE LAUNCH. Leave a value as null until you have the real one:
// null fields are simply left off the PDF, so nothing made-up is ever printed.

export const BUSINESS = {
  name: 'Surinder Caterers',
  tagline: null, // e.g. 'Wedding & event catering'
  address: 'C-201 Nancy Garden, Salunke Vihar Rd, Wanowrie, Pune 411040.', // from the company letterhead
  phone: '9822882682, 7350349732', // printed after "Mobile :" on the letterhead
  email: null,
  website: null,
  gstin: null, // 15-character GSTIN, printed as "GSTIN: …"
  serviceArea: null, // shown in the website footer, e.g. 'Pune and Pimpri-Chinchwad'
  fssaiLicence: null, // 14-digit FSSAI licence number, shown in the website footer

  // Shown in a "Payment details" box on the PDF. Leave everything null to hide the box.
  payment: {
    accountName: null,
    bankName: null,
    accountNumber: null,
    ifsc: null,
    branch: null,
    upiId: null,
  },

  // The company's standard quotation notes (from its own quotation letterhead). Printed as the
  // "Note" bullets on a quotation PDF when that quotation version has no terms of its own.
  // '{advance}' is replaced by the payment note: built from the quotation's own advance and
  // balance amounts when an advance is set, otherwise `defaultAdvanceTerm`.
  defaultAdvanceTerm: '70% advance to be given prior to the event. 30% on the day of the event.',
  standardTerms: [
    'The rates are non-commissionable and are valid only for the event.',
    'Number of people is based on the number of plates consumed or minimum guaranteed, whichever is higher. Rate revision will not be done if there is a reduction in the number of people during the event in an outdoor catering.',
    'Space, electricity and water must be provided by the client.',
    'Tables along with frill and cover that would be required for the set-up are to be provided by the client.',
    'No leftover food will be parcelled, and if requested, Surinder Caterers holds no liability for it.',
    '{advance}',
    'IN CASE OF CANCELLATION OF THE EVENT DUE TO ANY REASON, SURINDER CATERERS RESERVES THE RIGHT TO WITHHOLD 15% OF THE BILLING AMOUNT FROM THE ADVANCE GIVEN.',
  ],
}

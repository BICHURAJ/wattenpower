import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { FIELDS, SECTIONS, cleanFields, designChanges, designFields, fieldsFromJob, missingFields, supervisorFor, worksOrderDocx } from '../src/worksOrder.js'
import { buildMessage, isEmail } from '../src/gmail.js'

const documentXml = (fields) => strFromU8(unzipSync(new Uint8Array(worksOrderDocx(fields)))['word/document.xml'])

test('every field on the form is printed in the document, and nothing is left unfilled', () => {
  for (const f of Object.values(FIELDS)) {
    const options = f.options ? Object.keys(f.options) : f.type === 'tick' ? ['yes'] : null
    if (options) {
      for (const o of options) assert.equal(documentXml({ [f.key]: o }).split('☒').length - 1, 1, f.key + '=' + o)
    } else {
      const [value, shown] = f.type === 'date' ? ['2026-12-25', '25/12/2026'] : f.type === 'money' ? ['1234.50', '£1,234.50'] : ['~' + f.key + '~', '~' + f.key + '~']
      assert.ok(documentXml({ [f.key]: value }).includes(shown), f.key)
    }
  }
  assert.ok(!documentXml({}).includes('{{'))
})

test('typed text cannot break or rewrite the document', () => {
  const body = documentXml({ description: 'Tiles <b> & slate\nLine 2 {{price}}', price: '10.00' })
  assert.ok(body.includes('Tiles &lt;b&gt; &amp; slate</w:t><w:br/><w:t xml:space="preserve">Line 2 {{price}}'))
})

test('fields are tidied, and unknown or app-set ones ignored', () => {
  assert.deepEqual(cleanFields({ price: '£1,250', startDate: '2026-13-01', dno: 'g98', materials: 'nope', workSolar: 'yes', access: ' a\u0001b ', orderNo: 'X', hack: 1 }),
    { price: '1250.00', startDate: '', dno: 'g98', materials: '', workSolar: 'yes', access: 'a b' })
  assert.equal(cleanFields({ price: 'lots' }).price, '')
  assert.ok(missingFields({}).includes('Start date'))
  assert.equal(SECTIONS.length, 8)
})

test('a draft is filled in from the job, without the customer\'s price', () => {
  const f = fieldsFromJob({
    job: { products: ['solar', 'battery'], design: { panelMake: 'Acme', panelCount: 10, panelWatts: 430, batteryKwh: 5.2, pitch: 35, orientation: 'S' }, dno: { route: 'G99', status: 'Awaiting approval' }, installDate: new Date('2026-12-20') },
    client: { name: 'C', address: '1 High St', postcode: 'NN1 1AA' },
    quote: { items: [{ description: 'Solar system', qty: 1, unitPrice: 5500 }] },
    survey: { answers: { noAsbestos: 'no' } },
    user: { name: 'Staff', email: 's@example.com' },
  })
  assert.equal(f.siteAddress, '1 High St, NN1 1AA')
  assert.deepEqual([f.kwp, f.kwh, f.panelsQty, f.roofPitch, f.startDate, f.asbestos], ['4.3', '5.2', '10', '35° / S', '2026-12-20', 'suspected'])
  assert.equal(f.workOther, undefined)
  assert.equal(f.dno, undefined) // not approved yet
  assert.equal(f.price, undefined)
})

test('email addresses and headers are safe', () => {
  assert.ok(isEmail('a.b@example.co.uk'))
  for (const bad of ['', 'a@b', 'a@b.com, c@d.com', 'a@b.com\r\nBcc: x@y.com', 'A <a@b.com>']) assert.ok(!isEmail(bad), bad)
  const raw = buildMessage({ to: 'a@b.com', subject: 'Hi – £\r\nBcc: x@y.com', text: 'Hello £', attachments: [{ name: 'a"b.docx', contentType: 'x/y', data: Buffer.from('data') }] })
  assert.ok(!/^Bcc:/m.test(raw))
  assert.match(raw, /^Subject: =\?UTF-8\?B\?/m)
  assert.ok(raw.includes(Buffer.from('Hello £').toString('base64')))
  assert.ok(raw.includes('filename="a_b.docx"'))
})

test('system and products follow the design, but not over what was typed in', () => {
  const job = { products: ['solar', 'battery'], design: { panelMake: 'Acme', panelWatts: 430, panelCount: 10, inverterKw: 5, batteryMake: 'Cell', batteryKwh: 5.2, mounting: 'On-roof' } }
  const design = designFields(job)
  assert.deepEqual(design, { panelsModel: 'Acme 430 W', panelsQty: '10', inverterModel: '5 kW', inverterQty: '1', batteryModel: 'Cell', batteryQty: '1', mountingModel: 'On-roof', kwp: '4.3', kwh: '5.2' })
  // Drafted before the design: everything fills in.
  assert.deepEqual(designChanges({}, {}, designFields({ products: ['solar'] })), {})
  assert.deepEqual(designChanges({}, {}, design), design)
  // Design changed: untouched fields follow (or clear), typed and cleared ones stay.
  const next = designFields({ ...job, design: { ...job.design, panelCount: 12, mounting: '' } })
  assert.deepEqual(designChanges({ ...design, panelsModel: 'Mine', inverterModel: '' }, design, next), { panelsQty: '12', mountingModel: '', kwp: '5.16' })
})

test('the technical supervisor comes from the subcontractor, unless one was typed in', () => {
  const a = { contacts: [{ name: 'Bob', role: 'Site supervisor' }, { name: 'Sue', role: 'Technical Supervisor' }] }
  const b = { contacts: [{ name: 'Al', role: 'Director' }] }
  assert.equal(supervisorFor('', { to: a, engineer: 'Eng' }), 'Sue')
  assert.equal(supervisorFor('Eng', { to: a, engineer: 'Eng' }), 'Sue')
  assert.equal(supervisorFor('Sue', { from: a, to: b, engineer: 'Eng' }), 'Eng')
  assert.equal(supervisorFor('Sue', { from: a, to: null }), '')
  assert.equal(supervisorFor('Typed', { from: a, to: b, engineer: 'Eng' }), 'Typed')
})

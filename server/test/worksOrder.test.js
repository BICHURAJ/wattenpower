import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { deflateSync } from 'node:zlib'
import { SECTIONS, TYPES, cleanFields, fieldsOf, designChanges, designFields, fieldsFromJob, missingFields, printedSections, signatureImage, supervisorFor, worksOrderDocx } from '../src/worksOrder.js'
import { isSignToken, newSignToken, redactUrl, sha256 } from '../src/worksOrderSigning.js'
import { buildMessage, isEmail } from '../src/gmail.js'

const documentXml = (fields, type) => strFromU8(unzipSync(new Uint8Array(worksOrderDocx(fields, {}, type)))['word/document.xml'])

test('every field on the form is printed in the document, and nothing is left unfilled', () => {
  for (const type of Object.keys(TYPES)) {
    for (const f of Object.values(fieldsOf(type))) {
      const options = f.options ? Object.keys(f.options) : f.type === 'tick' ? ['yes'] : null
      if (options) {
        for (const o of options) assert.equal(documentXml({ [f.key]: o }, type).split('☒').length - 1, 1, type + ': ' + f.key + '=' + o)
      } else {
        const [value, shown] = f.type === 'date' ? ['2026-12-25', '25/12/2026'] : f.type === 'money' ? ['1234.50', '£1,234.50'] : ['~' + f.key + '~', '~' + f.key + '~']
        assert.ok(documentXml({ [f.key]: value }, type).includes(shown), type + ': ' + f.key)
      }
    }
    const blank = documentXml({}, type)
    assert.ok(!blank.includes('{{'), type)
    assert.ok(!blank.includes('Client phone') && !blank.includes('APEX'), type)
  }
})

test('a scaffolding works order has its own form and document', () => {
  assert.ok(documentXml({ acceptedBy: 'Scaff Co' }, 'scaffolding').includes('Accepted by Scaff Co'))
  assert.ok(documentXml({ acceptedBy: 'Roof Co' }).includes('Accepted by Roof Co'))
  assert.ok(documentXml({}, 'scaffolding').includes('Scaffold requirements'))
  assert.deepEqual(cleanFields({ elevFront: 'yes', ties: 'site', workSolar: 'yes', price: '900', erectBy: '2026-12-20' }, 'scaffolding'),
    { elevFront: 'yes', ties: 'site', price: '900.00', erectBy: '2026-12-20' })
  assert.deepEqual(missingFields({}, 'scaffolding'), ['Watten Power contact', 'Client name', 'Site address and postcode', 'Description / drawing ref.', 'Erect and hand over by', 'Agreed price £ (excl. VAT)'])
  assert.equal(TYPES.scaffolding.sections.length, 7) // so "Issue and acceptance" is section 8, as on the template

  const f = fieldsFromJob({
    type: 'scaffolding',
    job: { products: ['solar'], address: '2 Low Rd', postcode: 'NN2 2BB', installDate: new Date('2026-12-21'), scaffolding: { upDate: new Date('2026-12-18'), downDate: new Date('2027-01-08'), notes: 'Front and rear' } },
    client: { name: 'C' },
    survey: { answers: { propertyType: 'Detached', scaffold: 'Narrow side passage' } },
    user: { name: 'Sam', email: 'sam@wattenpower.co.uk' },
  })
  assert.deepEqual(f, {
    wpContact: 'Sam', wpDetails: 'sam@wattenpower.co.uk', clientName: 'C', siteAddress: '2 Low Rd, NN2 2BB', propertyType: 'Detached',
    description: 'Front and rear', erectBy: '2026-12-18', startDate: '2026-12-21', hireWeeks: '3', strikeDate: '2027-01-08',
    instructions: 'From the site survey: Narrow side passage',
  })

  const rows = Object.fromEntries(printedSections({ elevFront: 'yes', elevRear: 'yes', typeTower: 'yes', ties: 'site' }, 'scaffolding').flatMap((s) => s.rows.map((r) => [r.label, r.value])))
  assert.equal(rows.Elevations, 'Front, Rear')
  assert.equal(rows['Scaffold type'], 'Tower')
  assert.equal(rows['Tie positions agreed'], 'To be agreed on site')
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

// A real (blank, white) PNG, as the signature pad sends.
function png(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2
  const rows = Buffer.alloc((width * 3 + 1) * height, 255)
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
const dataUrl = (buf) => 'data:image/png;base64,' + buf.toString('base64')

test('a signature must be a small PNG of a sensible size', () => {
  const ok = signatureImage(dataUrl(png(400, 120)))
  assert.equal(ok.width, 400)
  assert.equal(ok.height, 120)
  for (const bad of [
    '', null, 'not a data url', 'data:image/jpeg;base64,' + png(40, 40).toString('base64'),
    dataUrl(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), // not a PNG
    dataUrl(png(3000, 100)), dataUrl(png(5, 5)), // too big / too small
    dataUrl(Buffer.concat([png(40, 40), Buffer.alloc(200 * 1024)])), // too many bytes
  ]) assert.equal(signatureImage(bad), null, String(bad).slice(0, 40))
})

test('signatures are printed in the "Signed" boxes, as pictures, only when given', () => {
  const unsigned = unzipSync(new Uint8Array(worksOrderDocx({})))
  assert.ok(!strFromU8(unsigned['word/document.xml']).includes('<w:drawing>'))
  assert.ok(!Object.keys(unsigned).some((k) => k.includes('signature')))

  const issued = { ...signatureImage(dataUrl(png(600, 150))), at: new Date('2026-12-15T10:30:00Z') }
  const accepted = { ...signatureImage(dataUrl(png(100, 400))), at: new Date('2026-12-16T09:00:00Z'), name: 'Bob <Roof>' }
  const files = unzipSync(new Uint8Array(worksOrderDocx({ issuedName: 'Ann <A&B>' }, { issued, accepted })))
  const body = strFromU8(files['word/document.xml'])
  assert.equal(body.split('<w:drawing>').length - 1, 2)
  assert.ok(body.indexOf('r:embed="rIdSig1"') < body.indexOf('r:embed="rIdSig2"')) // ours first, then theirs
  assert.ok(body.includes('Signed electronically 15/12/2026, 10:30')) // no name given
  assert.ok(body.includes('Signed electronically by Bob &lt;Roof&gt;, 16/12/2026, 09:00'))
  assert.ok(body.includes('Ann &lt;A&amp;B&gt;'))
  assert.ok(!body.includes('{{'))
  assert.deepEqual(Buffer.from(files['word/media/signature-issued.png']), issued.image)
  assert.ok(strFromU8(files['word/_rels/document.xml.rels']).includes('Target="media/signature-accepted.png"'))
  assert.ok(strFromU8(files['[Content_Types].xml']).includes('Extension="png"'))
  // A tall signature is kept to the box: 0.5in high at most, 2.2in wide at most.
  for (const [, cx, cy] of body.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"/g)) {
    assert.ok(Number(cx) <= 2.2 * 914400 && Number(cy) <= 0.5 * 914400 + 1)
  }
  // Typed text that looks like a marker stays text.
  assert.ok(documentXml({ description: '{{sig:issued}}' }).includes('{{sig:issued}}'))
})

test('the signing page shows the form as printed', () => {
  const sections = printedSections({ clientName: 'Jo', workSolar: 'yes', panelsModel: 'Aiko 450', panelsBy: 'wp', price: '1000', startDate: '2026-12-25' })
  const rows = Object.fromEntries(sections.flatMap((s) => s.rows.map((r) => [r.label, r.value])))
  assert.equal(rows['Client name'], 'Jo')
  assert.equal(rows['Type of work'], 'Solar PV roof installation')
  assert.equal(rows['Solar PV panels – make and model'], 'Aiko 450')
  assert.equal(rows['Solar PV panels – supplied by'], 'Watten Power')
  assert.equal(rows['Agreed price £ (excl. VAT)'], '£1,000.00')
  assert.equal(rows['Start date'], '25/12/2026')
  assert.ok(sections.every((s) => s.rows.length))
})

test('signing links are random and only their hash is kept', () => {
  const a = newSignToken('sub@example.com', new Date('2026-01-01'))
  const b = newSignToken('sub@example.com')
  assert.ok(isSignToken(a.token) && a.token !== b.token)
  assert.equal(a.record.hash, sha256(a.token))
  assert.ok(!JSON.stringify(a.record).includes(a.token))
  assert.equal(a.record.expiresAt.toISOString(), '2026-01-31T00:00:00.000Z')
  assert.ok(!isSignToken(a.token + 'x') && !isSignToken('../../etc'))
})

test('a signing link’s token never reaches the request log', () => {
  const { token } = newSignToken('', new Date())
  for (const end of ['', '/sign', '/document?format=pdf', '/signatures/issued']) {
    assert.equal(redactUrl('/api/public/works-orders/' + token + end), '/api/public/works-orders/[token]' + end)
  }
  assert.equal(redactUrl('/api/works-orders/abc'), '/api/works-orders/abc')
})

test('an order that has gone out by link, email or an earlier revision is kept', async () => {
  const { wasIssued } = await import('../src/models/WorksOrder.js')
  assert.ok(!wasIssued({ emails: [], revision: 0 }))
  assert.ok(wasIssued({ emails: [], issuedAt: new Date() }) && wasIssued({ emails: [{}] }) && wasIssued({ emails: [], revision: 1 }))
})

test('scaffolding hire dates follow the stage it has reached', async () => {
  const { hireDates } = await import('../src/worksOrderService.js')
  const d1 = new Date('2026-12-18'); const d2 = new Date('2027-01-04'); const d3 = new Date('2027-01-07')
  let h = hireDates({}, 'Hired', d1)
  assert.deepEqual(h, { hiredAt: d1, removalRequestedAt: undefined, removedAt: undefined })
  h = hireDates(h, 'Pending removal', d2)
  h = hireDates(h, 'Removed', d3)
  assert.deepEqual(h, { hiredAt: d1, removalRequestedAt: d2, removedAt: d3 })
  // Back a stage: the later dates go, the earlier stay.
  assert.deepEqual(hireDates(h, 'Hired', d3), { hiredAt: d1, removalRequestedAt: undefined, removedAt: undefined })
  assert.deepEqual(hireDates(h, 'Accepted', d3), { hiredAt: undefined, removalRequestedAt: undefined, removedAt: undefined })
})

test('an accepted installation works order keeps when the work started and finished', async () => {
  const { workDates } = await import('../src/worksOrderService.js')
  const { isAccepted } = await import('../src/models/WorksOrder.js')
  const d1 = new Date('2026-12-18'); const d2 = new Date('2026-12-21')
  const started = workDates(undefined, 'In Progress', d1)
  assert.deepEqual(started, { startedAt: d1, completedAt: undefined })
  const done = workDates(started, 'Completed', d2)
  assert.deepEqual(done, { startedAt: d1, completedAt: d2 })
  assert.deepEqual(workDates(done, 'In Progress', d2), started) // back a stage
  assert.deepEqual(workDates(done, 'Accepted', d2), { startedAt: undefined, completedAt: undefined })
  // Still accepted: the signed copy and its link keep working.
  assert.ok(isAccepted('In Progress') && isAccepted('Completed') && !isAccepted('Issued'))
})

test('the issue date is the date Watten Power signed, else the date it was sent', async () => {
  const { allFields } = await import('../src/worksOrderSigning.js')
  const order = { fields: new Map(), status: 'Issued', displayNo: 'WO-1', issuedAt: new Date('2026-12-16T09:00:00Z'), issuedBy: 'Alex', issueSignature: { name: 'Alex', at: new Date('2026-12-14T15:00:00Z') } }
  const f = allFields(order)
  assert.equal(f.dateIssued, '2026-12-14')
  assert.equal(f.issueDate, '2026-12-14')
  assert.equal(allFields({ ...order, issueSignature: undefined }).dateIssued, '2026-12-16') // issued before e-signatures
})

test('the signing page shows the order number and date issued in section 1', () => {
  for (const type of ['installation', 'scaffolding']) {
    const [details] = printedSections({ orderNo: 'WO-2026-01', dateIssued: '2026-12-14', subcontractorName: 'Hidden' }, type)
    assert.deepEqual(details.rows, [{ label: 'Works Order No.', value: 'WO-2026-01' }, { label: 'Date issued', value: '14/12/2026' }])
  }
})

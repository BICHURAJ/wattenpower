import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readProposal, missingSections } from '../src/reports/easyPvProposal.js'

// Text of two real Easy-PV proposals (customer details replaced), one per layout
// Easy-PV has used: the 9-page one and the older 10-page one with a cover letter.
const fixture = (name) => JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'))

test('reads the 9-page Easy-PV proposal', () => {
  const p = readProposal(fixture('easypv-9page.json'))
  assert.equal(p.customer.name, 'Sam Sample')
  assert.deepEqual(p.customer.address, ['1 Example Road Northampton West Northamptonshire', 'NN1 1AA'])
  assert.equal(p.preparedOn, 'October 19, 2026')
  assert.equal(p.validDays, 30)

  assert.equal(p.system.kw, 6.79)
  assert.equal(p.system.panelCount, 14)
  assert.equal(p.system.panelWatts, 485)
  assert.equal(p.system.inverterModel, 'Fox ESS H1 G2 6.0kW 1ph Hybrid Inverter')
  assert.equal(p.system.inverterWatts, 6000)
  assert.equal(p.system.batteryKwh, 0)
  assert.deepEqual(p.system.components.map((c) => c.type), ['Solar Panels', 'Inverter', 'Mounting'])
  assert.equal(p.system.components[0].count, 14)
  assert.match(p.system.components[0].description, /cutting-edge technology/)

  assert.equal(p.performance.generation, 5764)
  assert.equal(p.performance.zone, 'Zone 6')
  assert.deepEqual(p.performance.roofs[2], { name: 'Roof 3', orientation: 54, pitch: 30, shade: 0.96, kk: 859 })
  assert.deepEqual(
    [p.energy.directUse, p.energy.toGrid, p.energy.consumption, p.energy.fromSolar, p.energy.fromGrid],
    [2075, 3689, 7500, 2075, 5425],
  )

  assert.deepEqual([p.finance.before, p.finance.after, p.finance.saving, p.finance.paybackYears], [1234, 368, 866, 2])
  assert.deepEqual(p.finance.previousTariff, { name: 'Scottish Power', rate: 26.32 })
  assert.deepEqual(p.finance.exportTariff, { name: 'UK average export tariff (Q4 2026)', rate: 12 })
  assert.equal(p.finance.inflation, 3.5)

  assert.deepEqual([p.environment.currentKg, p.environment.totalKg, p.environment.carMiles, p.environment.trees], [1035, 1193, 4262, 55])

  assert.equal(p.quote.reference, '1791029')
  assert.equal(p.quote.by, 'Alex Example')
  // One summary line whose price is on the "Goods total" line.
  assert.deepEqual(p.quote.items, [{
    section: 'Goods',
    description: '6.79kW PV system comprising 14 AIKO 485W solar panels and a single phase Fox ESS inverter',
    price: 1549.8,
  }])
  assert.deepEqual([p.quote.net, p.quote.vatRate, p.quote.vat, p.quote.total], [1549.8, 0, 0, 1549.8])
  assert.equal(p.payment.option, 'Pay in Full')
  assert.deepEqual(p.payment.stages, [{ amount: 1549.8, label: 'Total payable including tax (On accepting the quote)' }])

  assert.equal(p.cashflow.length, 25)
  assert.deepEqual(p.cashflow[0], { year: 1, running: 0, yearlyCost: 1550, cumCost: 1550, yearlyBenefit: 862, cumBenefit: 862, cashflow: -688 })
  assert.deepEqual(missingSections(p), [])
})

test('reads the older 10-page proposal, with an itemised quote', () => {
  const p = readProposal(fixture('easypv-10page.json'))
  assert.equal(p.customer.name, 'Alex Example')
  assert.equal(p.system.kw, 3.24)
  assert.equal(p.system.panelCount, 6)
  assert.equal(p.system.inverterModel, 'InstaGen 3.6kW 1ph String (2 MPPTs)')
  assert.equal(p.system.components[0].count, 6)
  assert.equal(p.performance.generation, 1986)
  assert.equal(p.environment.totalKg, 411)
  assert.equal(p.finance.paybackYears, 6)
  assert.ok(p.quote.items.length > 5)
  assert.ok(p.quote.items.every((item) => item.price > 0 && item.description))
  const sum = p.quote.items.reduce((total, item) => total + item.price, 0)
  assert.ok(Math.abs(sum - p.quote.net) < 0.05, 'quote lines add up to the net total')
  assert.equal(p.cashflow.length, 25)
})

test('a quote-only PDF still gives the quote, and says what is missing', () => {
  const pages = [[
    ['Quote'],
    ['Sam Sample', 'Quote reference:', '123'],
    ['1 Example Road Coventry', 'Quote date:', '9/28/2026'],
    ['CV1 1AA', 'Quote by:', 'Alex Example'],
    ['Price', 'Description of goods and services'],
    ['Goods'],
    ['£420.00', '5 × Trina 460W solar panels'],
    ['£868.00', 'Fox ESS H1 G2 3.0kW 1ph Hybrid Inverter inverter'],
    ['System cost', '£1,288.00'],
    ['Total before VAT', '£1,288.00'],
    ['VAT at 0%', '£0.00'],
    ['Total including VAT', '£1,288.00'],
  ]]
  const p = readProposal(pages)
  assert.equal(p.customer.name, 'Sam Sample')
  assert.deepEqual(p.customer.address, ['1 Example Road Coventry', 'CV1 1AA'])
  assert.equal(p.quote.items.length, 2)
  assert.equal(p.quote.total, 1288)
  assert.deepEqual(missingSections(p), ['system size', 'generation estimate', 'savings'])
})

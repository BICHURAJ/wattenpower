import { test } from 'node:test'
import assert from 'node:assert/strict'
import { annualUse, sizing, solarFlags, suggestedSolarOutcome } from '../src/leads/solarScreening.js'
import { financeRules } from '../src/leads/ozevScreening.js'

const good = {
  tenure: 'owner', buildingType: 'semi', listed: 'no', conservationArea: 'no', roofType: 'tile', roofOrientation: 'S',
  roofCondition: 'good', shading: 'none', supply: 'single', consumerUnit: 'modern', annualKwh: 3500, roofPanels: 8,
}

test('use comes from kWh, or from the monthly bill', () => {
  assert.deepEqual(annualUse({ annualKwh: 3200 }), { kwh: 3200, from: 'given' })
  assert.equal(annualUse({ monthlyBill: 100 }).kwh, Math.round(((1200 - 200) / 26.11) * 100))
  assert.equal(annualUse({}), null)
})

test('sizing follows the roof, orientation and shading', () => {
  const s = sizing(good, ['solar'])
  assert.equal(s.kWp, 3.4) // 8 x 0.43
  assert.equal(s.generation, Math.round(3.4 * 850))
  assert.equal(s.dno, 'G98')
  assert.ok(sizing({ ...good, roofOrientation: 'EW' }).generation < s.generation)
  assert.ok(sizing({ ...good, shading: 'heavy' }).generation < s.generation)
})

test('a bigger system or a battery on single phase needs G99', () => {
  assert.equal(sizing({ ...good, roofPanels: 12 }, ['solar']).dno, 'G99')
  assert.equal(sizing(good, ['solar', 'battery']).dno, 'G99')
  assert.equal(sizing({ ...good, roofPanels: 12, supply: 'three' }, ['solar']).dno, 'G98')
  assert.equal(sizing({ ...good, annualKwh: 7300 }, ['battery']).batteryKwh, 10)
})

test('outcomes: good fit, checks, unsuitable', () => {
  assert.equal(suggestedSolarOutcome(good, ['solar']), 'goodFit')
  assert.equal(suggestedSolarOutcome({ ...good, listed: 'yes' }, ['solar']), 'surveyNeeded')
  assert.equal(suggestedSolarOutcome({ ...good, roofOrientation: 'N' }, ['solar']), 'unlikely')
  assert.equal(suggestedSolarOutcome({ ...good, roofType: 'asbestos' }, ['solar']), 'unlikely')
  assert.equal(suggestedSolarOutcome({ ...good, batteryLocation: 'loft' }, ['battery']), 'unlikely')
  assert.ok(solarFlags({ ...good, tenure: 'tenant' }, ['solar']).some((f) => /landlord/.test(f.text)))
})

test('no Phoenix finance for solar or battery on their own', () => {
  const house = { tenure: 'owner', propertyType: 'house', parking: 'driveway', parkingRights: 'yes', establishedCustomer: 'yes' }
  assert.equal(financeRules(house, ['solar']).allowed, false)
  assert.equal(financeRules(house, ['battery']).allowed, false)
  assert.equal(financeRules(house, ['ev', 'solar']).allowed, true) // EV part only
})

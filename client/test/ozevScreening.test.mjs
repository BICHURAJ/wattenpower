import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routeScheme, screeningFlags, suggestedOutcome, grantEstimate, financeRules } from '../src/leads/ozevScreening.js'

const flatRenter = {
  tenure: 'tenant', propertyType: 'flat', livesThere: 'yes', parking: 'allocatedBay', parkingRights: 'yes',
  parkingAccessible: 'yes', permissions: 'have', chargerSituation: 'new', mandatoryInstall: 'no', previousGrant: 'no',
  planningToMove: 'no', vehicleArrangement: 'owned', vehicleEligible: 'yes',
}

test('enquiries are routed as the guide says', () => {
  assert.equal(routeScheme({ tenure: 'owner', propertyType: 'house', parking: 'driveway', parkingRights: 'yes' }), 'standard')
  assert.equal(routeScheme(flatRenter), 'rentersFlats')
  assert.equal(routeScheme({ tenure: 'owner', propertyType: 'flat', parking: 'driveway', parkingRights: 'yes' }), 'rentersFlats')
  assert.equal(routeScheme({ tenure: 'owner', parking: 'onStreet' }), 'onStreet')
  assert.equal(routeScheme({ tenure: 'landlord', parking: 'driveway' }), 'landlord')
  assert.equal(routeScheme({ tenure: 'tenant', parking: 'sharedCarPark' }), 'review')
  assert.equal(routeScheme({ tenure: 'tenant', parking: 'driveway', parkingRights: 'unsure' }), 'review')
  assert.equal(routeScheme({ tenure: 'tenant' }), null)
})

test('a clean renter is potentially eligible; exclusions make it unlikely', () => {
  assert.equal(suggestedOutcome(flatRenter), 'potentiallyEligible')
  assert.equal(suggestedOutcome({ ...flatRenter, previousGrant: 'yes' }), 'unlikely')
  assert.equal(suggestedOutcome({ ...flatRenter, planningToMove: 'yes' }), 'unlikely')
  assert.equal(suggestedOutcome({ ...flatRenter, vehicleArrangement: 'shortLease' }), 'unlikely')
  assert.equal(suggestedOutcome({ ...flatRenter, previousGrant: 'unsure' }), 'furtherChecks')
  assert.equal(suggestedOutcome({ ...flatRenter, vehicleEligible: 'unchecked' }), 'furtherChecks')
  assert.equal(suggestedOutcome({ tenure: 'owner', propertyType: 'house', parking: 'driveway', parkingRights: 'yes' }), 'notGrant')
  assert.ok(screeningFlags({ ...flatRenter, tenure: 'lodger' }).some((f) => f.level === 'stop' && /Lodgers/.test(f.text)))
  assert.equal(suggestedOutcome({ ...flatRenter, tenure: 'lodger' }), 'unlikely')
})

test('landlords need registration and checks', () => {
  const landlord = { tenure: 'landlord', parking: 'driveway', landlordRegistration: 'none' }
  assert.equal(suggestedOutcome(landlord), 'unlikely')
  assert.equal(suggestedOutcome({ ...landlord, landlordRegistration: 'companiesHouse', socketAllowance: 50, sockets: 2 }), 'furtherChecks') // technical referral
})

test('grant estimates match the guide’s table', () => {
  const rows = [[600, 450, 150], [799, 500, 299], [999, 500, 499], [1199, 500, 699]]
  for (const [price, grant, balance] of rows) {
    const e = grantEstimate({ eligiblePrice: price, scheme: 'rentersFlats' })
    assert.equal(e.grant, grant, String(price))
    assert.equal(e.eligibleBalance, balance, String(price))
  }
  // Landlords: £500 per socket; renters: one socket only.
  assert.equal(grantEstimate({ eligiblePrice: 3000, sockets: 3, scheme: 'landlord' }).grant, 1500)
  assert.equal(grantEstimate({ eligiblePrice: 3000, sockets: 3, scheme: 'rentersFlats' }).grant, 500)
  assert.equal(grantEstimate({ eligiblePrice: 999, extras: 120, scheme: 'rentersFlats' }).customerPays, 619)
})

test('finance is blocked on cold calls and grant jobs', () => {
  const house = { tenure: 'owner', propertyType: 'house', parking: 'driveway', parkingRights: 'yes', establishedCustomer: 'yes' }
  assert.equal(financeRules(house).allowed, true)
  assert.equal(financeRules({ ...house, enquiryChannel: 'coldCall' }).allowed, false)
  assert.equal(financeRules(flatRenter).allowed, false)
  assert.equal(financeRules(house, ['ev', 'solar']).cautions.length, 1)
})

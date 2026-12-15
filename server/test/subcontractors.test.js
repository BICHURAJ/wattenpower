import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compliance, certsNeeded, certState, TRADES, TRADE_CERTS } from '../src/subcontractorRules.js'

const NOW = new Date('2026-12-01').getTime()
const days = (n) => new Date(NOW + n * 86400000)

test('each trade needs its certificates; employees add employers’ liability', () => {
  const ev = certsNeeded({ trades: ['evInstall'] })
  assert.deepEqual(ev.required.sort(), ['bs7671', 'competentPerson', 'evCharging', 'publicLiability'])
  assert.deepEqual(ev.recommended, ['ozev'])
  assert.ok(certsNeeded({ trades: ['labour'], hasEmployees: true }).required.includes('employersLiability'))
  // Recommended for one trade but required for another counts as required.
  assert.ok(!certsNeeded({ trades: ['scaffolding', 'labour'] }).recommended.includes('scaffold'))
})

test('certificate dates: valid, expiring within 30 days, expired', () => {
  assert.equal(certState({ expiresAt: days(60) }, NOW), 'valid')
  assert.equal(certState({ expiresAt: days(10) }, NOW), 'expiring')
  assert.equal(certState({ expiresAt: days(-1) }, NOW), 'expired')
  assert.equal(certState({}, NOW), 'valid')
})

test('compliance needs approval and every required certificate in date', () => {
  const sub = {
    approval: 'Approved', trades: ['scaffolding'],
    certificates: [
      { type: 'publicLiability', expiresAt: days(200), verifiedAt: days(-5) },
      { type: 'scaffold', expiresAt: days(300), verifiedAt: days(-5) },
    ],
  }
  assert.equal(compliance(sub, NOW).status, 'compliant')
  assert.equal(compliance({ ...sub, approval: 'Pending' }, NOW).status, 'notCompliant')
  assert.equal(compliance({ ...sub, certificates: [sub.certificates[0]] }, NOW).status, 'notCompliant')
  const expiring = { ...sub, certificates: [{ ...sub.certificates[0], expiresAt: days(5) }, sub.certificates[1]] }
  assert.equal(compliance(expiring, NOW).status, 'expiring')
  // An older expired copy doesn't count against a newer valid one.
  const renewed = { ...sub, certificates: [...sub.certificates, { type: 'publicLiability', expiresAt: days(-30) }] }
  assert.equal(compliance(renewed, NOW).status, 'compliant')
  // A missing recommended certificate is only a warning.
  assert.ok(compliance(sub, NOW).warnings.some((w) => /CSCS/.test(w)))
})

test('every trade has its certificate rules', () => {
  assert.deepEqual(Object.keys(TRADE_CERTS).sort(), Object.keys(TRADES).sort())
  assert.equal(TRADES.technicalSupervisor, 'Technical supervisor')
})

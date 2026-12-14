import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scaffoldStatus, statusAfterSteps, syncSteps } from '../src/scaffolding.js'

const ready = { siteSurveyCompleted: true, systemDesigned: true, quotationAccepted: true, dnoApplication: true }

test('older jobs take their scaffolding status from their steps', () => {
  assert.equal(scaffoldStatus({}), 'Not arranged')
  assert.equal(scaffoldStatus({ progress: { scaffoldingUp: true } }), 'Up')
  assert.equal(scaffoldStatus({ progress: new Map([['scaffoldingUp', true], ['scaffoldingDown', true]]) }), 'Removed')
  assert.equal(scaffoldStatus({ scaffolding: { status: 'Booked' } }), 'Booked')
})

test('the steps follow the status when their turn has come', () => {
  const up = syncSteps(['solar'], ready, 'Up')
  assert.equal(up.progress.scaffoldingUp, true)
  assert.equal(up.problem, null)
  const back = syncSteps(['solar'], up.progress, 'Booked')
  assert.equal(back.progress.scaffoldingUp, false)
  assert.equal(back.problem, null)
})

test('steps that are out of order are left alone, and it says why', () => {
  const early = syncSteps(['solar'], {}, 'Up')
  assert.ok(!early.progress.scaffoldingUp)
  assert.match(early.problem, /before "Scaffolding up"/)
  const removed = syncSteps(['solar'], { ...ready, scaffoldingUp: true }, 'Removed')
  assert.ok(!removed.progress.scaffoldingDown)
  assert.match(removed.problem, /before "Scaffolding removed"/)
  // Nothing to tick on a job without scaffolding steps, or when it isn't required.
  assert.deepEqual(syncSteps(['ev'], {}, 'Up'), { progress: {}, problem: null })
  assert.deepEqual(syncSteps(['solar'], ready, 'Not required'), { progress: ready, problem: null })
})

test('the status follows steps ticked by hand', () => {
  const up = { scaffoldingUp: true }
  const down = { scaffoldingUp: true, scaffoldingDown: true }
  assert.equal(statusAfterSteps('Booked', {}, up, true), 'Up')
  assert.equal(statusAfterSteps('Up', up, down, true), 'Removed')
  assert.equal(statusAfterSteps('Removed', down, up, true), 'Up')
  assert.equal(statusAfterSteps('Up', up, {}, true), 'Booked')
  assert.equal(statusAfterSteps('Up', up, {}, false), 'Not arranged')
  // Already down when the "up" step is ticked late; other steps; not required.
  assert.equal(statusAfterSteps('Removed', {}, up, true), 'Removed')
  assert.equal(statusAfterSteps('Requested', up, { ...up, installationInProgress: true }, true), 'Requested')
  assert.equal(statusAfterSteps('Not required', {}, up, false), 'Not required')
})

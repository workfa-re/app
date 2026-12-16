import { test } from 'node:test'
import assert from 'node:assert/strict'
import { available, dateRange, timesOn } from '../web/slots.mjs'

test('Daily starts and daylight saving changes are always expressed in Berlin time', () => {
  for (const [day, utc] of [
    ['2027-03-27', 14],
    ['2027-03-28', 13],
    ['2027-10-30', 13],
    ['2027-10-31', 14],
  ]) {
    const now = Date.parse(day + 'T11:00Z')
    const slots = timesOn(day, now)
    assert.equal(slots.length, 18)
    assert.equal(slots[0].value, day + 'T' + utc + ':00:00.000Z')
    assert.equal(slots[0].label, '15:00')
    assert.equal(slots.at(-1).label, '23:30')
    assert.ok(available(slots[0].value, now))
    assert.ok(!available(slots[0].value, slots[0].start))
    assert.ok(!available(day + 'T' + utc + ':04:00Z', now))
  }
})
test('Past slots and starts beyond 90 days are not offered', () => {
  const now = Date.parse('2026-12-30T22:30:00Z')
  const { min, max } = dateRange(now)
  assert.equal(min, '2026-12-31')
  assert.equal(timesOn('2026-12-30', now).length, 0)
  assert.ok(timesOn(max, now).length > 0)
  assert.equal(timesOn('2027-04-04', now).length, 0)
  assert.equal(timesOn('', now).length, 0)
})

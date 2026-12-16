// Shared by the team and applicant interfaces. All offered times are after
// the Berlin DST switch, so the offset at 12:00 UTC applies to every slot.
const zone = 'Europe/Berlin'
const dayFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const hourFormat = new Intl.DateTimeFormat('de-DE', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' })
const oneDay = 86400000
export const sessionLength = 30 * 60000

/** @param {number} instant */
export function berlinDay(instant) {
  const parts = Object.fromEntries(dayFormat.formatToParts(instant).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** @param {string} day @param {number} offset */
export function shiftDay(day, offset) {
  return new Date(Date.parse(day + 'T12:00:00Z') + offset * oneDay).toISOString().slice(0, 10)
}

/** @param {string} day @param {number} now */
export function timesOn(day, now) {
  const noon = Date.parse(day + 'T12:00:00Z')
  if (!Number.isFinite(noon) || berlinDay(noon) !== day) return []
  const first =
    noon + (15 - Number(hourFormat.formatToParts(noon).find((p) => p.type === 'hour')?.value)) * 3600000
  return Array.from({ length: 18 }, (_, i) => {
    const start = first + i * sessionLength
    return {
      start,
      value: new Date(start).toISOString(),
      label: 15 + Math.floor(i / 2) + (i % 2 ? ':30' : ':00'),
    }
  }).filter(({ start }) => start > now && start <= now + 90 * oneDay)
}

/** @param {number} now */
export function dateRange(now) {
  const first = berlinDay(now)
  const last = berlinDay(now + 90 * oneDay)
  return {
    min: timesOn(first, now).length ? first : shiftDay(first, 1),
    max: timesOn(last, now).length ? last : shiftDay(last, -1),
  }
}

/** @param {string | null | undefined} at @param {number} now */
export function available(at, now) {
  const t = Date.parse(at || '')
  return Number.isFinite(t) && timesOn(berlinDay(t), now).some((slot) => slot.start === t)
}

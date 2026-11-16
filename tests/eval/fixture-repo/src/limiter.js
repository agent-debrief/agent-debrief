// Counts failed login attempts per client and blocks a client that fails too often.
// Counters live in memory only; they are lost when the process restarts.

const MAX_ATTEMPTS = 5
const WINDOW_MS = 60 * 1000

const failures = new Map()

function recordFailure(clientId, now) {
  const recent = (failures.get(clientId) || []).filter(t => now - t < WINDOW_MS)
  recent.push(now)
  failures.set(clientId, recent)
  return recent.length
}

function check(clientId, now) {
  const recent = (failures.get(clientId) || []).filter(t => now - t < WINDOW_MS)
  if (recent.length >= MAX_ATTEMPTS) {
    return { status: 429, body: 'Too many failed attempts. Try again later.' }
  }
  return { status: 200 }
}

module.exports = { MAX_ATTEMPTS, WINDOW_MS, recordFailure, check }

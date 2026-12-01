import Client from './models/Client.js'
import Quotation from './models/Quotation.js'
import Installation from './models/Installation.js'

// Is this enquiry from someone who's already a client? Matches on email,
// phone (ignoring spaces and +44 / 0), or postcode plus a word of the name,
// across the client's own details, other contacts and other sites.
//   strong: email or phone matched -- almost certainly them
//   possible: same postcode and a shared name -- check before linking

const escape = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const digits = (v) => String(v || '').replace(/\D/g, '')
const squash = (v) => String(v || '').replace(/\s+/g, '').toUpperCase()
const STOP = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'the', 'and', 'ltd', 'limited', 'example'])
const nameWords = (v) => String(v || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !STOP.has(w))

/** The last 10 digits, so 07700 900123 and +44 7700 900123 match. */
const phoneKey = (v) => { const d = digits(v); return d.length >= 9 ? d.slice(-10).replace(/^0/, '') : '' }
/** A regex finding those digits however they're spaced. */
const phoneRegex = (key) => new RegExp(key.split('').map(escape).join('\\D*') + '\\D*$')
const postcodeRegex = (pc) => new RegExp('^' + pc.split('').map(escape).join('\\s*') + '$', 'i')

/**
 * Clients that look like this person: [{ client, matchedOn: ['email', ...], strength }].
 * excludeId: a client to leave out.
 */
export async function findClientMatches({ email, phone, fullName, postcode }, { limit = 5 } = {}) {
  const or = []
  const mail = String(email || '').trim().toLowerCase()
  const phoneK = phoneKey(phone)
  const pc = squash(postcode)
  const words = nameWords(fullName)
  if (mail.includes('@')) {
    const re = new RegExp('^' + escape(mail) + '$', 'i')
    or.push({ email: re }, { 'contacts.email': re })
  }
  if (phoneK) {
    const re = phoneRegex(phoneK)
    or.push({ phone: re }, { 'contacts.phone': re })
  }
  if (pc.length >= 5 && words.length) {
    const re = postcodeRegex(pc)
    or.push({ postcode: re }, { 'sites.postcode': re })
  }
  if (!or.length) return []

  const candidates = await Client.find({ $or: or }).select('name contactPerson email phone address postcode status contacts sites').limit(50).lean()
  const matches = []
  for (const c of candidates) {
    const matchedOn = []
    const emails = [c.email, ...(c.contacts || []).map((x) => x.email)].map((e) => String(e || '').toLowerCase())
    if (mail && emails.includes(mail)) matchedOn.push('email')
    const phones = [c.phone, ...(c.contacts || []).map((x) => x.phone)].map(phoneKey)
    if (phoneK && phones.includes(phoneK)) matchedOn.push('phone')
    const postcodes = [c.postcode, ...(c.sites || []).map((s) => s.postcode)].map(squash)
    const theirWords = new Set([...nameWords(c.name), ...nameWords(c.contactPerson), ...(c.contacts || []).flatMap((x) => nameWords(x.name))])
    if (pc && postcodes.includes(pc) && words.some((w) => theirWords.has(w))) matchedOn.push('postcode and name')
    if (!matchedOn.length) continue
    matches.push({
      client: { _id: c._id, name: c.name, email: c.email, phone: c.phone, address: c.address, postcode: c.postcode, status: c.status },
      matchedOn,
      strength: matchedOn.includes('email') || matchedOn.includes('phone') ? 'strong' : 'possible',
    })
  }
  matches.sort((a, b) => (a.strength === b.strength ? b.matchedOn.length - a.matchedOn.length : a.strength === 'strong' ? -1 : 1))
  const top = matches.slice(0, limit)
  // What they already have with us.
  if (top.length) {
    const ids = top.map((m) => m.client._id)
    const [q, j] = await Promise.all([
      Quotation.aggregate([{ $match: { client: { $in: ids } } }, { $group: { _id: '$client', n: { $sum: 1 } } }]),
      Installation.aggregate([{ $match: { client: { $in: ids } } }, { $group: { _id: '$client', n: { $sum: 1 } } }]),
    ])
    const count = (list, id) => list.find((x) => String(x._id) === String(id))?.n || 0
    for (const m of top) { m.quotes = count(q, m.client._id); m.installations = count(j, m.client._id) }
  }
  return top
}

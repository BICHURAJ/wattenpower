// Subcontractors: the trades we use them for, the certificates and insurance
// we keep on file, and which of those each trade needs. compliance() works out
// whether a subcontractor can be sent to a job. The web app gets these lists
// from GET /api/subcontractors/config, so they're only defined here.
//
// What's "required" is Watten Power's policy: change it here.

export const TRADES = {
  electrical: 'Electrical',
  evInstall: 'EV charger installation',
  solarInstall: 'Solar PV / battery installation',
  roofing: 'Roofing',
  scaffolding: 'Scaffolding',
  groundworks: 'Groundworks / civils',
  technicalSupervisor: 'Technical supervisor',
  labour: 'General labour',
  other: 'Other',
}

// What a scaffolder puts up (Operations > Scaffolders > Scaffolding details).
export const SCAFFOLD_SERVICES = {
  tied: 'Independent tied scaffold',
  edge: 'Roof edge protection',
  loadingBay: 'Loading bay',
  tower: 'Tower',
  stairTower: 'Stair tower',
  chimney: 'Chimney scaffold',
  temporaryRoof: 'Temporary roof',
}

export const CERT_TYPES = {
  publicLiability: 'Public liability insurance',
  employersLiability: 'Employers’ liability insurance',
  professionalIndemnity: 'Professional indemnity insurance',
  competentPerson: 'Competent person scheme (NICEIC / NAPIT / ELECSA)',
  bs7671: 'BS 7671 wiring regulations (18th Edition)',
  evCharging: 'EV charging installation qualification',
  ozev: 'OZEV authorised installer',
  mcs: 'MCS certification',
  scaffold: 'Scaffolding (CISRS card / NASC membership)',
  cscs: 'CSCS card',
  access: 'IPAF / PASMA (access equipment)',
  asbestos: 'Asbestos awareness',
  firstAid: 'First aid',
  other: 'Other',
}

/** Certificates each trade needs (required) or should have (recommended). */
export const TRADE_CERTS = {
  electrical: { required: ['competentPerson', 'bs7671'], recommended: [] },
  evInstall: { required: ['competentPerson', 'bs7671', 'evCharging'], recommended: ['ozev'] },
  solarInstall: { required: ['competentPerson', 'bs7671'], recommended: ['mcs'] },
  roofing: { required: [], recommended: ['access'] },
  scaffolding: { required: ['scaffold'], recommended: ['cscs'] },
  groundworks: { required: [], recommended: ['cscs'] },
  technicalSupervisor: { required: [], recommended: ['bs7671', 'cscs'] },
  labour: { required: [], recommended: ['cscs'] },
  other: { required: [], recommended: [] },
}
/** Everyone: public liability. With employees: employers' liability too (a legal requirement). */
export const ALWAYS_REQUIRED = ['publicLiability']

export const STATUSES = ['Active', 'On hold', 'Inactive']
export const APPROVALS = ['Pending', 'Approved', 'Not approved']
export const EXPIRING_DAYS = 30

const DAY = 86400000

/** One certificate's state: valid / expiring / expired (no expiry date = valid). */
export function certState(cert, now = Date.now()) {
  if (!cert?.expiresAt) return 'valid'
  const left = new Date(cert.expiresAt).getTime() - now
  if (left < 0) return 'expired'
  if (left <= EXPIRING_DAYS * DAY) return 'expiring'
  return 'valid'
}

/** The certificate types this subcontractor needs and should have. */
export function certsNeeded(sub) {
  const required = new Set(ALWAYS_REQUIRED)
  const recommended = new Set()
  if (sub?.hasEmployees) required.add('employersLiability')
  for (const t of sub?.trades || []) {
    for (const c of TRADE_CERTS[t]?.required || []) required.add(c)
    for (const c of TRADE_CERTS[t]?.recommended || []) recommended.add(c)
  }
  for (const c of required) recommended.delete(c)
  return { required: [...required], recommended: [...recommended] }
}

/**
 * Can we use them? { status, problems, warnings, nextExpiry, checks }
 *   status: compliant | expiring | notCompliant
 *   checks: one per needed type: { type, label, level, state: valid|expiring|expired|missing, cert }
 */
export function compliance(sub, now = Date.now()) {
  const { required, recommended } = certsNeeded(sub)
  const certs = sub?.certificates || []
  const best = (type) => certs.filter((c) => c.type === type)
    .sort((a, b) => (b.expiresAt ? new Date(b.expiresAt) : Infinity) - (a.expiresAt ? new Date(a.expiresAt) : Infinity))[0]
  const checks = [...required.map((t) => [t, 'required']), ...recommended.map((t) => [t, 'recommended'])].map(([type, level]) => {
    const cert = best(type)
    return { type, label: CERT_TYPES[type], level, state: cert ? certState(cert, now) : 'missing', cert: cert ? { _id: cert._id, expiresAt: cert.expiresAt, verified: Boolean(cert.verifiedAt) } : null }
  })
  const problems = []
  const warnings = []
  for (const c of checks) {
    const what = c.label + (c.state === 'missing' ? ' missing' : c.state === 'expired' ? ' expired' : c.state === 'expiring' ? ' expires ' + new Date(c.cert.expiresAt).toLocaleDateString('en-GB') : '')
    if (c.level === 'required' && (c.state === 'missing' || c.state === 'expired')) problems.push(what)
    else if (c.state !== 'valid') warnings.push(what)
    if (c.cert && !c.cert.verified && c.level === 'required' && c.state !== 'expired') warnings.push(c.label + ' not verified')
  }
  if (sub?.approval !== 'Approved') problems.push(sub?.approval === 'Not approved' ? 'Not approved' : 'Approval pending')
  const expiring = checks.some((c) => c.state === 'expiring')
  const upcoming = certs.map((c) => c.expiresAt).filter((d) => d && new Date(d).getTime() >= now).sort((a, b) => new Date(a) - new Date(b))
  return {
    status: problems.length ? 'notCompliant' : expiring ? 'expiring' : 'compliant',
    problems,
    warnings,
    nextExpiry: upcoming[0] || null,
    checks,
  }
}

export const configForClient = () => ({ trades: TRADES, scaffoldServices: SCAFFOLD_SERVICES, certTypes: CERT_TYPES, tradeCerts: TRADE_CERTS, alwaysRequired: ALWAYS_REQUIRED, statuses: STATUSES, approvals: APPROVALS, expiringDays: EXPIRING_DAYS })

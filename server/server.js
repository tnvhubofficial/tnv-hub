// TNV Hub Portal - Local Test Server
// Serves static frontend and handles Steps 1 to 5:
// - Step 1: 38 Districts
// - Step 2: Username check RPC
// - Step 3: Registration & validation
// - Step 4: Fixed Rs 365 payment, sequence starting from 0001, PDF generation
// - Step 5: Applicant Dashboard (Under Review status, zero whatsapp links, guard checks, login)

const { siteUrl, formatEventTimeRange } = require('./lib/publicDisplay.mjs');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { parse: parseQuery } = require('node:querystring');
const crypto = require('crypto');

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED REJECTION]', reason);
});
const supabaseBridge = require('./supabase_bridge');
const { createPhase1 } = require('./routes/phase1');
const { qrPdfCommands, qrPngBuffer } = require('./lib/qr');
const {
  isCrawlerUserAgent,
  isEventPubliclyVisible,
  buildEventOgMeta,
  renderOgMetaTags,
  buildMinimalCrawlerHtml,
  renderEventCardJpeg,
  renderOverviewCardJpeg
} = require('./lib/eventOg');
const { membershipPeriod, paymentYearLabel, dmy } = require('./lib/membership');
const {
  normalizeIndianMobile,
  isValidEmail: isValidEventEmail,
  isValidHttpUrl,
  validateEventCreateOrUpdate,
  validateRegistrationInput,
  normalizeParticipantCategory
} = require('./lib/eventValidation');
const { createMailer, mailConfig } = require('./mail/mailer');
const mailTemplates = require('./mail/templates');
const { createMailRoutes } = require('./routes/mailRoutes');
const portal = require('./lib/portal');
const { createDonations } = require('./routes/donations');
const { createSupportRoutes } = require('./routes/support');
const { createProjectsRoutes } = require('./routes/projects');
const ORG = require('./data/org');
const { CHENNAI_DISTRICT_ID, validateZoneWard } = require('./data/chennaiZones');
const { SUPPORTING_MEMBERSHIP_PLAN, validateTreeDedication } = require('./lib/membershipConfig');
const {
  PAID_VERIFICATION_SLA_HOURS,
  FREE_VERIFICATION_SLA_HOURS,
  VERIFICATION_BULK_LIMIT,
  deriveMemberVerificationRecord,
  normalizeVerificationStatus,
  validateTransition: validateVerificationTransition,
  queryVerificationQueue
} = require('./lib/verificationQueue');
const {
  normalizePhone: normalizeGlobalPhone,
  validatePhoneNorm: validateGlobalPhoneNorm,
  validatePersonName: validateGlobalPersonName,
  sanitizeSingleLine: sanitizeGlobalSingleLine,
  sanitizeMultiLine: sanitizeGlobalMultiLine
} = require('./lib/collabValidation');
const {
  CERTIFICATE_EVENT_CATEGORIES,
  normalizePhoneKey,
  phonesMatchNormalized,
  normalizeEventCategory,
  buildCertificateDedupKey,
  importLinkedCertificates
} = require('./lib/certificateLinking');
const {
  DISTRICT_CONSTITUENCIES,
  AFFILIATIONS,
  WORK_STUDY_STATUSES,
  WINGS,
  DEPARTMENTS_BY_WING,
  MODES_OF_WORK,
  VOLUNTEER_MODES_OF_WORK,
  PAST_FIELD_WORK_DEPARTMENTS
} = require('./data/constituencies');

const PORT = process.env.PORT || 3000;
const SECRET_KEY = supabaseBridge.SECRET_KEY;

// Hosted on Vercel (VERCEL is set there): no in-memory fallback, because function
// instances come and go and would lose data, and no built-in secrets, because this
// file is public. Every value below must be set as a Vercel environment variable.
const IS_HOSTED = Boolean(process.env.VERCEL);
const REQUIRED_HOSTED_ENV = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'AADHAAR_ENCRYPTION_KEY', 'ADMIN_PASSWORD'];
const MISSING_HOSTED_ENV = IS_HOSTED ? REQUIRED_HOSTED_ENV.filter(k => !process.env[k]) : [];
// Local development keeps the documented demo password
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPassword2026!';
const MEMBERSHIP_FEE_INR = 365;

// Receipt Sequence strictly starting from 0001
let receiptCounter = 1;
function generateReceiptNo() {
  return 'M/RCP-' + receiptCounter++;
}

// UTR Pattern Validator: checks length, junk repetition, sequential numbers
function isValidUtrNumber(utr) {
  if (typeof utr !== 'string') return false;
  const clean = utr.trim();
  if (!/^\d{12}$/.test(clean)) return false;

  // Reject all identical digits (e.g. 000000000000, 111111111111)
  if (/^(\d)\1{11}$/.test(clean)) return false;

  // Reject ascending/descending trivial sequences
  if (['012345678901', '123456789012', '987654321098', '098765432109'].includes(clean)) return false;

  return true;
}

// In-Memory Rate Limiter for payment attempts (IP / User)
const paymentRateLimits = new Map();
function checkPaymentRateLimit(identifier) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000; // 15 minutes
  const maxAttempts = 6;

  const userHistory = paymentRateLimits.get(identifier) || [];
  const validHistory = userHistory.filter(timestamp => now - timestamp < windowMs);

  if (validHistory.length >= maxAttempts) {
    paymentRateLimits.set(identifier, validHistory);
    return false; // Rate limit exceeded
  }

  validHistory.push(now);
  paymentRateLimits.set(identifier, validHistory);
  return true;
}

// TNV Member ID Sequence (Placeholder format: TNV-<district_code>-<0001>)
let tnvIdCounter = 1;
function generateTnvId(districtName) {
  const code = (districtName || 'TN').slice(0, 3).toUpperCase();
  const numStr = String(tnvIdCounter++).padStart(4, '0');
  return `TNV-${code}-${numStr}`;
}

const DISTRICTS = require('./data/districts.json');

// Clean Dropdown Options
const OPTIONS = {
  affiliations: AFFILIATIONS,
  categories: AFFILIATIONS, // legacy backwards compatibility
  work_study_statuses: WORK_STUDY_STATUSES,
  blood_groups: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'A1+', 'A1-', 'A2+', 'A2-', 'A1B+', 'A1B-', 'A2B+', 'A2B-', 'Bombay (Oh+)', 'Bombay (Oh-)', 'Other rare group', "Don't know"],
  genders: ['Male', 'Female', 'Other'],
  marital_statuses: ['Single', 'Married', 'Divorced', 'Widowed'],
  wings: WINGS,
  departments_by_wing: DEPARTMENTS_BY_WING,
  modes_of_work: MODES_OF_WORK,
  volunteer_modes_of_work: VOLUNTEER_MODES_OF_WORK,
  past_field_work_departments: PAST_FIELD_WORK_DEPARTMENTS,
  constituencies_by_district: DISTRICT_CONSTITUENCIES,
  occupations: [
    'School Student', 'College Student', 'Government Employee', 'Private Employee',
    'Software / IT Professional', 'Engineer / IT Professional', 'Doctor / Healthcare Worker',
    'Teacher / Professor', 'Business Owner / Entrepreneur', 'Self-Employed',
    'Farmer / Agriculturist', 'Lawyer / Legal Professional', 'Accountant / Finance Professional',
    'Social Worker / NGO Worker', 'Police / Armed Forces', 'Artist / Creative Professional',
    'Driver / Transport Worker', 'Daily Wage Worker', 'Labourer',
    'Homemaker', 'Retired', 'Unemployed', 'Other'
  ],
  designations: require('./data/designations.json').map(r => r.label)
};

// 13 Official Sectors for Step 14
const SECTOR_NAMES = [
  'Education & Literacy',
  'Health & Blood Donation',
  'Environmental Protection & Afforestation',
  'Disaster Relief & Emergency Response',
  'Women Empowerment & Safety',
  'Youth Development & Sports',
  'Rural Development & Agriculture',
  'Skill Training & Employment',
  'Child Welfare & Protection',
  'Senior Citizen Care',
  'Legal Aid & Civic Rights',
  'Animal Welfare',
  'Digital Literacy & Tech Support'
];

// Seed WhatsApp Links for Step 5
const WHATSAPP_LINKS = [
  { id: 1, kind: 'district', district_id: 3, label: 'Chennai District Volunteer WhatsApp Group', url: 'https://chat.whatsapp.com/mock-tnv-chennai' },
  { id: 2, kind: 'district', district_id: 4, label: 'Coimbatore District Volunteer WhatsApp Group', url: 'https://chat.whatsapp.com/mock-tnv-coimbatore' },
  { id: 3, kind: 'district', district_id: 14, label: 'Madurai District Volunteer WhatsApp Group', url: 'https://chat.whatsapp.com/mock-tnv-madurai' },
  { id: 4, kind: 'announcements', district_id: null, label: 'TNV Official Announcements Channel', url: 'https://chat.whatsapp.com/mock-tnv-announcements' },
  { id: 5, kind: 'social', district_id: null, label: 'TNV Social Initiatives Group', url: 'https://chat.whatsapp.com/mock-tnv-social' }
];

// Clean In-Memory Database (No hardcoded mock users - used only as offline fallback when SUPABASE_URL is not provided)
const inMemoryProfiles = [];
const inMemorySessions = {};
const inMemoryRefreshTokens = {};
const inMemoryPayments = [];
const inMemorySupportingOrders = [];
const inMemoryTreePlantations = [];
// Donations, campaigns and the donation registers live in routes/donations.js

const inMemoryNotifications = [];
const inMemoryEmails = [];

// Task Management: TODO, IN_PROGRESS, COMPLETED, CANCELLED (No dummy seeding)
const TASK_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED_FOR_REVIEW', 'COMPLETED', 'REWORK_REQUIRED', 'CANCELLED', 'OVERDUE', 'TODO'];
const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

// Event Lifecycle Statuses: Pending Approval, Draft, Published, Ongoing, Completed, Cancelled, Rejected
const EVENT_STATUSES = ['Pending Approval', 'Draft', 'Published', 'Ongoing', 'Completed', 'Cancelled', 'Rejected'];

// Helper: dynamic event status resolution based on IST date/time
function resolveEventStatus(evt) {
  if (!evt) return 'Draft';
  const st = evt.status || 'Draft';
  if (['Draft', 'Pending Approval', 'Pending_Approval', 'Rejected', 'Cancelled'].includes(st)) {
    return st === 'Pending_Approval' ? 'Pending Approval' : st;
  }
  if (['Completed', 'Concluded'].includes(st)) return 'Completed';
  if (!['Published', 'Upcoming', 'Ongoing'].includes(st)) return st;

  const now = new Date();
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const nowTime = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const startDate = evt.start_date || today;
  const endDate = evt.end_date || evt.start_date || today;
  const startTime = evt.start_time || '00:00';
  const endTime = evt.end_time || '23:59';

  if (today < startDate || (today === startDate && nowTime < startTime)) {
    return 'Published'; // Upcoming
  }
  // Once start date/time has arrived, remain Ongoing until Master Admin marks it Completed (or report is submitted).
  return 'Ongoing';
}

// Helper: evaluate if checkout is open automatically (1 hr before end_time strictly until end_time) or manually
function isCheckoutAutoOpen(evt) {
  if (!evt) return false;

  // 1. If event status is Completed, Cancelled, Rejected, or Draft: checkout is NEVER open
  const dynamicStatus = resolveEventStatus(evt);
  if (['Completed', 'Cancelled', 'Rejected', 'Draft', 'Pending Approval'].includes(dynamicStatus)) {
    return false;
  }

  // 2. Manual operator override (valid until closed or event marked Completed)
  if (evt.checkout_open === false) return false;
  if (evt.checkout_open === true) return true;

  // 3. Automatic window (Asia/Kolkata): Strictly on the event end date, 1 hour before end time up to end time
  try {
    const now = new Date();
    const today = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const endDate = String(evt.end_date || evt.start_date || today).slice(0, 10);
    const endTime = evt.end_time || '23:59';
    const [endH, endM] = endTime.split(':').map(Number);
    const endMinutes = (endH || 0) * 60 + (endM || 0);

    const nowIST = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false });
    const [nowH, nowM] = nowIST.split(':').map(Number);
    const nowMinutes = (nowH || 0) * 60 + (nowM || 0);

    if (today === endDate) {
      return nowMinutes >= (endMinutes - 60) && nowMinutes <= endMinutes;
    }
  } catch (_e) { }
  return false;
}

const { isMasterRole, listed, plainText, eventSummary, posterInfo } = require('./lib/publicEvents');

// Helper: check if user is an appointed organiser or admin of the event
function getUserEventAccess(user, evt) {
  if (!user || !evt) return { isOrganiser: false, isFullAccess: false, assignedDistricts: [] };
  if (user.role === 'master_admin' || user.role === 'admin') {
    return { isOrganiser: true, isFullAccess: true, assignedDistricts: null };
  }
  if (evt.created_by_user_id && evt.created_by_user_id === user.id) {
    return { isOrganiser: true, isFullAccess: true, assignedDistricts: null };
  }

  const userEmail = user.email ? user.email.toLowerCase() : '';
  const matchesOrg = (org) => Boolean(
    org && (
      (org.user_id && org.user_id === user.id) ||
      (userEmail && org.email && org.email.toLowerCase() === userEmail)
    )
  );

  if (evt.event_scope === 'statewide' && Array.isArray(evt.district_configs)) {
    const matchedDistricts = [];
    evt.district_configs.forEach(dc => {
      if (dc && Array.isArray(dc.organisers) && dc.organisers.some(matchesOrg)) {
        const dName = String(dc.district || '').trim();
        if (dName && !matchedDistricts.some(d => d.toLowerCase() === dName.toLowerCase())) {
          matchedDistricts.push(dName);
        }
      }
    });
    if (matchedDistricts.length > 0) {
      return { isOrganiser: true, isFullAccess: false, assignedDistricts: matchedDistricts };
    }
  }

  if (Array.isArray(evt.organisers) && evt.organisers.some(matchesOrg)) {
    return { isOrganiser: true, isFullAccess: true, assignedDistricts: null };
  }
  return { isOrganiser: false, isFullAccess: false, assignedDistricts: [] };
}

function isEventOrganiser(user, evt) {
  return getUserEventAccess(user, evt).isOrganiser;
}

function normalizeDistrictConfigs(configs) {
  if (!Array.isArray(configs)) return [];
  return configs.map(dc => ({
    district: String(dc?.district || '').trim(),
    venue: String(dc?.venue || '').trim(),
    location_url: String(dc?.location_url || '').trim(),
    organisers: (Array.isArray(dc?.organisers) ? dc.organisers : [])
      .filter(o => o && o.name && String(o.name).trim())
      .map(o => ({
        ...o,
        name: String(o.name).trim(),
        phone: normalizeIndianMobile(o.phone).normalized || String(o.phone || '').trim(),
        email: String(o.email || '').trim(),
        designation: String(o.designation || '').trim() || 'District Organiser'
      }))
  }));
}

// Helper: normalize public Google Drive image URLs so <img> tags can render them reliably
// Event banners are stored as base64 text inside the events data. Sending that
// text in every event list made each response hundreds of KB per event, so API
// responses carry a link to GET /api/events/:id/banner instead, which serves the
// same image as a cacheable file. `v` changes when the banner changes.
function eventBannerForClient(evt) {
  const raw = String((evt && (evt.image_url || evt.banner_url)) || '').trim();
  if (!raw.startsWith('data:')) return normalizeEventImageUrl(raw);
  const v = crypto.createHash('sha1').update(raw.slice(-2048)).update(String(raw.length)).digest('hex').slice(0, 10);
  return `/api/events/${encodeURIComponent(evt.id)}/banner?v=${v}`;
}

// The event editor sends back the banner it was given; when that is the event's
// own banner link, the stored image is kept as it is.
const OWN_BANNER_LINK_RE = /\/api\/events\/[^/?#]+\/banner(\?|$)/;

function normalizeEventImageUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:')) return trimmed;

  const fileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch) return `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w1600`;

  const lh3Match = trimmed.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/i);
  if (lh3Match) return `https://drive.google.com/thumbnail?id=${lh3Match[1]}&sz=w1600`;

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.includes('drive.google.com') || parsed.hostname.includes('docs.google.com')) {
      const idParam = parsed.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
        return `https://drive.google.com/thumbnail?id=${idParam}&sz=w1600`;
      }
    }
  } catch (_e) { }

  return trimmed;
}

// Helper: parse event capacity (0 or null = unlimited)
function parseEventCapacity(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Shared Cache-Control and Response Helper to prevent CDN edge and browser stale caching
function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  return res.end(JSON.stringify(data));
}

function activeMaster(profile) {
  return profile?.role === 'master_admin' && profile.status === 'approved' && !profile.blocked;
}

function localLoginProfile(identifier) {
  const key = identifier.trim().toLowerCase();
  return inMemoryProfiles.find(p =>
    (key.includes('@') ? p.email : p.username)?.toLowerCase() === key
  );
}

// Only used after verifying the organisation password. This lookup cannot grant access.
async function sharedMasterName(identifier) {
  if (supabaseBridge.isConfigured()) {
    const rows = await supabaseBridge.adminRows('profiles',
      '?select=full_name&role=eq.master_admin&blocked=eq.false&status=eq.approved&email=eq.' +
      encodeURIComponent(identifier.trim().toLowerCase()) + '&limit=1');
    return rows[0] && (rows[0].full_name || 'Master Admin');
  }
  const profile = localLoginProfile(identifier);
  return !IS_HOSTED && activeMaster(profile) && (profile.full_name || 'Master Admin');
}

async function verifyScannerAdmin(identifier, password) {
  if (!identifier || !password) return false;
  if (supabaseBridge.isConfigured()) {
    const login = await supabaseBridge.loginUser(identifier, password);
    return !login?.error && activeMaster(login?.profile);
  }
  const profile = localLoginProfile(identifier);
  return !IS_HOSTED && activeMaster(profile) && profile.password === password;
}

// Seed the demo Master Admin for the in-memory fallback (sign in via /api/login)
function ensureInMemoryDemoAdmin() {
  if (inMemoryProfiles.some(p => p.username === 'masteradmin')) return;
  inMemoryProfiles.push({
    id: 'adm_masteradmin',
    username: 'masteradmin',
    password: ADMIN_PASSWORD,
    full_name: 'Master Administrator',
    email: 'masteradmin@tnv.org',
    phone: '9840199999',
    district_id: 3,
    district_name: 'Chennai',
    aadhaar: '999988887777',
    aadhaar_last4: '7777',
    status: 'approved',
    role: 'master_admin',
    membership_paid: true,
    created_at: new Date().toISOString()
  });
}

const inMemoryCallLogs = [];
const { appointmentRoles, recommendedRole, WINGS: appointmentWings } = require('./lib/tnvRoles.mjs');
const { validateContact, publicContact } = require('./lib/appointmentContact');
const inMemoryDrafts = new Map();
const inMemoryScores = [];
const inMemoryVerifications = [];
const inMemoryAuditLogs = [];
const inMemoryVerificationAuditLogs = [];
const inMemoryAdminNotifications = [];
const inMemoryBulkVerificationKeys = new Map();

const { SEEDED_QUESTIONS } = require('./data/questions_seed');
let inMemoryQuestions = JSON.parse(JSON.stringify(SEEDED_QUESTIONS));
const STANDARD_QUESTIONS = inMemoryQuestions;

// AES-256-GCM Encryption
function encryptAadhaar(aadhaarPlain) {
  const keyBytes = crypto.createHash('sha256').update(SECRET_KEY).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, iv);

  let encrypted = cipher.update(aadhaarPlain, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return {
    aadhaar_enc: `${iv.toString('hex')}:${encrypted}${authTag}`,
    aadhaar_last4: aadhaarPlain.slice(-4),
  };
}

function extractJpegBuffer(photoPathOrUrl) {
  if (!photoPathOrUrl || typeof photoPathOrUrl !== 'string') return null;
  const match = photoPathOrUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
  if (match) {
    try {
      const buf = Buffer.from(match[2], 'base64');
      if (buf && buf.length > 50 && buf[0] === 0xFF && buf[1] === 0xD8) {
        return buf;
      }
      return null;
    } catch (_e) {
      return null;
    }
  }
  return null;
}

function getJpegDimensions(buf) {
  if (!buf || !Buffer.isBuffer(buf) || buf.length < 10) {
    return { width: 250, height: 300 };
  }
  let i = 2;
  while (i < buf.length - 8) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2) {
      if (i + 8 <= buf.length) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
    }
    if (i + 4 > buf.length) break;
    const len = buf.readUInt16BE(i + 2);
    if (len <= 0) break;
    i += 2 + len;
  }
  return { width: 250, height: 300 };
}

function generateBarcodeCommands(x, y, width, height, code) {
  const cmds = [];
  cmds.push('0.15 0.20 0.30 rg');
  let curX = x;
  for (let i = 0; i < code.length; i++) {
    const val = code.charCodeAt(i);
    const barW = (val % 3 === 0) ? 2.5 : ((val % 2 === 0) ? 1.8 : 1.0);
    const gap = 1.0;
    cmds.push(`${curX.toFixed(1)} ${y} ${barW} ${height} re f`);
    curX += barW + gap;
    if (curX > x + width - 6) break;
  }
  cmds.push(`BT /F1 7 Tf 0.35 0.40 0.50 rg ${x + 6} ${y - 9} Td (${escapePdf(code)}) Tj ET`);
  return cmds;
}

// Common helper to compile commands into valid %PDF-1.4 binary (with optional JPEG XObject image)
function buildSimplePdf(pageWidth, pageHeight, commands, imageBuf = null) {
  const hasImage = Boolean(imageBuf && Buffer.isBuffer(imageBuf) && imageBuf.length > 50);
  let imgObj = null;
  if (hasImage) {
    const dims = getJpegDimensions(imageBuf);
    imgObj = { width: dims.width, height: dims.height, buffer: imageBuf };
  }

  const stream = commands.join('\n');
  const streamBuf = Buffer.from(stream, 'utf8');

  const resourceStr = hasImage
    ? '<< /Font << /F1 5 0 R /F2 6 0 R >> /XObject << /Im1 7 0 R >> >>'
    : '<< /Font << /F1 5 0 R /F2 6 0 R >> >>';

  const obj1 = Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const obj2 = Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  const obj3 = Buffer.from(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources ${resourceStr} >>\nendobj\n`);
  const obj4 = Buffer.concat([
    Buffer.from(`4 0 obj\n<< /Length ${streamBuf.length} >>\nstream\n`),
    streamBuf,
    Buffer.from('\nendstream\nendobj\n')
  ]);
  const obj5 = Buffer.from('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  const obj6 = Buffer.from('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  const objects = [obj1, obj2, obj3, obj4, obj5, obj6];

  if (hasImage) {
    const imgHeader = Buffer.from(`7 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgObj.width} /Height ${imgObj.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgObj.buffer.length} >>\nstream\n`);
    const imgFooter = Buffer.from('\nendstream\nendobj\n');
    objects.push(Buffer.concat([imgHeader, imgObj.buffer, imgFooter]));
  }

  const head = Buffer.from('%PDF-1.4\n');
  const chunks = [head];
  let offset = head.length;
  const offsets = [];

  for (let obj of objects) {
    offsets.push(offset);
    chunks.push(obj);
    offset += obj.length;
  }

  const xrefOffset = offset;
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let off of offsets) {
    xref += String(off).padStart(10, '0') + ' 00000 n \n';
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref));

  return Buffer.concat(chunks);
}

const escapePdf = str => (str || '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

function numberToWordsINR(num) {
  const n = Math.floor(Number(num) || 0);
  if (n === 0) return 'Rupees Zero Only';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  function convertGroup(val) {
    let str = '';
    if (val >= 100) {
      str += a[Math.floor(val / 100)] + ' Hundred ';
      val %= 100;
    }
    if (val >= 20) {
      str += b[Math.floor(val / 10)] + ' ';
      val %= 10;
    }
    if (val > 0) {
      str += a[val] + ' ';
    }
    return str.trim();
  }
  let words = '';
  const crore = Math.floor(n / 10000000);
  let rem = n % 10000000;
  if (crore > 0) words += convertGroup(crore) + ' Crore ';
  const lakh = Math.floor(rem / 100000);
  rem = rem % 100000;
  if (lakh > 0) words += convertGroup(lakh) + ' Lakh ';
  const thousand = Math.floor(rem / 1000);
  rem = rem % 1000;
  if (thousand > 0) words += convertGroup(thousand) + ' Thousand ';
  if (rem > 0) words += convertGroup(rem);
  return 'Rupees ' + words.trim() + ' Only';
}

function pdfCircleCommands(cx, cy, r, strokeWidth, strokeColor) {
  const k = 0.552284749831;
  const kr = k * r;
  return [
    strokeColor + ' RG ' + strokeWidth + ' w',
    (cx + r).toFixed(2) + ' ' + cy.toFixed(2) + ' m',
    (cx + r).toFixed(2) + ' ' + (cy + kr).toFixed(2) + ' ' + (cx + kr).toFixed(2) + ' ' + (cy + r).toFixed(2) + ' ' + cx.toFixed(2) + ' ' + (cy + r).toFixed(2) + ' c',
    (cx - kr).toFixed(2) + ' ' + (cy + r).toFixed(2) + ' ' + (cx - r).toFixed(2) + ' ' + (cy + kr).toFixed(2) + ' ' + (cx - r).toFixed(2) + ' ' + cy.toFixed(2) + ' c',
    (cx - r).toFixed(2) + ' ' + (cy - kr).toFixed(2) + ' ' + (cx - kr).toFixed(2) + ' ' + (cy - r).toFixed(2) + ' ' + cx.toFixed(2) + ' ' + (cy - r).toFixed(2) + ' c',
    (cx + kr).toFixed(2) + ' ' + (cy - r).toFixed(2) + ' ' + (cx + r).toFixed(2) + ' ' + (cy - kr).toFixed(2) + ' ' + (cx + r).toFixed(2) + ' cy S'
  ];
}

const { receiptDetails, receiptPdf, attachment } = require('./lib/receipt');
const receiptConfig = require('./src/config/receiptConfig.js');

async function receiptNote(details) {
  if (!details?.taxDeductionRequested) return '';
  const settings = await supabaseBridge.getSupabaseSnapshot('receipt_settings', { strict: true, bypassCache: true });
  return settings?.[0]?.taxFooterNote || receiptConfig.taxFooterNote;
}

async function membershipPdf(baseUrl, payment, member) {
  const details = payment.details || { address: member.address };
  return receiptPdf({
    receiptNo: payment.receipt_no, paidAt: payment.paid_at,
    fullName: details.full_name || member.full_name || member.username,
    gatewayRef: payment.gateway_ref, amount: payment.amount_inr,
    details, note: await receiptNote(details), verifyUrl: baseUrl + '/verify/donation/' + encodeURIComponent(payment.receipt_no)
  });
}

async function memberReceipt(receiptNo) {
  if (supabaseBridge.isConfigured()) {
    const rows = await supabaseBridge.membershipReceipts('receipt_no=eq.' + encodeURIComponent(receiptNo));
    return rows[0];
  }
  return inMemoryPayments.find(p => p.receipt_no === receiptNo && p.status === 'paid');
}

// 1c. PDF 1.4 Binary Generator: Collaboration Letter ("Partner of Tamil Nadu Volunteers")
function generateCollaborationLetterPdfBinary(letter = {}) {
  const verified = Boolean(letter.is_verified);
  const orgName = escapePdf(letter.organisation_name || 'Partner Organisation');
  const orgCode = escapePdf(letter.org_code || 'PENDING-ID');
  const refId = escapePdf(letter.reference_id || 'TNV-CL-PENDING');
  const locationText = escapePdf(letter.location || letter.district_name || 'Tamil Nadu, India');
  const category = escapePdf(letter.category || 'Institution / NGO');
  const issueDate = verified && letter.issued_at
    ? escapePdf(new Date(letter.issued_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }))
    : 'Pending Verification';
  const statusBanner = verified
    ? 'VERIFIED PARTNER OF TAMIL NADU VOLUNTEERS'
    : 'PROVISIONAL ACKNOWLEDGMENT - PENDING VERIFICATION';
  const statusLabel = verified ? 'Verified Partner' : 'Pending Verification';
  const logoBuf = loadAssetBuffer('assets/tnv-receipt-logo.jpg');
  const hasLogo = Boolean(logoBuf);

  const cmds = [
    '0.985 0.985 0.980 rg 0 0 595.28 841.89 re f',
    '1.0 1.0 1.0 rg 34 34 527.28 773.89 re f',
    '0.04 0.23 0.13 RG 1.8 w 34 34 527.28 773.89 re S',
    '0.78 0.62 0.22 RG 0.7 w 39 39 517.28 763.89 re S',
    '0.04 0.23 0.13 rg 39 705 517.28 97.89 re f',
    '0.78 0.62 0.22 RG 2 w 39 705 m 556.28 705 l S',
    ...(hasLogo ? [
      'q 68 0 0 68 50 720 cm /Im1 Do Q',
      'BT /F2 18 Tf 1.0 1.0 1.0 rg 128 774 Td (TAMIL NADU VOLUNTEERS) Tj ET',
      'BT /F2 8 Tf 0.92 0.82 0.40 rg 128 757 Td (PARTNER COLLABORATION LETTER) Tj ET',
      'BT /F1 7.2 Tf 0.82 0.94 0.86 rg 128 742 Td (Trust PAN: ' + ORG.TRUST_PAN + '  |  ' + ORG.WEBSITE + ') Tj ET'
    ] : [
      'BT /F2 20 Tf 1.0 1.0 1.0 rg 56 774 Td (TAMIL NADU VOLUNTEERS) Tj ET',
      'BT /F2 8.5 Tf 0.92 0.82 0.40 rg 56 757 Td (PARTNER COLLABORATION LETTER) Tj ET',
      'BT /F1 7.5 Tf 0.82 0.94 0.86 rg 56 742 Td (Trust PAN: ' + ORG.TRUST_PAN + '  |  ' + ORG.WEBSITE + ') Tj ET'
    ]),
    (verified ? '0.92 0.97 0.93 rg ' : '0.99 0.95 0.84 rg ') + '52 656 491.28 32 re f',
    (verified ? '0.04 0.23 0.13 RG ' : '0.72 0.48 0.06 RG ') + '0.8 w 52 656 491.28 32 re S',
    'BT /F2 10.5 Tf ' + (verified ? '0.04 0.23 0.13' : '0.55 0.32 0.02') + ' rg 66 668 Td (' + statusBanner + ') Tj ET',
    'BT /F2 14 Tf 0.04 0.23 0.13 rg 56 620 Td (Partner of Tamil Nadu Volunteers) Tj ET',
    'BT /F1 9 Tf 0.35 0.40 0.45 rg 56 602 Td (Official Institutional & NGO Collaboration Acknowledgment) Tj ET',
    '0.97 0.98 0.97 rg 56 475 483.28 110 re f',
    '0.85 0.88 0.86 RG 0.6 w 56 475 483.28 110 re S',
    'BT /F2 8.5 Tf 0.25 0.30 0.35 rg 72 564 Td (Organisation Name:) Tj ET',
    'BT /F2 9.5 Tf 0.05 0.10 0.15 rg 200 564 Td (' + orgName + ') Tj ET',
    'BT /F2 8.5 Tf 0.25 0.30 0.35 rg 72 544 Td (Organisation ID:) Tj ET',
    'BT /F2 9.5 Tf 0.04 0.23 0.13 rg 200 544 Td (' + orgCode + ') Tj ET',
    'BT /F2 8.5 Tf 0.25 0.30 0.35 rg 72 524 Td (Category & Location:) Tj ET',
    'BT /F1 9 Tf 0.10 0.15 0.20 rg 200 524 Td (' + category + '  |  ' + locationText + ') Tj ET',
    'BT /F2 8.5 Tf 0.25 0.30 0.35 rg 72 504 Td (Verification Status:) Tj ET',
    'BT /F2 9 Tf ' + (verified ? '0.04 0.23 0.13' : '0.65 0.38 0.04') + ' rg 200 504 Td (' + statusLabel + ') Tj ET',
    'BT /F2 8.5 Tf 0.25 0.30 0.35 rg 72 486 Td (Issue Date / Ref ID:) Tj ET',
    'BT /F1 9 Tf 0.10 0.15 0.20 rg 200 486 Td (' + issueDate + '  |  Ref: ' + refId + ') Tj ET',
    ...(verified ? [
      'BT /F1 9.5 Tf 0.15 0.20 0.25 rg 56 435 Td (This letter formally recognises ' + orgName + ' (' + orgCode + ') as a Verified Partner) Tj ET',
      'BT /F1 9.5 Tf 0.15 0.20 0.25 rg 56 419 Td (of Tamil Nadu Volunteers for civic outreach, social impact, and community service.) Tj ET'
    ] : [
      'BT /F1 9.5 Tf 0.55 0.32 0.02 rg 56 435 Td (PROVISIONAL ACKNOWLEDGMENT: Application received for ' + orgName + ' (' + orgCode + ').) Tj ET',
      'BT /F1 9.5 Tf 0.35 0.40 0.45 rg 56 419 Td (This record is pending verification by TNV and does not constitute Verified Partner status yet.) Tj ET'
    ]),
    'BT /F1 8.5 Tf 0.30 0.35 0.40 rg 56 385 Td (Scope: Joint volunteer mobilization, civic initiatives, and partner-coordinated programmes across Tamil Nadu.) Tj ET',
    ...pdfCircleCommands(445, 255, 34, 1.3, '0.04 0.23 0.13'),
    ...pdfCircleCommands(445, 255, 30, 0.6, '0.78 0.62 0.22'),
    'BT /F2 6.5 Tf 0.04 0.23 0.13 rg 421 263 Td (TAMIL NADU) Tj ET',
    'BT /F2 6.5 Tf 0.04 0.23 0.13 rg 422 253 Td (VOLUNTEERS) Tj ET',
    'BT /F2 5.5 Tf 0.78 0.62 0.22 rg 423 243 Td (' + (verified ? 'PARTNER SEAL' : 'PROVISIONAL') + ') Tj ET',
    '0.60 0.65 0.70 RG 0.8 w 56 205 m 245 205 l S',
    'BT /F2 8 Tf 0.10 0.15 0.20 rg 56 193 Td (Authorised Signatory) Tj ET',
    'BT /F1 7.5 Tf 0.35 0.40 0.45 rg 56 181 Td (Tamil Nadu Volunteers Trust (Governing Council)) Tj ET',
    '0.82 0.86 0.82 RG 0.8 w 39 115 m 556.28 115 l S',
    'BT /F1 7.5 Tf 0.40 0.45 0.50 rg 56 96 Td (Verification Reference: ' + refId + '  |  Organisation ID: ' + orgCode + '  |  contact@tamilnaduvolunteers.org) Tj ET'
  ];

  return buildSimplePdf(595.28, 841.89, cmds, logoBuf);
}

function loadAssetBuffer(relPath) {
  const candidates = [
    path.join(__dirname, relPath),
    path.join(__dirname, '../server', relPath),
    path.join(process.cwd(), 'server', relPath),
    path.join(process.cwd(), relPath)
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      try {
        return fs.readFileSync(c);
      } catch (_e) { }
    }
  }
  return null;
}

// 2. PDF 1.4 Binary Generator: Official Member ID Card (Step 13 - 2-Page Vertical ID Card)
// opts.verifyUrl: the address the card's QR code opens (the member's verification page)
function generateIdCardPdfBinary(user, opts = {}) {
  const frontJpg = loadAssetBuffer('assets/id_front_template.jpg');
  const backJpg = loadAssetBuffer('assets/id_back_template.jpg');

  // Fallback to single page vector if assets are missing
  if (!frontJpg || !backJpg) {
    const fullName = escapePdf(user.full_name);
    const username = escapePdf(user.username);
    const tnvId = escapePdf(user.tnv_id || 'TNV-CHE-0001');
    const role = escapePdf(displayRole(user.role) || 'Volunteer');
    const district = escapePdf(user.district_name || 'Tamil Nadu');
    const wing = escapePdf(user.wing_name || 'Administration');
    const imageBuf = extractJpegBuffer(user.photo_path || user.photo_url);
    const hasImage = Boolean(imageBuf);
    const photoCommands = hasImage
      ? [
        '0.90 0.94 0.98 rg 25 78 80 95 re f',
        'q 80 0 0 95 25 78 cm /Im1 Do Q',
        '0.05 0.55 0.35 RG 1.5 w 25 78 80 95 re S'
      ]
      : [
        '0.92 0.94 0.96 rg 25 78 80 95 re f',
        '0.2 0.4 0.6 RG 1.2 w 25 78 80 95 re S',
        'BT /F2 8 Tf 0.4 0.45 0.55 rg 40 130 Td (MEMBER) Tj 0 -12 Td (PHOTO) Tj ET'
      ];
    const barcodeCommands = generateBarcodeCommands(250, 48, 120, 20, tnvId);
    const commands = [
      '0.06 0.16 0.32 rg 0 0 400 250 re f',
      '0.98 0.99 1.0 rg 10 10 380 230 re f',
      '0.85 0.88 0.92 RG 1 w 10 10 380 230 re S',
      '0.06 0.28 0.52 rg 10 185 380 55 re f',
      'BT /F2 15 Tf 1.0 1.0 1.0 rg 25 218 Td (TAMIL NADU VOLUNTEERS (TNV)) Tj ET',
      'BT /F1 9 Tf 0.85 0.92 1.0 rg 25 200 Td (Official Verified Member Identity Card) Tj ET',
      ...photoCommands,
      `BT /F2 12 Tf 0.06 0.28 0.52 rg 120 155 Td (ID: ${tnvId}) Tj ET`,
      `BT /F2 12 Tf 0.1 0.15 0.25 rg 120 137 Td (${fullName}) Tj ET`,
      `BT /F1 9 Tf 0.4 0.45 0.5 rg 120 120 Td (@${username}) Tj ET`,
      `BT /F1 9 Tf 0.3 0.35 0.4 rg 120 102 Td (Role:) Tj 35 0 Td /F2 9.5 Tf 0.05 0.55 0.25 rg (${role}) Tj ET`,
      `BT /F1 9 Tf 0.3 0.35 0.4 rg 120 86 Td (District:) Tj 45 0 Td /F2 9 Tf 0.1 0.15 0.25 rg (${district}) Tj ET`,
      `BT /F1 9 Tf 0.3 0.35 0.4 rg 120 70 Td (Wing:) Tj 35 0 Td /F1 9 Tf 0.1 0.15 0.25 rg (${wing}) Tj ET`,
      ...barcodeCommands,
      '0.06 0.28 0.52 rg 10 10 380 22 re f',
      `BT /F1 7.5 Tf 1.0 1.0 1.0 rg 25 18 Td (VALID: ${escapePdf(membershipPeriod(user).yearLabel.replace(/ /g, ''))}   *   OFFICIAL TNV STATE CENTRAL COMMITTEE   *   PORTAL.TNV.ORG) Tj ET`
    ];
    return buildSimplePdf(400, 250, commands, imageBuf);
  }

  // Two-page portrait ID Card (320 x 480 pt, 2:3 ratio matching 3200x4800 template)
  const pageWidth = 320;
  const pageHeight = 480;

  const photoJpg = extractJpegBuffer(user.photo_path || user.photo_url);
  const hasPhoto = Boolean(photoJpg);
  const photoDims = hasPhoto ? getJpegDimensions(photoJpg) : null;

  // Dates follow the latest paid membership year (see lib/membership.js): a renewal
  // moves the card to the new year
  const period = membershipPeriod(user, new Date(), { paidAt: opts.paidAt });
  const joiningDateStr = period.joinedText;
  const validityDateStr = period.endText;
  const yearText = period.yearLabel;

  const fullName = escapePdf(user.full_name || 'Volunteer');
  const role = escapePdf(displayRole(user.role) || user.preferred_designation || 'Volunteer');
  const tnvId = escapePdf(user.tnv_id || 'TNV-CHE-0001');
  const phone = escapePdf(user.phone || '');
  const email = escapePdf(user.email || '');
  const district = escapePdf(user.district_name || 'Tamil Nadu');

  // Page 1 Commands (Front)
  const page1Commands = [
    `q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /ImFront Do Q`
  ];

  if (hasPhoto) {
    const x = 51.6;
    const y = 214.8;
    const w = 106.4;
    const h = 110.8;
    const r = 7.6;
    const k = r * 0.55228;

    // Aspect-ratio preservation (object-cover style: top-aligned so face is visible)
    const pw = (photoDims && photoDims.width) || w;
    const ph = (photoDims && photoDims.height) || h;
    const frameRatio = w / h;
    const imgRatio = pw / ph;

    let drawW = w;
    let drawH = h;
    let drawX = x;
    let drawY = y;

    if (imgRatio > frameRatio) {
      drawH = h;
      drawW = h * imgRatio;
      drawX = x - (drawW - w) / 2;
    } else {
      drawW = w;
      drawH = w / imgRatio;
      drawY = y + h - drawH; // top-align portrait
    }

    page1Commands.push(`q`);
    // Smooth rounded rectangle clipping path inside yellow border
    page1Commands.push(`${(x + r).toFixed(2)} ${y.toFixed(2)} m`);
    page1Commands.push(`${(x + w - r).toFixed(2)} ${y.toFixed(2)} l`);
    page1Commands.push(`${(x + w - r + k).toFixed(2)} ${y.toFixed(2)} ${(x + w).toFixed(2)} ${(y + r - k).toFixed(2)} ${(x + w).toFixed(2)} ${(y + r).toFixed(2)} c`);
    page1Commands.push(`${(x + w).toFixed(2)} ${(y + h - r).toFixed(2)} l`);
    page1Commands.push(`${(x + w).toFixed(2)} ${(y + h - r + k).toFixed(2)} ${(x + w - r + k).toFixed(2)} ${(y + h).toFixed(2)} ${(x + w - r).toFixed(2)} ${(y + h).toFixed(2)} c`);
    page1Commands.push(`${(x + r).toFixed(2)} ${(y + h).toFixed(2)} l`);
    page1Commands.push(`${(x + r - k).toFixed(2)} ${(y + h).toFixed(2)} ${x.toFixed(2)} ${(y + h - r + k).toFixed(2)} ${x.toFixed(2)} ${(y + h - r).toFixed(2)} c`);
    page1Commands.push(`${x.toFixed(2)} ${(y + r).toFixed(2)} l`);
    page1Commands.push(`${x.toFixed(2)} ${(y + r - k).toFixed(2)} ${(x + r - k).toFixed(2)} ${y.toFixed(2)} ${(x + r).toFixed(2)} ${y.toFixed(2)} c`);
    page1Commands.push(`h`);
    page1Commands.push(`W n`);

    // Paint photo strictly within the clipped rounded frame
    page1Commands.push(`${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /ImPhoto Do`);
    page1Commands.push(`Q`);
  }

  // QR code in the "scan to verify" frame: opens this member's verification page
  if (opts.verifyUrl) {
    // Cover the placeholder picture inside the frame with a white rounded panel
    const bx = 174.6;
    const by = 227.4;
    const bw = 78.0;
    const bh = 80.8;
    const br = 5.5;
    const bk = br * 0.55228;
    page1Commands.push('1 1 1 rg');
    page1Commands.push(`${(bx + br).toFixed(2)} ${by.toFixed(2)} m`);
    page1Commands.push(`${(bx + bw - br).toFixed(2)} ${by.toFixed(2)} l`);
    page1Commands.push(`${(bx + bw - br + bk).toFixed(2)} ${by.toFixed(2)} ${(bx + bw).toFixed(2)} ${(by + br - bk).toFixed(2)} ${(bx + bw).toFixed(2)} ${(by + br).toFixed(2)} c`);
    page1Commands.push(`${(bx + bw).toFixed(2)} ${(by + bh - br).toFixed(2)} l`);
    page1Commands.push(`${(bx + bw).toFixed(2)} ${(by + bh - br + bk).toFixed(2)} ${(bx + bw - br + bk).toFixed(2)} ${(by + bh).toFixed(2)} ${(bx + bw - br).toFixed(2)} ${(by + bh).toFixed(2)} c`);
    page1Commands.push(`${(bx + br).toFixed(2)} ${(by + bh).toFixed(2)} l`);
    page1Commands.push(`${(bx + br - bk).toFixed(2)} ${(by + bh).toFixed(2)} ${bx.toFixed(2)} ${(by + bh - br + bk).toFixed(2)} ${bx.toFixed(2)} ${(by + bh - br).toFixed(2)} c`);
    page1Commands.push(`${bx.toFixed(2)} ${(by + br).toFixed(2)} l`);
    page1Commands.push(`${bx.toFixed(2)} ${(by + br - bk).toFixed(2)} ${(bx + br - bk).toFixed(2)} ${by.toFixed(2)} ${(bx + br).toFixed(2)} ${by.toFixed(2)} c`);
    page1Commands.push('h f');
    // The code itself, centred, with a light margin all round for scanners
    const qrSize = 68;
    page1Commands.push(...qrPdfCommands(opts.verifyUrl, bx + (bw - qrSize) / 2, by + (bh - qrSize) / 2, qrSize, '0.04 0.18 0.09'));
  }

  // Dynamic Year at top right
  page1Commands.push(`0.984 0.984 0.988 rg 282 365 12 78 re f`);
  const spacedYear = yearText.split('').join(' ');
  page1Commands.push(`BT /F2 7 Tf 0.15 0.20 0.25 rg 0 -1 1 0 290.5 442 Tm (${escapePdf(spacedYear)}) Tj ET`);

  // Name and Role
  page1Commands.push(`BT /F2 12.5 Tf 0.00 0.20 0.12 rg 46 198 Td (${fullName.toUpperCase()}) Tj ET`);
  page1Commands.push(`BT /F2 8.5 Tf 0.53 0.23 0.06 rg 46 181 Td (${role.toUpperCase()}) Tj ET`);

  // 4 Fields
  page1Commands.push(`BT /F2 8.5 Tf 0 0 0 rg 136.5 160 Td (${tnvId}) Tj ET`);
  page1Commands.push(`BT /F2 8.5 Tf 0 0 0 rg 136.5 142 Td (${phone}) Tj ET`);
  page1Commands.push(`BT /F2 8.5 Tf 0 0 0 rg 136.5 124 Td (${email}) Tj ET`);
  page1Commands.push(`BT /F2 8.5 Tf 0 0 0 rg 136.5 106 Td (${district}) Tj ET`);

  // Page 2 Commands (Back) - Precisely aligned with colon and baseline
  const page2Commands = [
    `q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /ImBack Do Q`,
    `BT /F2 8.5 Tf 0 0 0 rg 186.0 199.2 Td (${joiningDateStr}) Tj ET`,
    `BT /F2 8.5 Tf 0 0 0 rg 186.0 185.2 Td (${validityDateStr}) Tj ET`
  ];

  const p1Stream = Buffer.from(page1Commands.join('\n'), 'utf8');
  const p2Stream = Buffer.from(page2Commands.join('\n'), 'utf8');

  const frontDims = getJpegDimensions(frontJpg);
  const backDims = getJpegDimensions(backJpg);

  const resPage1 = hasPhoto
    ? '<< /Font << /F1 7 0 R /F2 8 0 R >> /XObject << /ImFront 9 0 R /ImPhoto 11 0 R >> >>'
    : '<< /Font << /F1 7 0 R /F2 8 0 R >> /XObject << /ImFront 9 0 R >> >>';
  const resPage2 = '<< /Font << /F1 7 0 R /F2 8 0 R >> /XObject << /ImBack 10 0 R >> >>';

  const obj1 = Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const obj2 = Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n');
  const obj3 = Buffer.from(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 5 0 R /Resources ${resPage1} >>\nendobj\n`);
  const obj4 = Buffer.from(`4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 6 0 R /Resources ${resPage2} >>\nendobj\n`);

  const obj5 = Buffer.concat([
    Buffer.from(`5 0 obj\n<< /Length ${p1Stream.length} >>\nstream\n`),
    p1Stream,
    Buffer.from('\nendstream\nendobj\n')
  ]);

  const obj6 = Buffer.concat([
    Buffer.from(`6 0 obj\n<< /Length ${p2Stream.length} >>\nstream\n`),
    p2Stream,
    Buffer.from('\nendstream\nendobj\n')
  ]);

  const obj7 = Buffer.from('7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  const obj8 = Buffer.from('8 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  const obj9 = Buffer.concat([
    Buffer.from(`9 0 obj\n<< /Type /XObject /Subtype /Image /Width ${frontDims.width} /Height ${frontDims.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${frontJpg.length} >>\nstream\n`),
    frontJpg,
    Buffer.from('\nendstream\nendobj\n')
  ]);

  const obj10 = Buffer.concat([
    Buffer.from(`10 0 obj\n<< /Type /XObject /Subtype /Image /Width ${backDims.width} /Height ${backDims.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${backJpg.length} >>\nstream\n`),
    backJpg,
    Buffer.from('\nendstream\nendobj\n')
  ]);

  const objects = [obj1, obj2, obj3, obj4, obj5, obj6, obj7, obj8, obj9, obj10];

  if (hasPhoto) {
    const obj11 = Buffer.concat([
      Buffer.from(`11 0 obj\n<< /Type /XObject /Subtype /Image /Width ${photoDims.width} /Height ${photoDims.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${photoJpg.length} >>\nstream\n`),
      photoJpg,
      Buffer.from('\nendstream\nendobj\n')
    ]);
    objects.push(obj11);
  }

  const head = Buffer.from('%PDF-1.4\n');
  const chunks = [head];
  let offset = head.length;
  const offsets = [];

  for (let obj of objects) {
    offsets.push(offset);
    chunks.push(obj);
    offset += obj.length;
  }

  const xrefOffset = offset;
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let off of offsets) {
    xref += String(off).padStart(10, '0') + ' 00000 n \n';
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref));

  return Buffer.concat(chunks);
}

function cleanAddressSmart(rawAddr, district) {
  if (!rawAddr) return '';
  const rawLines = String(rawAddr)
    .replace(/\r/g, '\n')
    .split('\n')
    .map(l => l.replace(/^[\s,]+|[\s,]+$/g, ''))
    .filter(Boolean);

  const cleanLines = [];
  for (const line of rawLines) {
    const lineClean = line.replace(/\s*,\s*/g, ', ').replace(/^[\s,]+|[\s,]+$/g, '');
    let alreadyPresent = false;
    for (let i = 0; i < cleanLines.length; i++) {
      const existing = cleanLines[i];
      if (existing.toLowerCase().includes(lineClean.toLowerCase()) || lineClean.toLowerCase().includes(existing.toLowerCase())) {
        if (lineClean.length > existing.length) {
          cleanLines[i] = lineClean;
        }
        alreadyPresent = true;
        break;
      }
    }
    if (!alreadyPresent && lineClean) {
      cleanLines.push(lineClean);
    }
  }

  let addrStr = cleanLines.length ? cleanLines.join(', ') : String(rawAddr);
  addrStr = addrStr.replace(/^address\s*:\s*/i, '').replace(/^[\s,]+|[\s,]+$/g, '');
  addrStr = addrStr.replace(/\s*,\s*/g, ', ');

  if (district) {
    const distRegex = new RegExp(`,?\\s*${district.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s+district)?\\s*$`, 'i');
    addrStr = addrStr.replace(distRegex, '').replace(/^[\s,]+|[\s,]+$/g, '');
  }

  addrStr = addrStr.replace(/\s+/g, ' ').trim();
  if (addrStr.length > 70) {
    const cut = addrStr.slice(0, 68);
    const lastSpace = cut.lastIndexOf(' ');
    addrStr = (lastSpace > 30 ? cut.slice(0, lastSpace) : cut) + '...';
  }
  return addrStr;
}

// 3. Official Appointment Letter (100% Selectable Vector Text based on Appointment_Letter_TN_Volunteers.pdf)
function generateAppointmentPdfBinary(user) {
  const baseJpg = loadAssetBuffer('assets/letterhead/appointment_base_template.jpg') ||
    loadAssetBuffer('assets/appointment_base_template.jpg');

  if (baseJpg) {
    const fullName = escapePdf(user.full_name || user.name || 'Volunteer');
    const gender = (user.gender || '').toLowerCase();
    const salutation = (gender.includes('fem') || gender === 'f') ? 'Ms' : 'Mr';

    const rawDistrict = user.district_name || user.district || 'Tamil Nadu';
    const district = rawDistrict.replace(/\s+district$/i, '').trim() || 'Tamil Nadu';
    const addressLine2 = `${district} district`;

    const rawAddr = (user.address || '').trim();
    let cleanedAddr = cleanAddressSmart(rawAddr, district);
    if (!cleanedAddr) {
      const role = (displayRole(user.role) || user.preferred_designation || 'Volunteer').trim();
      cleanedAddr = `${role}, ${district}`;
    }
    const addressLine1 = `Address: ${cleanedAddr}`;

    // The letter is dated the day the member was appointed (approved); today if unknown
    const rawDate = user.approved_at || user.approval_date || user.joining_date || user.created_at || user.date_str;
    const dmyInput = typeof rawDate === 'string' && /^\d{2}-\d{2}-\d{4}$/.test(rawDate)
      ? rawDate.split('-').reverse().join('-')
      : rawDate;
    const dateStr = dmy(dmyInput);

    const tnvId = (user.tnv_id || '').trim();

    const commands = [
      'q 595.28 0 0 841.89 0 0 cm /Im1 Do Q',
      // Line 1: Volunteer Name below "To,"
      `BT /F1 11.9 Tf 0 0 0 rg 39.20 644.89 Td (${fullName}) Tj ET`,
      // Line 2: Address line 1
      `BT /F1 11.9 Tf 0 0 0 rg 39.08 629.89 Td (${escapePdf(addressLine1)}) Tj ET`,
      // Line 3: District line
      `BT /F1 11.9 Tf 0 0 0 rg 39.07 614.89 Td (${escapePdf(addressLine2)}) Tj ET`,
      // Line 4: Date value
      `BT /F1 11.9 Tf 0 0 0 rg 73.79 599.89 Td (${escapePdf(dateStr)}) Tj ET`,
      // Line 5: Dear line
      `BT /F2 11.9 Tf 0 0 0 rg 39.14 554.89 Td (Dear ${salutation} ) Tj /F1 11.9 Tf (${fullName},) Tj ET`
    ];

    if (tnvId) {
      commands.push(`BT /F2 9.8 Tf 0.1 0.1 0.1 rg 76.5 540.09 Td (${escapePdf(tnvId)}) Tj ET`);
    }

    return buildSimplePdf(595.28, 841.89, commands, baseJpg);
  }

  // Fallback to python generator if available locally
  try {
    const { execFileSync } = require('child_process');
    const fs = require('fs');
    const path = require('path');
    const os = require('os');

    const scriptCandidates = [
      path.resolve(__dirname, '../scripts/generate_appointment_pdf.py'),
      path.resolve(__dirname, 'scripts/generate_appointment_pdf.py'),
      path.resolve(process.cwd(), 'scripts/generate_appointment_pdf.py')
    ];
    const scriptPath = scriptCandidates.find(p => fs.existsSync(p));

    if (scriptPath) {
      const tempPdf = path.join(os.tmpdir(), `tnv_appt_${user.id || 'usr'}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.pdf`);
      const payload = JSON.stringify({
        full_name: user.full_name || 'Volunteer',
        gender: user.gender || 'male',
        role: user.appointment_title || displayRole(user.role) || user.preferred_designation || 'Volunteer',
        district_name: user.district_name || user.district || 'Tamil Nadu',
        phone: user.phone || '',
        email: user.email || '',
        tnv_id: user.tnv_id || '',
        address: user.address || '',
        date_str: user.approval_date || user.joining_date || new Date().toISOString().slice(0, 10)
      });

      execFileSync('python', [scriptPath, tempPdf, payload], { timeout: 15000 });
      if (fs.existsSync(tempPdf)) {
        const buf = fs.readFileSync(tempPdf);
        try { fs.unlinkSync(tempPdf); } catch (e) { }
        if (buf && buf.length > 5000) {
          return buf;
        }
      }
    }
  } catch (err) {
    console.error('Python appointment generator error:', err && err.message ? err.message : err);
  }

  // Last-resort fallback to static PDF if available
  const fs = require('fs');
  const path = require('path');
  const templateCandidates = [
    path.resolve(__dirname, 'assets/letterhead/Appointment_Letter_TN_Volunteers.pdf'),
    path.resolve(__dirname, '../tnv-vol IDs/Appointment_Letter_TN_Volunteers.pdf'),
    path.resolve(process.cwd(), 'tnv-vol IDs/Appointment_Letter_TN_Volunteers.pdf')
  ];
  for (const tPath of templateCandidates) {
    if (fs.existsSync(tPath)) {
      return fs.readFileSync(tPath);
    }
  }

  return Buffer.from('%PDF-1.4\n% Empty\n');
}

// Regex rules
const USERNAME_REGEX = /^[A-Za-z0-9_]{4,20}$/;
const PHONE_REGEX = /^[6-9][0-9]{9}$/;
const AADHAAR_REGEX = /^[0-9]{12}$/;
const INTL_PHONE_REGEX = /^\+[1-9][0-9]{6,14}$/;
const PASSPORT_REGEX = /^[A-Z0-9]{6,12}$/;
const PINCODE_REGEX = /^[0-9]{6}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Printed role on the ID card and appointment letter: system roles get a readable name
function displayRole(role) {
  const names = { master_admin: 'Master Admin', dept_admin: 'District Admin', district_coordinator: 'District Coordinator', wing_lead: 'Wing Lead', volunteer: 'Volunteer' };
  return names[role] || role || '';
}

// Helper: extract authenticated user from request
const pendingProfiles = new Map();
async function getAuthUser(req) {
  const user = await readAuthUser(req);
  if (user && isMasterRole(user.role)) user.role = 'master_admin';
  return user;
}

async function readAuthUser(req) {
  const authHeader = req.headers['authorization'] || '';
  let token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token && req.url) {
    try {
      const parsedUrl = new URL(req.url, 'http://localhost');
      token = parsedUrl.searchParams.get('t') || parsedUrl.searchParams.get('token') || '';
    } catch (_e) { }
  }
  if (!token) return null;

  // Institution / NGO accounts carry their own signed token
  if (req.phase1?.isNgoToken(token)) return req.phase1.ngoUserFromToken(token);

  // Check in-memory cache to eliminate multiple remote Supabase roundtrips on concurrent requests
  const cachedProfile = supabaseBridge.getCachedAuthProfile(token);
  if (cachedProfile) return cachedProfile.blocked ? null : cachedProfile;

  // A blocked member's existing sessions stop working too
  if (supabaseBridge.isConfigured()) {
    try {
      // Dashboard requests arrive together on a cold session. Share only the in-flight lookup.
      if (!pendingProfiles.has(token)) {
        pendingProfiles.set(token, supabaseBridge.getProfileFromToken(token).finally(() => pendingProfiles.delete(token)));
      }
      const liveProfile = await pendingProfiles.get(token);
      if (liveProfile) {
        supabaseBridge.setCachedAuthProfile(token, liveProfile, 60000);
        return liveProfile.blocked ? null : liveProfile;
      }
    } catch (_e) { }
  }

  const userId = inMemorySessions[token];
  if (!userId) return null;
  const profile = inMemoryProfiles.find(p => p.id === userId) || null;
  return profile && !profile.blocked ? profile : null;
}

const BLOCKED_LOGIN_ERROR = 'This account has been blocked. Please contact Tamil Nadu Volunteers.';

// Create the Master Admin once per server/function instance (a no-op when it exists)
let adminSeeded = null;
function ensureAdminOnce() {
  if (!adminSeeded) {
    adminSeeded = supabaseBridge.isConfigured()
      ? supabaseBridge
        .ensureDemoAdmin()
        .then(admin => {
          // Not created (e.g. tables not set up yet): try again on the next request
          if (!admin) adminSeeded = null;
        })
        .catch(err => {
          adminSeeded = null;
          console.error('Master Admin seeding failed:', err.message);
        })
      : Promise.resolve(ensureInMemoryDemoAdmin());
  }
  return adminSeeded;
}

// When a Supabase call fails, local development falls back to the in-memory store.
// Hosted, that would fake success (e.g. a registration nobody can find again), so
// answer with an error instead. Returns true when the response has been sent.
function refuseHostedFallback(res, err, what) {
  if (!IS_HOSTED) return false;
  console.error(`Supabase ${what} failed (no fallback when hosted):`, err && err.message);
  if (!res.headersSent) {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: "We couldn't reach the TNV database. Please try again in a few minutes." }));
  }
  return true;
}

// Email (Resend, Zoho ZeptoMail or log-only; see server/mail/mailer.js)
const mailer = createMailer({
  supabaseBridge,
  onQueuedResult: entry => donations.recordDelivery(entry),
  canSendQueued: entry => donations.isCurrentEmail(entry),
  // Rebuild deferred attachments without storing private PDFs in the mail log.
  async receiptAttachments({ kind, meta, to }) {
    const base = siteUrl();
    const no = meta.receipt_no;
    if (kind === 'donation') {
      const d = await donations.findDonationByReceipt(no);
      if (d?.status !== 'verified' || d.id !== meta.donation_id || d.donor_email !== to) throw new Error('Donation receipt unavailable.');
      return attachment(no, await donations.donationPdf(d, base));
    }
    const payment = await memberReceipt(no);
    if (!payment || payment.profile_id !== meta.profile_id) throw new Error('Membership receipt unavailable.');
    const member = payment.full_name ? payment : inMemoryProfiles.find(p => p.id === payment.profile_id);
    return attachment(no, await membershipPdf(base, payment, member));
  }
});

// Sends a notification email without ever failing the request that triggered it
async function notify(message) {
  try {
    if (Array.isArray(message)) await mailer.sendMany(message.filter(m => m.to));
    else if (message?.to) return await mailer.send(message);
  } catch (err) {
    console.error('[mail] notification failed:', err.message);
  }
}

// Date of a member's latest verified membership payment (joining or renewal), or null
async function latestPaidAt(profile) {
  if (!profile) return null;
  const local = inMemoryPayments
    .filter(p => p.profile_id === profile.id && p.status === 'paid' && p.paid_at)
    .map(p => p.paid_at)
    .sort()
    .pop();
  let remote = null;
  if (supabaseBridge.isConfigured() && supabaseBridge.getLatestPaidAt) {
    try { remote = await supabaseBridge.getLatestPaidAt(profile.id); } catch (_e) { }
  }
  const dates = [local, remote, profile.membership_paid_at].filter(d => d && !isNaN(new Date(d).getTime()));
  return dates.sort((a, b) => new Date(a) - new Date(b)).pop() || null;
}

const publicBaseUrl = () => siteUrl();

function latestLocalPayment(id) {
  return inMemoryPayments.filter(row => row.profile_id === id && row.status === 'paid')
    .sort((a,b) => Date.parse(b.paid_at) - Date.parse(a.paid_at))[0];
}

function attachVerificationFields(publicProfile) {
  if (!publicProfile || typeof publicProfile !== 'object') return publicProfile;
  const derived = deriveMemberVerificationRecord(publicProfile, inMemoryPayments);
  return {
    ...publicProfile,
    ...derived,
    canonical_payment_status: derived.payment_status,
    payment_status: ['pending_verification','rejected'].includes(publicProfile.payment_status) ? publicProfile.payment_status :
      publicProfile.membership_paid ? 'paid' : (publicProfile.payment_status || derived.payment_status)
  };
}

async function notifyAdminPaidMembership(profile, paymentRec) {
  if (!profile) return;
  const nowIso = new Date().toISOString();
  const alert = {
    id: 'adm_notif_' + crypto.randomUUID().slice(0, 10),
    kind: 'paid_membership_confirmed',
    priority: 'same_day',
    profile_id: profile.id,
    tnv_id: profile.tnv_id || null,
    full_name: profile.full_name || profile.username || 'Member',
    district_name: profile.district_name || 'Tamil Nadu',
    receipt_no: (paymentRec && paymentRec.receipt_no) || profile.receipt_no || null,
    gateway_ref: (paymentRec && paymentRec.gateway_ref) || profile.gateway_ref || null,
    sla_due_at: profile.sla_due_at || null,
    read: false,
    created_at: nowIso
  };
  inMemoryAdminNotifications.unshift(alert);
  if (inMemoryAdminNotifications.length > 200) inMemoryAdminNotifications.length = 200;

  const adminEmail = process.env.ADMIN_ALERT_EMAIL || (mailConfig && mailConfig.fromEmail) || 'admin@tnv-hub.org';
  await notify({
    to: adminEmail,
    toName: 'TNV Verification Team',
    subject: `[Priority · Same-Day SLA] Paid Supporting Membership: ${alert.full_name}`,
    text: `Payment confirmed for ${alert.full_name} (${alert.district_name}). Ref: ${alert.gateway_ref || alert.receipt_no || 'N/A'}. Same-day verification due by ${alert.sla_due_at || 'today'}.`,
    kind: 'admin_paid_alert',
    meta: { profile_id: profile.id, receipt_no: alert.receipt_no }
  });
}

function markPaidConfirmedOnProfile(profile, paidAt, paymentRec) {
  if (!profile) return;
  profile.membership_paid = true;
  profile.payment_status = 'paid';
  profile.membership_tier = 'supporting_member';
  profile.membership_paid_at = paidAt;
  profile.payment_confirmed_at = paidAt;
  if (normalizeVerificationStatus(profile) !== 'verified') {
    profile.sla_due_at = new Date(Date.parse(paidAt) + PAID_VERIFICATION_SLA_HOURS * 3600_000).toISOString();
  }
  profile.version = (Number(profile.version) || 1) + 1;
  profile.updated_at = paidAt;
  notifyAdminPaidMembership(profile, paymentRec).catch(() => {});
}

// "You're approved" email with the TNV ID and the member's portfolio link
function notifyApproved(p) {
  return notify(Array.isArray(p) ? p.map(approvalMessage) : approvalMessage(p));
}

function approvalMessage(p) {
  const slug = String(p.full_name || 'volunteer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'volunteer';
  return {
    to: p.email,
    toName: p.full_name,
    ...mailTemplates.approved({
      full_name: p.full_name,
      tnv_id: p.tnv_id,
      role: p.appointment_title || displayRole(p.role) || p.role,
      portfolio_path: p.tnv_id ? `/volunteer/${slug}-${String(p.tnv_id).toLowerCase()}` : null
    }),
    kind: 'approval',
    meta: { profile_id: p.id, tnv_id: p.tnv_id || null }
  };
}

// Donations, official receipts, campaigns and the donation registers (routes/donations.js)
const donations = createDonations({
  supabaseBridge,
  getAuthUser,
  sendJson,
  secretKey: SECRET_KEY,
  notify,
  mailTemplates,
  publicBaseUrl,
  receiptNote
});
const mailRoutes = createMailRoutes({ mailer, supabaseBridge, getAuthUser, sendJson, inMemoryProfiles, districts: DISTRICTS, isHosted: IS_HOSTED });
const supportRoutes = createSupportRoutes({
  supabaseBridge,
  getAuthUser,
  sendJson,
  mailer,
  isHosted: IS_HOSTED,
  getOwnedRefsExtra: async (user) => {
    const refs = new Set();
    inMemoryPayments.filter(p => p.profile_id === user.id).forEach(p => {
      if (p.id) refs.add(p.id);
      if (p.receipt_no) refs.add(p.receipt_no);
    });
    const [events, tasks] = await Promise.all([
      supabaseBridge.getSupabaseSnapshot('sync_events'),
      supabaseBridge.getSupabaseSnapshot('sync_tasks')
    ]);
    (events?.registrations || [])
      .filter(r => r.user_id === user.id || (user.email && (r.volunteer_email || '').toLowerCase() === user.email.toLowerCase()))
      .forEach(r => { if (r.event_id) refs.add(r.event_id); });
    (Array.isArray(tasks) ? tasks : tasks?.items || [])
      .filter(t => t.assignee_id === user.id || (Array.isArray(t.assignees) && t.assignees.some(a => a && a.id === user.id)))
      .forEach(t => { if (t.id) refs.add(t.id); });
    return refs;
  }
});
const projectsRoutes = createProjectsRoutes({ supabaseBridge, getAuthUser, sendJson, departmentsByWing: DEPARTMENTS_BY_WING });

// Members sign in and register with their email only. The profiles table still needs
// a unique username, so one is made from the email (e.g. priya.k@x.com -> priyak_4821).
async function generateUsername(email) {
  let base = String(email || '').split('@')[0].replace(/[^A-Za-z0-9_]/g, '').slice(0, 13);
  if (base.length < 3) base = `tnv${base}`;
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = `${base}_${crypto.randomInt(1000, 10000)}`;
    let free = !inMemoryProfiles.some(p => (p.username || '').toLowerCase() === candidate.toLowerCase());
    if (free && supabaseBridge.isConfigured()) {
      try {
        free = Boolean(await supabaseBridge.checkUsernameAvailable(candidate));
      } catch (_e) { }
    }
    if (free) return candidate;
  }
  return `tnv_${crypto.randomBytes(6).toString('hex')}`;
}

// The request handler. Used by the local http server below and exported for the
// Vercel Function in api/index.js.
async function handleRequest(req, res) {
  try {
    await routeRequest(req, res);
  } catch (err) {
    console.error('Request failed:', err.message);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Request failed. Please try again.' });
    else if (!res.writableEnded) res.end();
  }
}

async function routeRequest(req, res) {
  const { pathname, search } = new URL(req.url, 'http://localhost');
  const parsedUrl = { query: parseQuery(search.slice(1)) };

  if (MISSING_HOSTED_ENV.length) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      error: 'The TNV server is not configured yet.',
      missing_environment_variables: MISSING_HOSTED_ENV
    }));
  }
  await ensureAdminOnce();

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const guide = /^\/api\/admin\/guides\/admin\.(mp4|vtt|pptx)$/.exec(pathname);
  if (guide && req.method === 'GET') {
    const user = await getAuthUser(req);
    if (!['master_admin', 'dept_admin', 'admin'].includes(user?.role)) {
      return sendJson(res, 403, { error: 'Admin access required.' });
    }
    const types = {
      mp4: 'video/mp4', vtt: 'text/vtt; charset=utf-8',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    };
    // Literal asset paths let serverless file tracing include each guide.
    const readers = {
      mp4: () => fs.promises.readFile(require.resolve('./data/guides/admin.mp4')),
      pptx: () => fs.promises.readFile(require.resolve('./data/guides/admin.pptx')),
      vtt: () => fs.promises.readFile(require.resolve('./data/guides/admin.vtt'))
    };
    const file = await readers[guide[1]]();
    res.writeHead(200, { 'Content-Type': types[guide[1]], 'Content-Length': file.length, 'Cache-Control': 'private, no-store' });
    return res.end(file);
  }

  // Each request reads one version. A concurrent write must be retried against fresh data.
  const versions = new Map();
  const writing = !['GET', 'HEAD'].includes(req.method);
  const storageFailure = () => sendJson(res, 503, { ok: false, error: 'Could not save changes. Reload and retry.' });
  const inMemoryTasks = [];
  const inMemoryEvents = [];
  const inMemoryEventRegistrations = [];
  const deletedTaskIds = new Set();
  const deletedEventIds = new Set();
  const deletedCertificateIds = new Set();
  const inMemoryCertificateTemplates = [];
  let inMemoryLinkedCertificates = [];

  // Helper: compute attendee headcount and checked-in count for an event
  function computeEventHeadcount(eventId, regs = inMemoryEventRegistrations.filter(r => r.event_id === eventId)) {
    let count = 0;
    let checkedInCount = 0;
    regs.forEach(r => {
      if (Array.isArray(r.attendees) && r.attendees.length > 0) {
        count += r.attendees.length;
        r.attendees.forEach(a => {
          if (a && a.checked_in) checkedInCount += 1;
        });
      } else {
        count += 1;
        if (r.status === 'ATTENDED' || r.checked_in) checkedInCount += 1;
      }
    });
    return { regs, count, checkedInCount };
  }

  async function readSnapshot(key, bypassCache) {
    return supabaseBridge.getSupabaseSnapshot(key, { bypassCache: writing || bypassCache, strict: true, versions });
  }

  async function syncTasksFromStorage() {
    if (versions.has('sync_tasks')) return;
    const snap = await readSnapshot('sync_tasks');
    for (const id of snap?.deleted || []) deletedTaskIds.add(id);
    for (const task of Array.isArray(snap) ? snap : snap?.items || []) {
      if (!task || deletedTaskIds.has(task.id) || deletedTaskIds.has(task.task_id)) continue;
      if (!task.assignees?.length && task.assignee_id) task.assignees = [{ id: task.assignee_id, name: task.assignee_name }];
      inMemoryTasks.push(task);
    }
  }

  function syncTasksToStorage() {
    return supabaseBridge.saveSupabaseSnapshot('sync_tasks', { items: inMemoryTasks, deleted: [...deletedTaskIds] }, versions);
  }

  async function syncEventsFromStorage({ bypassCache = false } = {}) {
    if (versions.has('sync_events')) return;
    const snap = await readSnapshot('sync_events', bypassCache);
    for (const id of snap?.deletedEvents || []) deletedEventIds.add(id);
    for (const event of snap?.events || []) {
      if (event && !deletedEventIds.has(event.id)) inMemoryEvents.push(event);
    }
    for (const reg of snap?.registrations || []) {
      if (reg && !deletedEventIds.has(reg.event_id)) inMemoryEventRegistrations.push(reg);
    }
  }

  function syncEventsToStorage() {
    return supabaseBridge.saveSupabaseSnapshot('sync_events', {
      events: inMemoryEvents, registrations: inMemoryEventRegistrations, deletedEvents: [...deletedEventIds]
    }, versions);
  }

  async function syncCertificateTemplatesFromStorage({ bypassCache = true } = {}) {
    if (versions.has('sync_certificates')) return;
    let snap = await readSnapshot('sync_certificates', bypassCache);
    if (!snap && !supabaseBridge.isConfigured()) {
      const file = path.join(__dirname, 'data', 'certificate_templates.json');
      if (fs.existsSync(file)) snap = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    }
    for (const id of snap?.deleted || []) deletedCertificateIds.add(id);
    for (const item of Array.isArray(snap) ? snap : snap?.items || []) {
      if (item && !deletedCertificateIds.has(item.id)) inMemoryCertificateTemplates.push(item);
    }
    if (Array.isArray(snap?.linked)) inMemoryLinkedCertificates = snap.linked;
  }

  function syncCertificateTemplatesToStorage() {
    return supabaseBridge.saveSupabaseSnapshot('sync_certificates', {
      items: inMemoryCertificateTemplates, linked: inMemoryLinkedCertificates, deleted: [...deletedCertificateIds]
    }, versions);
  }

  // Phase 1 routes: NGO registration and portal, member extras (Chennai zone/ward,
  // linked NGO, ₹365 programme), admin access scopes, message log, event attendance
  const phase1 = createPhase1({
    inMemoryScores, inMemoryDrafts, inMemoryCallLogs,
    writing,
    supabaseBridge,
    getAuthUser,
    sendJson,
    inMemoryProfiles,
    secretKey: SECRET_KEY,
    events: {
      sync: () => syncEventsFromStorage({ bypassCache: true }),
      list: () => inMemoryEvents,
      registrations: () => inMemoryEventRegistrations
    },
    tasks: { sync: syncTasksFromStorage, list: () => inMemoryTasks },
    certificates: { sync: syncCertificateTemplatesFromStorage, list: () => inMemoryCertificateTemplates },
    districts: DISTRICTS,
    latestPaidAt,
    notify,
    generateCollaborationLetterPdf: generateCollaborationLetterPdfBinary
  });

  req.phase1 = phase1;
  if (pathname.startsWith('/api/migration/')) {
    return require('./routes/migrated').createMigration({
      db: supabaseBridge, mailer, getAuthUser, sendJson, readBody: getTaskReqRawBody, districts: DISTRICTS,
      options: OPTIONS, validateExtras: phase1.validateRegistrationExtras
    })(req, res, pathname);
  }

  if (/^\/api\/(admin\/)?events\/[^/]+\/polls(?:\/|$)/.test(pathname)) {
    return require('./routes/polls')({
      req, res, pathname, getAuthUser, sendJson, readBody: getTaskReqRawBody,
      async getEvent(eventId) {
        await syncEventsFromStorage({ bypassCache: true });
        const event = inMemoryEvents.find(row => row.id === eventId);
        return event && { visible: isEventPubliclyVisible(event, resolveEventStatus) };
      },
      storage: supabaseBridge, secret: SECRET_KEY
    });
  }

  if (pathname === '/api/notifications' || pathname === '/api/notifications/read') {
    const user = await getAuthUser(req);
    if (!user) return sendJson(res, 401, { error: 'Please sign in.' });
    if (req.method === 'POST' && pathname === '/api/notifications') {
      if (!['master_admin', 'admin'].includes(user.role)) return sendJson(res, 403, { error: 'Admin access required.' });
      let message;
      try {
        message = portal.announcement(user, JSON.parse(await getTaskReqRawBody(req)));
      } catch { message = null; }
      if (!message) return sendJson(res, 400, { error: 'Check the title, message, audience and portal link.' });
      if (!await portal.publish([message])) return storageFailure();
      return sendJson(res, 201, { ok: true });
    }
    res.setHeader('Cache-Control','private, no-store');
    const key = 'sync_notification_reads_' + user.id;
    const {requests,portfolioMessages}=require('./routes/migrated');
    const [messages, saved, reviews] = await Promise.all([readSnapshot('sync_notifications'), readSnapshot(key),
      supabaseBridge.isConfigured() ? readSnapshot(requests) : null,
      syncTasksFromStorage(), syncEventsFromStorage()]);
    const reads = saved || {};
    const items = portal.inbox(user, [...portfolioMessages(user.id,reviews),...(messages || [])], inMemoryTasks, inMemoryEvents, reads);
    if (req.method === 'POST' && pathname.endsWith('/read')) {
      let ids;
      try { ids = JSON.parse(await getTaskReqRawBody(req)).ids; } catch { ids = null; }
      if (!Array.isArray(ids)) return sendJson(res, 400, { error: 'Choose messages to mark as read.' });
      const selected = new Set(ids);
      const now = new Date().toISOString();
      for (const item of items) if (selected.has(item.id) && !item.isRead) reads[item.id] = now;
      if (!await supabaseBridge.saveSupabaseSnapshot(key, reads, versions)) return storageFailure();
      return sendJson(res, 200, { ok: true, readAt: now });
    }
    return sendJson(res, 200, { ok: true, items });
  }

  if (await phase1.handle(req, res, pathname, parsedUrl.query)) return;
  if (await mailRoutes.handle(req, res, pathname, parsedUrl.query)) return;
  // Confirm membership receipt validity without returning member or tax details.
  if (req.method === 'GET' && /^\/api\/verify-receipt\/(M(%2F|\/)RCP-\d+|TNV-R-[\d-]+)$/i.test(pathname)) {
    const payment = await memberReceipt(decodeURIComponent(pathname.split('verify-receipt/')[1]));
    if (!payment) return sendJson(res, 404, { verified: false });
    return sendJson(res, 200, { verified: true, receipt: {
      receipt_no: payment.receipt_no, amount: payment.amount_inr, created_at: payment.paid_at,
      membership: true, tier_label: 'Membership fee'
    } });
  }
  if (await donations.handle(req, res, pathname, parsedUrl.query)) return;
  if (await supportRoutes.handle(req, res, pathname, parsedUrl.query)) return;
  if (await projectsRoutes.handle(req, res, pathname, parsedUrl.query)) return;

  // ==========================================
  // EVENT MANAGEMENT & LIFECYCLE API
  // Statuses: Draft, Published, Ongoing, Completed, Cancelled
  // ==========================================

  // Helper to accurately match an authenticated user with an event registration
  function isUserMatchRegistration(user, reg) {
    if (!user || !reg) return false;
    const uid = (user.id || '').toString().trim();
    const utnv = (user.tnv_id || '').toString().trim();
    const umail = (user.email || '').toLowerCase().trim();
    const uname = (user.full_name || user.username || '').toLowerCase().trim();

    const ruid = (reg.user_id || '').toString().trim();
    const rmail = (reg.volunteer_email || '').toLowerCase().trim();
    const rname = (reg.volunteer_name || '').toLowerCase().trim();

    if (uid && ruid && uid === ruid) return true;
    if (utnv && ruid && utnv === ruid) return true;
    if (umail && rmail && umail === rmail) return true;
    if (user.phone) {
      if (phonesMatchNormalized(user.phone, reg.volunteer_phone)) return true;
      if (Array.isArray(reg.attendees) && reg.attendees.some(att => phonesMatchNormalized(user.phone, att && att.phone))) return true;
    }
    if (uname && rname && uname === rname) return true;
    return false;
  }

  // --- POST /api/scanner-login (Universal Scanner Gate Login Desk) ---
  if (req.method === 'POST' && pathname === '/api/scanner-login') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyStr || '{}');
        const username = (body.username || '').trim();
        const password = (body.password || '').trim();

        if (!username || !password) {
          return sendJson(res, 400, { ok: false, error: 'Scanner username and password are required.' });
        }

        await syncEventsFromStorage();
        const events = body.event_id ? inMemoryEvents.filter(e => e.id === body.event_id) : inMemoryEvents;
        let targetEvent = events.find(e =>
          e.scanner_username?.toLowerCase() === username.toLowerCase() && e.scanner_password === password
        );
        if (!targetEvent && events.length && await verifyScannerAdmin(username, password)) {
          targetEvent = events.find(e => e.status === 'Ongoing') || events.find(e => e.status === 'Published') || events[0];
        }

        if (!targetEvent) {
          return sendJson(res, 401, { ok: false, error: 'Invalid scanner username or password.' });
        }

        const scannerToken = `sc_${targetEvent.id}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        return sendJson(res, 200, {
          ok: true,
          scanner_token: scannerToken,
          event: {
            id: targetEvent.id,
            title: targetEvent.title,
            start_date: targetEvent.start_date,
            start_time: targetEvent.start_time,
            end_time: targetEvent.end_time,
            venue: targetEvent.venue,
            district: targetEvent.district,
            capacity: targetEvent.capacity,
            registered_count: targetEvent.registered_count || 0,
            checkout_open: Boolean(isCheckoutAutoOpen(targetEvent))
          }
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid request: ' + err.message });
      }
    });
    return;
  }

  // --- GET/HEAD /api/og/events-overview(.jpg) (Dynamic 1200x630 JPEG banner for /events directory & fallback) ---
  if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/api/og/events-overview' || pathname === '/api/og/events-overview/' || pathname === '/api/og/events-overview.jpg')) {
    try {
      await syncEventsFromStorage({ bypassCache: false });
      const upcomingCount = inMemoryEvents.filter(e => {
        if (!isEventPubliclyVisible(e, resolveEventStatus)) return false;
        const st = resolveEventStatus(e);
        return st === 'Ongoing' || st === 'Published' || st === 'Upcoming';
      }).length;
      const baseUrl = siteUrl();
      const jpegBuf = await renderOverviewCardJpeg({ baseUrl, upcomingCount });
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': jpegBuf.length,
        'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
        'CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400'
      });
      res.end(req.method === 'HEAD' ? undefined : jpegBuf);
    } catch (err) {
      console.error('[OG OVERVIEW ERROR]', err);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(req.method === 'HEAD' ? undefined : 'Unable to render OG overview image');
    }
    return;
  }

  // --- GET/HEAD /api/og/event/:id(.jpg) (Dynamic 1200x630 TNV Event Card JPEG for WhatsApp & social previews) ---
  if ((req.method === 'GET' || req.method === 'HEAD') && pathname.startsWith('/api/og/event/')) {
    const rawId = pathname.slice('/api/og/event/'.length).replace(/\/+$/, '').replace(/\.jpe?g$/i, '');
    let evtId = '';
    try { evtId = decodeURIComponent(rawId).trim(); } catch (_e) { evtId = rawId.trim(); }
    try {
      await syncEventsFromStorage({ bypassCache: false });
      const evt = evtId ? inMemoryEvents.find(e => e.id === evtId) : null;
      const baseUrl = siteUrl();
      const isPublic = evt && isEventPubliclyVisible(evt, resolveEventStatus);
      let jpegBuf;
      if (isPublic) {
        jpegBuf = await renderEventCardJpeg(evt, {
          baseUrl,
          resolveStatus: resolveEventStatus,
          normalizeImageUrl: normalizeEventImageUrl
        });
      } else {
        // Unpublished or missing event guard: never leak private event details
        jpegBuf = await renderOverviewCardJpeg({ baseUrl, upcomingCount: 0 });
      }
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': jpegBuf.length,
        'Cache-Control': isPublic
          ? 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'
          : 'public, max-age=60, s-maxage=300',
        'CDN-Cache-Control': isPublic
          ? 'public, s-maxage=3600, stale-while-revalidate=86400'
          : 'public, s-maxage=300'
      });
      res.end(req.method === 'HEAD' ? undefined : jpegBuf);
    } catch (err) {
      console.error('[OG EVENT ERROR]', evtId, err);
      try {
        const baseUrl = siteUrl();
        const fallbackBuf = await renderOverviewCardJpeg({ baseUrl, upcomingCount: 0 });
        res.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Content-Length': fallbackBuf.length,
          'Cache-Control': 'public, max-age=60, s-maxage=300'
        });
        res.end(req.method === 'HEAD' ? undefined : fallbackBuf);
      } catch (_fallbackErr) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(req.method === 'HEAD' ? undefined : 'Unable to render OG event image');
      }
    }
    return;
  }

  // --- Dynamic Open Graph HTML for /events/:id, /events?event=..., /events, and /api/events/share-page ---
  const eventPathMatch = pathname.match(/^\/events\/([^/]+)\/?$/);
  const isEventDetailOgPath = Boolean(eventPathMatch && eventPathMatch[1].toLowerCase() !== 'scan');
  const isSharePageEndpoint = pathname === '/api/events/share-page';
  const isEventsDirectoryPath = pathname === '/events' || pathname === '/events/';
  if ((req.method === 'GET' || req.method === 'HEAD') && (isSharePageEndpoint || isEventDetailOgPath || isEventsDirectoryPath)) {
    const queryEventId = String((parsedUrl.query && parsedUrl.query.event) || '').trim();
    let pathEventId = '';
    if (isEventDetailOgPath) {
      try { pathEventId = decodeURIComponent(eventPathMatch[1]).trim(); } catch (_e) { pathEventId = eventPathMatch[1].trim(); }
    }
    const targetEventId = pathEventId || queryEventId;
    const ua = req.headers['user-agent'] || '';
    const isCrawler = isCrawlerUserAgent(ua);
    const shouldServeOgHtml = isSharePageEndpoint || isCrawler || Boolean(targetEventId);

    if (shouldServeOgHtml) {
      // Use cached snapshot for fast crawler response (<100ms on warm cache); bust only when cache is cold
      await syncEventsFromStorage({ bypassCache: false });
      const baseUrl = siteUrl();
      const evt = targetEventId ? inMemoryEvents.find(e => e.id === targetEventId) : null;
      const meta = targetEventId
        ? buildEventOgMeta(evt, {
            baseUrl,
            resolveStatus: resolveEventStatus
          })
        : buildEventOgMeta(null, {
            baseUrl,
            resolveStatus: resolveEventStatus,
            isDirectory: true,
            allEvents: inMemoryEvents
          });

      let html = '';
      if (isCrawler) {
        // Crawlers (WhatsApp, Facebook, Telegram, X, LinkedIn) do not run JS; return minimal valid HTML fast
        html = buildMinimalCrawlerHtml(meta);
      } else {
        const ogBlock = renderOgMetaTags(meta);
        const distIndex = path.join(__dirname, '..', 'client', 'dist', 'index.html');
        try {
          try {
            html = fs.readFileSync(distIndex, 'utf8');
          } catch (readErr) {
            if (!process.env.CLIENT_URL) throw readErr;
            const pageRes = await fetch(new URL('index.html', process.env.CLIENT_URL));
            if (!pageRes.ok) throw new Error(`client page ${pageRes.status}`);
            html = await pageRes.text();
          }
          // Remove root metadata before inserting the event card.
          html = html
            .replace(/<(?:link\s+rel="canonical"|meta\s+(?:property="og:|name="twitter:))[^>]*>/gi, '')
            .replace(/<title>[\s\S]*?<\/title>/i, () => ogBlock);
        } catch (_e) {
          const safeRedirect = isSharePageEndpoint
            ? `<script>window.location.replace(${JSON.stringify(meta.url)});</script>`
            : '';
          html = buildMinimalCrawlerHtml(meta).replace('</body>', `${safeRedirect}</body>`);
        }
      }

      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600',
        'CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
        'Vary': 'User-Agent'
      });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }
  }

  // --- GET /api/events/pass-qr.png?code=... (Public QR PNG endpoint for email clients) ---
  if (req.method === 'GET' && pathname === '/api/events/pass-qr.png') {
    const code = String(parsedUrl.query.code || '').trim();
    if (!code || code.length > 200) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Invalid QR code');
      return;
    }
    try {
      const png = qrPngBuffer(code, 5, 2);
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': png.length,
        'Cache-Control': 'public, max-age=86400'
      });
      res.end(png);
    } catch (_err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('QR generation failed');
    }
    return;
  }

  // --- GET /api/events/organisers/search (Autocomplete members for Event Organisers) ---
  if (req.method === 'GET' && pathname === '/api/events/organisers/search') {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return sendJson(res, 401, { ok: false, error: 'Authentication required' });
    }
    const isAdmin = authUser.role === 'master_admin' || authUser.role === 'admin';
    if (!isAdmin && authUser.status !== 'approved' && !authUser.tnv_id) {
      return sendJson(res, 403, { ok: false, error: 'Approved member or Admin access required' });
    }

    const searchQ = (parsedUrl.query.search || parsedUrl.query.q || '').toString().trim().toLowerCase();
    let allProfiles = inMemoryProfiles.slice();
    if (supabaseBridge.isConfigured()) {
      try {
        const live = await supabaseBridge.searchMemberProfiles(searchQ, 30);
        if (Array.isArray(live) && live.length > 0) {
          allProfiles = live;
        } else {
          const fallback = await supabaseBridge.getPublicProfiles({ light: true });
          if (Array.isArray(fallback)) allProfiles = fallback;
        }
      } catch (_e) { }
    }

    let volunteers = allProfiles
      .filter(p => p && p.role !== 'master_admin' && p.role !== 'admin' && p.role !== 'dept_admin')
      .map(v => {
        const distName = v.district_name || v.district || (v.district_id && DISTRICTS[v.district_id - 1]?.name) || 'Tamil Nadu';
        return {
          id: v.id,
          name: v.full_name || v.name || v.username || 'Volunteer',
          username: v.username || '',
          district: distName,
          wing: v.wing_name || v.wing_to_join || v.wing || 'Volunteer Wing',
          department: v.department || '',
          designation: v.preferred_designation || v.role || '',
          email: v.email || '',
          phone: v.phone || '',
          tnv_id: v.tnv_id || ''
        };
      });

    if (searchQ) {
      volunteers = volunteers.filter(v =>
        (v.name && v.name.toLowerCase().includes(searchQ)) ||
        (v.username && v.username.toLowerCase().includes(searchQ)) ||
        (v.email && v.email.toLowerCase().includes(searchQ)) ||
        (v.phone && v.phone.toLowerCase().includes(searchQ)) ||
        (v.tnv_id && v.tnv_id.toLowerCase().includes(searchQ)) ||
        (v.department && v.department.toLowerCase().includes(searchQ)) ||
        (v.district && v.district.toLowerCase().includes(searchQ))
      );
    }

    return sendJson(res, 200, { ok: true, volunteers: volunteers.slice(0, 25), total: volunteers.length });
  }

  // --- GET /api/events (List with filters & volunteer registration state) ---
  if (req.method === 'GET' && pathname === '/api/events') {
    await syncEventsFromStorage({ bypassCache: true });
    const authUser = await getAuthUser(req);
    const statusFilter = (parsedUrl.query.status || '').toString().trim().toLowerCase();
    const districtFilter = (parsedUrl.query.district || '').toString().trim();
    const categoryFilter = (parsedUrl.query.category || '').toString().trim();
    const departmentFilter = (parsedUrl.query.department || parsedUrl.query.wing || '').toString().trim();
    const searchFilter = (parsedUrl.query.search || '').toString().trim().toLowerCase();
    const isPublicOnly = parsedUrl.query.public === 'true' || parsedUrl.query.public === '1';

    let results = inMemoryEvents.filter(e => listed(e) || (!isPublicOnly && isEventOrganiser(authUser, e)));

    // Dynamically update status and checkout state for all events
    results = results.map(e => {
      const dynamicStatus = resolveEventStatus(e);
      const checkoutOpen = isCheckoutAutoOpen(e);
      return {
        ...e,
        status: dynamicStatus,
        isPublished: e.isPublished !== false,
        unpublishedAt: e.unpublishedAt || null,
        unpublishedBy: e.unpublishedBy || null,
        excerpt: plainText(e.description),
        is_checkout_open: checkoutOpen
      };
    });

    if (isPublicOnly) {
      // Completed, Ongoing, and Published drives are visible on the public events tab
      results = results.filter(e => e.status === 'Published' || e.status === 'Ongoing' || e.status === 'Completed');
    } else if (statusFilter && statusFilter !== 'all') {
      if (statusFilter === 'ongoing') {
        results = results.filter(e => e.status.toLowerCase() === 'ongoing');
      } else if (statusFilter === 'upcoming' || statusFilter === 'published') {
        results = results.filter(e => e.status.toLowerCase() === 'published');
      } else if (statusFilter === 'pending' || statusFilter === 'pending approval') {
        results = results.filter(e => e.status.toLowerCase() === 'pending approval' || e.status.toLowerCase() === 'pending_approval');
      } else {
        results = results.filter(e => e.status.toLowerCase() === statusFilter);
      }
    }

    // District Filter
    if (districtFilter && districtFilter.toLowerCase() !== 'all' && districtFilter.toLowerCase() !== 'all districts') {
      const dfLow = districtFilter.toLowerCase();
      results = results.filter(e => {
        if (e.event_scope === 'statewide' && Array.isArray(e.district_configs)) {
          return e.district_configs.some(dc => String(dc.district || '').trim().toLowerCase() === dfLow);
        }
        return !e.district ||
          e.district.toLowerCase() === 'all districts' ||
          e.district.toLowerCase() === 'statewide' ||
          e.district.toLowerCase() === dfLow;
      });
    }

    // Category Filter
    if (categoryFilter && categoryFilter.toLowerCase() !== 'all' && categoryFilter.toLowerCase() !== 'all categories') {
      const catLow = categoryFilter.toLowerCase();
      results = results.filter(e => {
        const c = (e.category || '').toLowerCase();
        const tags = Array.isArray(e.tags) ? e.tags.map(t => String(t).toLowerCase()) : [];
        return c.includes(catLow) || tags.some(t => t.includes(catLow));
      });
    }

    // Department Filter
    if (departmentFilter && departmentFilter.toLowerCase() !== 'all' && departmentFilter.toLowerCase() !== 'all departments' && departmentFilter.toLowerCase() !== 'all wings') {
      const depLow = departmentFilter.toLowerCase();
      results = results.filter(e => {
        const d = (e.department || '').toLowerCase();
        const w = (e.wing || '').toLowerCase();
        return d.includes(depLow) || w.includes(depLow);
      });
    }

    // Search Filter
    if (searchFilter) {
      results = results.filter(e =>
        (e.title && e.title.toLowerCase().includes(searchFilter)) ||
        (e.description && e.description.toLowerCase().includes(searchFilter)) ||
        (e.venue && e.venue.toLowerCase().includes(searchFilter)) ||
        (e.district && e.district.toLowerCase().includes(searchFilter)) ||
        (e.category && e.category.toLowerCase().includes(searchFilter)) ||
        (e.department && e.department.toLowerCase().includes(searchFilter))
      );
    }

    // Sort: Ongoing first, then Published, then Completed, then Drafts and others
    const statusPriority = { Ongoing: 0, Published: 1, 'Pending Approval': 2, Completed: 3, Draft: 4, Cancelled: 5, Rejected: 6 };
    results.sort((a, b) => {
      const pDiff = (statusPriority[a.status] ?? 7) - (statusPriority[b.status] ?? 7);
      if (pDiff !== 0) return pDiff;
      return new Date(b.start_date || 0) - new Date(a.start_date || 0);
    });

    // Enriched with dynamic registration state and participant count
    const registrations = new Map();
    for (const row of inMemoryEventRegistrations) {
      if (!registrations.has(row.event_id)) registrations.set(row.event_id, []);
      registrations.get(row.event_id).push(row);
    }
    const enrichedEvents = results.map(evt => {
      const { regs, count, checkedInCount } = computeEventHeadcount(evt.id, registrations.get(evt.id) || []);
      const cap = parseEventCapacity(evt.capacity);

      const userReg = authUser ? regs.find(r =>
        (r.user_id && r.user_id === authUser.id) ||
        (r.volunteer_email && authUser.email && r.volunteer_email.toLowerCase() === authUser.email.toLowerCase()) ||
        (r.volunteer_phone && authUser.phone && r.volunteer_phone.replace(/\D/g, '') === authUser.phone.replace(/\D/g, ''))
      ) : null;
      const isRegistered = Boolean(userReg);
      const userPrimaryAtt = userReg && Array.isArray(userReg.attendees) && userReg.attendees.length > 0
        ? (userReg.attendees.find(a => a.is_primary) || userReg.attendees[0])
        : null;
      const isUserCheckedIn = Boolean(userReg && (userPrimaryAtt ? userPrimaryAtt.checked_in : (userReg.checked_in || userReg.status === 'ATTENDED')));
      const isUserCheckedOut = Boolean(userReg && (userPrimaryAtt ? userPrimaryAtt.checked_out : userReg.checked_out));

      const access = getUserEventAccess(authUser, evt);
      const isOrganiser = access.isOrganiser;
      const isAdminUser = Boolean(authUser && (authUser.role === 'master_admin' || authUser.role === 'admin'));
      const showAverageRating = Boolean(evt.show_average_rating);

      const resObj = {
        ...evt,
        capacity: cap,
        points: evt.points !== undefined ? Math.max(0, Number(evt.points) || 0) : 50,
        image_url: listed(evt) ? eventBannerForClient(evt) : evt.image_url || evt.banner_url,
        banner_url: listed(evt) ? eventBannerForClient(evt) : undefined,
        registered_count: count,
        checked_in_count: checkedInCount,
        is_registered: isRegistered,
        is_checked_in: isUserCheckedIn,
        is_checked_out: isUserCheckedOut,
        user_ticket_id: userPrimaryAtt?.ticket_id || null,
        is_organiser: isOrganiser,
        is_full_organiser: access.isFullAccess,
        assigned_districts: access.assignedDistricts,
        is_full: cap > 0 && count >= cap,
        show_average_rating: showAverageRating,
        average_rating: (isAdminUser || showAverageRating) ? (evt.average_rating || null) : null,
        rating_count: (isAdminUser || showAverageRating) ? (evt.rating_count || 0) : 0
      };

      // Expose scanner credentials only to organizers or admins
      if (isOrganiser || isAdminUser) {
        resObj.scanner_username = evt.scanner_username || null;
        resObj.scanner_password = evt.scanner_password || null;
      } else {
        delete resObj.scanner_password;
        delete resObj.scanner_username;
      }

      return resObj;
    });

    return sendJson(res, 200, { ok: true, events: enrichedEvents, total: enrichedEvents.length });
  }

  // --- POST /api/events (Create Event - Master Admin or Registered Member) ---
  if (req.method === 'POST' && pathname === '/api/events') {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return sendJson(res, 401, { ok: false, error: 'Authentication required. Please sign in to create an event proposal.' });
    }

    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyStr || '{}');
        const isAdmin = authUser.role === 'master_admin' || authUser.role === 'admin';
        const initialStatus = isAdmin
          ? (EVENT_STATUSES.includes(body.status) ? body.status : 'Published')
          : 'Pending Approval';

        const eventScope = String(body.event_scope || 'district').trim().toLowerCase() === 'statewide'
          ? 'statewide'
          : 'district';
        const isStatewide = eventScope === 'statewide';

        let organisersForValidation = Array.isArray(body.organisers) ? body.organisers : null;
        if (!isStatewide && !organisersForValidation) {
          if (!isAdmin) {
            return sendJson(res, 400, {
              ok: false,
              field: 'organisers',
              error: 'Rule 4 requires at least 2 organisers for an event proposal. Please provide at least 2 coordinators with contact information.'
            });
          }
          organisersForValidation = [
            {
              name: (body.organizer_name || authUser.full_name || 'Master Administrator').trim(),
              designation: 'Lead Coordinator',
              phone: (body.organizer_contact || authUser.phone || '9840199999').trim(),
              email: authUser.email || '',
              user_id: authUser.id
            },
            {
              name: 'Operations Co-Coordinator',
              designation: 'Co-Organiser',
              phone: '9840199998',
              email: ''
            }
          ];
        }

        const eventValidation = validateEventCreateOrUpdate(
          {
            ...body,
            event_scope: eventScope,
            status: initialStatus,
            organisers: isStatewide ? undefined : organisersForValidation
          },
          { isEdit: false }
        );
        if (!eventValidation.ok) {
          return sendJson(res, 400, {
            ok: false,
            error: eventValidation.error,
            field: eventValidation.field,
            fieldErrors: eventValidation.fieldErrors
          });
        }

        const rawImageUrl = (body.image_url || body.banner_url || '').trim();
        await syncEventsFromStorage({ bypassCache: true });
        // The list substitutes a banner endpoint for large uploads. Persist the
        // actual poster so deleting or editing the source cannot change a copy.
        const copiedFrom = rawImageUrl.match(/^\/api\/events\/([^/?#]+)\/banner(?:\?|$)/);
        const sourceEvent = copiedFrom && inMemoryEvents.find(e => e.id === decodeURIComponent(copiedFrom[1]));
        if (copiedFrom && (!sourceEvent || !(listed(sourceEvent) || isEventOrganiser(authUser, sourceEvent)))) {
          return sendJson(res, 400, { error: 'Source poster unavailable. Choose a new poster.' });
        }
        const normalizedBanner = sourceEvent
          ? (sourceEvent.image_url || sourceEvent.banner_url || '')
          : normalizeEventImageUrl(rawImageUrl);

        const eventId = 'evt-' + Date.now() + '-' + crypto.randomUUID();

        // Use custom scanner credentials if provided; auto-generate when published/ongoing if blank
        const customScannerUser = String(body.scanner_username || '').trim();
        const customScannerPass = String(body.scanner_password || '').trim();
        let scannerUsername = customScannerUser || null;
        let scannerPassword = customScannerPass || null;
        if (initialStatus === 'Published' || initialStatus === 'Ongoing') {
          if (!scannerUsername) scannerUsername = 'scan_' + eventId.slice(-6).replace(/[^a-zA-Z0-9]/g, 'x');
          if (!scannerPassword) scannerPassword = 'TNV' + Math.floor(100000 + Math.random() * 900000);
        }

        const normalizedDistrictConfigs = isStatewide
          ? normalizeDistrictConfigs(body.district_configs)
          : [];

        const organisersList = !isStatewide && Array.isArray(organisersForValidation)
          ? organisersForValidation
            .filter(o => o && o.name && o.name.trim())
            .map(o => ({
              ...o,
              name: o.name.trim(),
              phone: normalizeIndianMobile(o.phone).normalized || String(o.phone || '').trim(),
              email: String(o.email || '').trim(),
              designation: String(o.designation || '').trim()
            }))
          : [];

        // Guests list
        const guestsList = Array.isArray(body.guests) ? body.guests : [];

        const firstStateOrg = normalizedDistrictConfigs[0]?.organisers?.[0];
        const newEvent = {
          id: eventId,
          event_scope: eventScope,
          title: body.title.trim(),
          category: (body.category || '').trim() || 'General',
          department: (body.department || body.wing || 'Operations Wing').trim(),
          description: (body.description || '').trim(),
          district: isStatewide ? 'Statewide' : String(body.district).trim(),
          venue: isStatewide
            ? normalizedDistrictConfigs.map(d => d.district).join(', ')
            : ((body.venue || '').trim() || 'TNV Central Hall, Chennai'),
          district_configs: normalizedDistrictConfigs,
          district_reports: {},
          wing: body.wing || body.department || 'Operations Wing',
          location_url: isStatewide ? '' : (body.location_url || '').trim(),
          image_url: normalizedBanner,
          banner_url: normalizedBanner,
          start_date: body.start_date || new Date().toISOString().split('T')[0],
          end_date: body.end_date || body.start_date || new Date().toISOString().split('T')[0],
          start_time: body.start_time || '09:00',
          end_time: body.end_time || '17:00',
          capacity: parseEventCapacity(body.capacity),
          points: body.points !== undefined && body.points !== '' ? Math.max(0, parseInt(body.points, 10) || 0) : 50,
          registered_count: 0,
          checked_in_count: 0,
          status: initialStatus,
          approvalStatus: initialStatus === 'Pending Approval' ? 'pending_approval' : 'approved',
          isPublished: initialStatus !== 'Pending Approval',
        unpublishedAt: null,
        unpublishedBy: null,
          created_by_user_id: authUser.id,
          created_by_name: authUser.full_name || authUser.username || 'TNV Member',
          created_by_email: authUser.email || '',
          created_by_phone: authUser.phone || '',
          organizer_name: isStatewide
            ? (firstStateOrg?.name || authUser.full_name || 'TNV Lead')
            : (organisersList[0]?.name || (authUser.full_name || 'TNV Lead')),
          organizer_contact: isStatewide
            ? (firstStateOrg?.phone || authUser.phone || '+91 94440 00000')
            : (organisersList[0]?.phone || (authUser.phone || '+91 94440 00000')),
          organisers: organisersList,
          guests: guestsList,
          scanner_username: scannerUsername,
          scanner_password: scannerPassword,
          checkout_open: false,
          show_average_rating: isAdmin ? Boolean(body.show_average_rating) : false,
          completion_report: null,
          tags: Array.isArray(body.tags) ? body.tags : (body.tags ? body.tags.split(',').map(t => t.trim()) : []),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        inMemoryEvents.unshift(newEvent);
        if (!await syncEventsToStorage()) return storageFailure();

        return sendJson(res, 201, {
          ok: true,
          event: newEvent,
          message: isAdmin
            ? (initialStatus === 'Draft' ? 'Event draft saved.' : 'Event created successfully.')
            : 'Event proposal submitted successfully. It will be reviewed by the Master Admin.'
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Malformed JSON payload: ' + err.message });
      }
    });
    return;
  }

  // --- Dynamic Single Event Routes: /api/events/:id, /api/events/:id/... ---
  if (pathname.startsWith('/api/events/')) {
    const rawPath = pathname.replace('/api/events/', '');
    const segments = rawPath.split('/');
    const eventId = decodeURIComponent(segments[0]);
    const subAction = segments[1] || '';
    const subSubAction = segments[2] || '';

    await syncEventsFromStorage({ bypassCache: true });

    const eventIdx = inMemoryEvents.findIndex(e => e.id === eventId);
    if (eventIdx === -1) {
      return sendJson(res, 404, { ok: false, error: 'Event not found with ID: ' + eventId });
    }

    const currentEvent = inMemoryEvents[eventIdx];
    const awaitingReview = ['Pending Approval', 'Pending_Approval', 'Rejected'].includes(currentEvent.status);
    if (awaitingReview && !['GET', 'HEAD'].includes(req.method) && !['review', ''].includes(subAction)) {
      return sendJson(res, 403, { error: 'Admin approval is required first.' });
    }
    if (req.method === 'PATCH' && subAction === 'visibility') {
      const user = await getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Please sign in again.' });
      if (!isEventOrganiser(user, currentEvent)) return sendJson(res, 403, { error: 'Access denied: only an admin or event organiser can change visibility.' });
      let json = '';
      req.on('data', chunk => { json += chunk; });
      req.on('end', async () => {
        let body;
        try { body = JSON.parse(json); } catch { return sendJson(res, 400, { error: 'Invalid JSON.' }); }
        if (typeof body?.isPublished !== 'boolean') return sendJson(res, 400, { error: 'Choose a visibility status.' });
        const now = new Date().toISOString();
        const visibility = {
          isPublished: body.isPublished,
          unpublishedAt: body.isPublished ? null : now,
          unpublishedBy: body.isPublished ? null : user.id
        };
        Object.assign(currentEvent, visibility, { updated_at: now });
        try {
          if (!await syncEventsToStorage()) return storageFailure();
          return sendJson(res, 200, { ok: true, ...visibility });
        } catch { return storageFailure(); }
      });
      return;
    }

    if (!listed(currentEvent) && ((req.method === 'GET' && ['', 'banner', 'report'].includes(subAction)) || subAction === 'register')) {
      const viewer = await getAuthUser(req);
      if (!isEventOrganiser(viewer, currentEvent) || parsedUrl.query.public === 'true') {
        return sendJson(res, 404, { ok: false, error: 'This event is no longer publicly listed' });
      }
    }
    currentEvent.status = resolveEventStatus(currentEvent);
    currentEvent.is_checkout_open = isCheckoutAutoOpen(currentEvent);

    // GET /api/events/:id/banner (Public binary/redirect image for event share OG previews)
    if (req.method === 'GET' && subAction === 'banner') {
      const rawBanner = String(currentEvent.image_url || currentEvent.banner_url || '').trim();
      if (rawBanner.startsWith('data:image/')) {
        const match = rawBanner.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          const buf = Buffer.from(match[2], 'base64');
          res.writeHead(200, {
            'Content-Type': match[1],
            'Content-Length': buf.length,
            // Versioned links (?v=) never change content, so browsers can keep them
            'Cache-Control': parsedUrl.query && parsedUrl.query.v ? 'public, max-age=604800, immutable' : 'public, max-age=300'
          });
          res.end(buf);
          return;
        }
      }
      const normalizedBanner = normalizeEventImageUrl(rawBanner);
      if (normalizedBanner && /^https?:\/\//i.test(normalizedBanner)) {
        res.writeHead(302, {
          Location: normalizedBanner,
          'Cache-Control': 'public, max-age=300'
        });
        res.end();
        return;
      }
      // Fallback to bundled TNV logo only when the event itself has no banner
      try {
        const logoPath = path.join(__dirname, 'assets', 'tnv-logo.png');
        const logoBuf = fs.readFileSync(logoPath);
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': logoBuf.length,
          'Cache-Control': 'public, max-age=300'
        });
        res.end(logoBuf);
      } catch (_err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Banner not available');
      }
      return;
    }

    // GET /api/events/:id (Single Event Details)
    if (req.method === 'GET' && !subAction) {
      const authUser = await getAuthUser(req);
      const { regs, count, checkedInCount } = computeEventHeadcount(eventId);
      const cap = parseEventCapacity(currentEvent.capacity);

      const userReg = authUser ? regs.find(r =>
        (r.user_id && r.user_id === authUser.id) ||
        (r.volunteer_email && authUser.email && r.volunteer_email.toLowerCase() === authUser.email.toLowerCase()) ||
        (r.volunteer_phone && authUser.phone && r.volunteer_phone.replace(/\D/g, '') === authUser.phone.replace(/\D/g, ''))
      ) : null;
      const isRegistered = Boolean(userReg);
      const userPrimaryAtt = userReg && Array.isArray(userReg.attendees) && userReg.attendees.length > 0
        ? (userReg.attendees.find(a => a.is_primary) || userReg.attendees[0])
        : null;
      const isUserCheckedIn = Boolean(userReg && (userPrimaryAtt ? userPrimaryAtt.checked_in : (userReg.checked_in || userReg.status === 'ATTENDED')));
      const isUserCheckedOut = Boolean(userReg && (userPrimaryAtt ? userPrimaryAtt.checked_out : userReg.checked_out));

      const access = getUserEventAccess(authUser, currentEvent);
      const isOrganiser = access.isOrganiser;
      const isAdminUser = Boolean(authUser && (authUser.role === 'master_admin' || authUser.role === 'admin'));
      const showAverageRating = Boolean(currentEvent.show_average_rating);

      const evtCopy = {
        ...currentEvent,
        isPublished: currentEvent.isPublished !== false,
        unpublishedAt: currentEvent.unpublishedAt || null,
        unpublishedBy: currentEvent.unpublishedBy || null,
        capacity: cap,
        points: currentEvent.points !== undefined ? Math.max(0, Number(currentEvent.points) || 0) : 50,
        image_url: eventBannerForClient(currentEvent),
        banner_url: eventBannerForClient(currentEvent),
        registered_count: count,
        checked_in_count: checkedInCount,
        is_registered: isRegistered,
        is_checked_in: isUserCheckedIn,
        is_checked_out: isUserCheckedOut,
        user_ticket_id: userPrimaryAtt?.ticket_id || null,
        is_organiser: isOrganiser,
        is_full_organiser: access.isFullAccess,
        assigned_districts: access.assignedDistricts,
        is_full: cap > 0 && count >= cap,
        show_average_rating: showAverageRating,
        average_rating: (isAdminUser || showAverageRating) ? (currentEvent.average_rating || null) : null,
        rating_count: (isAdminUser || showAverageRating) ? (currentEvent.rating_count || 0) : 0
      };

      if (isOrganiser || isAdminUser) {
        evtCopy.scanner_username = currentEvent.scanner_username;
        evtCopy.scanner_password = currentEvent.scanner_password;
      } else {
        delete evtCopy.scanner_password;
      }

      return sendJson(res, 200, { ok: true, event: evtCopy });
    }

    // PATCH /api/events/:id/review (Master Admin Approval / Rejection)
    if (req.method === 'PATCH' && subAction === 'review') {
      const authUser = await getAuthUser(req);
      if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin role required to review event proposals' });
      }
      if (currentEvent.status !== 'Pending Approval') return sendJson(res, 409, { error: 'This event is no longer awaiting review.' });

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          const action = (body.action || '').toLowerCase().trim();

          currentEvent.reviewedAt = new Date().toISOString();
          currentEvent.reviewedBy = authUser.id;
          currentEvent.isPublished = action === 'approve';
          currentEvent.approvalStatus = action === 'approve' ? 'approved' : 'rejected';
          if (action === 'approve') {
            currentEvent.status = resolveEventStatus({ ...currentEvent, status: 'Published' });
            currentEvent.approved_at = new Date().toISOString();
            currentEvent.approved_by = authUser.full_name || 'Master Admin';

            // Use custom credentials if provided, keep existing, or auto-generate
            if (body.scanner_username && String(body.scanner_username).trim()) {
              currentEvent.scanner_username = String(body.scanner_username).trim();
            } else if (!currentEvent.scanner_username) {
              currentEvent.scanner_username = 'scan_' + eventId.slice(-6).replace(/[^a-zA-Z0-9]/g, 'x');
            }
            if (body.scanner_password && String(body.scanner_password).trim()) {
              currentEvent.scanner_password = String(body.scanner_password).trim();
            } else if (!currentEvent.scanner_password) {
              currentEvent.scanner_password = 'TNV' + Math.floor(100000 + Math.random() * 900000);
            }

            const portalBase = siteUrl();
            // Notify Creator
            if (currentEvent.created_by_email) {
              notify({
                to: currentEvent.created_by_email,
                toName: currentEvent.created_by_name,
                kind: 'event_approved',
                ...mailTemplates.eventApproved({
                  full_name: currentEvent.created_by_name,
                  event_title: currentEvent.title,
                  event_date: currentEvent.start_date,
                  event_district: currentEvent.district,
                  event_id: currentEvent.id,
                  portal_base_url: portalBase
                })
              });
            }

            // Notify Organisers
            if (currentEvent.event_scope === 'statewide' && Array.isArray(currentEvent.district_configs)) {
              currentEvent.district_configs.forEach(dc => {
                (dc.organisers || []).forEach(org => {
                  if (org && org.email) {
                    notify({
                      to: org.email,
                      toName: org.name,
                      kind: 'event_organiser_appointed',
                      ...mailTemplates.eventOrganiserAppointed({
                        full_name: org.name,
                        event_title: currentEvent.title,
                        event_date: currentEvent.start_date,
                        venue: `${dc.venue} (${dc.district})`,
                        scanner_username: currentEvent.scanner_username,
                        scanner_password: currentEvent.scanner_password,
                        event_id: currentEvent.id,
                        portal_base_url: portalBase
                      })
                    });
                  }
                });
              });
            } else if (Array.isArray(currentEvent.organisers)) {
              currentEvent.organisers.forEach(org => {
                if (org && org.email) {
                  notify({
                    to: org.email,
                    toName: org.name,
                    kind: 'event_organiser_appointed',
                    ...mailTemplates.eventOrganiserAppointed({
                      full_name: org.name,
                      event_title: currentEvent.title,
                      event_date: currentEvent.start_date,
                      venue: currentEvent.venue,
                      scanner_username: currentEvent.scanner_username,
                      scanner_password: currentEvent.scanner_password,
                      event_id: currentEvent.id,
                      portal_base_url: portalBase
                    })
                  });
                }
              });
            }

            currentEvent.updated_at = new Date().toISOString();
            if (!await syncEventsToStorage()) return storageFailure();

            return sendJson(res, 200, {
              ok: true,
              message: `Event "${currentEvent.title}" has been approved and published!`,
              event: currentEvent
            });
          } else if (action === 'reject') {
            const reason = String(body.reason || '').trim().slice(0, 1000);
            currentEvent.status = 'Rejected';
            currentEvent.rejection_reason = reason;
            currentEvent.rejected_at = new Date().toISOString();
            currentEvent.rejected_by = authUser.full_name || 'Master Admin';

            // Notify Creator
            if (currentEvent.created_by_email) {
              notify({
                to: currentEvent.created_by_email,
                toName: currentEvent.created_by_name,
                kind: 'event_rejected',
                ...mailTemplates.eventRejected({
                  full_name: currentEvent.created_by_name,
                  event_title: currentEvent.title,
                  reason,
                  portal_base_url: siteUrl()
                })
              });
            }

            currentEvent.updated_at = new Date().toISOString();
            if (!await syncEventsToStorage()) return storageFailure();

            return sendJson(res, 200, {
              ok: true,
              message: `Event proposal "${currentEvent.title}" was rejected.`,
              event: currentEvent
            });
          } else {
            return sendJson(res, 400, { ok: false, error: 'Invalid action. Must be "approve" or "reject".' });
          }
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // POST /api/events/:id/scanner-login (Temporary Scanner Login Desk)
    if (req.method === 'POST' && subAction === 'scanner-login') {
      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          const username = (body.username || '').trim();
          const password = (body.password || '').trim();

          const isEventScanner = (
            currentEvent.scanner_username &&
            currentEvent.scanner_username.toLowerCase() === username.toLowerCase() &&
            currentEvent.scanner_password === password
          );

          if (!isEventScanner && !await verifyScannerAdmin(username, password)) {
            return sendJson(res, 401, { ok: false, error: 'Invalid scanner credentials for this event.' });
          }

          const scannerToken = `sc_${eventId}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
          return sendJson(res, 200, {
            ok: true,
            scanner_token: scannerToken,
            event: {
              id: currentEvent.id,
              title: currentEvent.title,
              start_date: currentEvent.start_date,
              venue: currentEvent.venue,
              district: currentEvent.district,
              checkout_open: currentEvent.is_checkout_open
            }
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // POST /api/events/:id/checkin (QR Scanner Ticket Check-In)
    if (req.method === 'POST' && subAction === 'checkin') {
      const authUser = await getAuthUser(req);
      const authHeader = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const isScannerToken = authHeader.startsWith(`sc_${eventId}_`);
      const isOrganiserOrAdmin = isEventOrganiser(authUser, currentEvent);

      if (!isScannerToken && !isOrganiserOrAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Valid scanner login or organiser access required.' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          const ticketId = (body.ticket_id || '').trim();

          if (!ticketId) {
            return sendJson(res, 400, { ok: false, error: 'Ticket ID is required for check-in.' });
          }

          // Fresh sync before mutating so concurrent gate scans never overwrite each other
          await syncEventsFromStorage({ bypassCache: true });

          // Search all registrations for this event to find matching ticket
          const regs = inMemoryEventRegistrations.filter(r => r.event_id === eventId);
          let matchedAttendee = null;
          let matchedReg = null;

          for (const reg of regs) {
            if (Array.isArray(reg.attendees)) {
              for (const att of reg.attendees) {
                if (att.ticket_id === ticketId) {
                  matchedAttendee = att;
                  matchedReg = reg;
                  break;
                }
              }
            }
            if (matchedAttendee) break;
          }

          if (!matchedAttendee) {
            return sendJson(res, 404, { ok: false, error: 'Ticket not found for this event.' });
          }

          const access = getUserEventAccess(authUser, currentEvent);
          if (!isScannerToken && !access.isFullAccess && currentEvent.event_scope === 'statewide') {
            const regDistrict = String(matchedReg.attending_district || matchedReg.district || '').trim().toLowerCase();
            const allowed = (access.assignedDistricts || []).some(d => d.toLowerCase() === regDistrict);
            if (!allowed) {
              return sendJson(res, 403, {
                ok: false,
                error: `Access denied: You can only check in participants registered in your assigned district(s) (${(access.assignedDistricts || []).join(', ')}).`
              });
            }
          }

          const buildEnrichedAttendee = (att, reg) => ({
            ...att,
            email: att.email || reg.volunteer_email || '',
            emergency_phone: att.emergency_phone || reg.emergency_phone || '',
            district: reg.district || '',
            address: reg.address || '',
            registration_id: reg.id,
            group_attendees: Array.isArray(reg.attendees) ? reg.attendees : []
          });

          if (matchedAttendee.checked_in) {
            return sendJson(res, 200, {
              ok: true,
              already_checked_in: true,
              message: `${matchedAttendee.name} is already checked in at ${matchedAttendee.checked_in_at}.`,
              attendee: buildEnrichedAttendee(matchedAttendee, matchedReg)
            });
          }

          const nowIso = new Date().toISOString();
          matchedAttendee.checked_in = true;
          matchedAttendee.checked_in_at = nowIso;
          matchedReg.status = 'ATTENDED';
          matchedReg.checked_in = true;
          matchedReg.checked_in_at = matchedReg.checked_in_at || nowIso;
          matchedReg.updated_at = nowIso;
          const evtRef = inMemoryEvents.find(e => e.id === eventId);
          if (evtRef) {
            evtRef.updated_at = nowIso;
            evtRef.checked_in_count = computeEventHeadcount(eventId).checkedInCount;
          }
          if (!await syncEventsToStorage()) return storageFailure();

          return sendJson(res, 200, {
            ok: true,
            already_checked_in: false,
            message: `Check-in successful for ${matchedAttendee.name}!`,
            attendee: buildEnrichedAttendee(matchedAttendee, matchedReg)
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // POST /api/events/:id/rating-toggle (Master Admin Only - Show/Hide average star rating publicly)
    if (req.method === 'POST' && subAction === 'rating-toggle') {
      const authUser = await getAuthUser(req);
      if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin role required to toggle public rating visibility.' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          currentEvent.show_average_rating = Boolean(body.show);
          currentEvent.updated_at = new Date().toISOString();
          if (!await syncEventsToStorage()) return storageFailure();

          return sendJson(res, 200, {
            ok: true,
            show_average_rating: currentEvent.show_average_rating,
            message: currentEvent.show_average_rating
              ? 'Average star rating is now visible on the public events page.'
              : 'Average star rating is now hidden on the public events page.'
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // POST /api/events/:id/checkout-toggle (Open/Close Checkout desk manually)
    if (req.method === 'POST' && subAction === 'checkout-toggle') {
      const authUser = await getAuthUser(req);
      const authHeader = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const isScannerToken = authHeader.startsWith(`sc_${eventId}_`);
      const isOrganiserOrAdmin = isEventOrganiser(authUser, currentEvent);

      if (!isScannerToken && !isOrganiserOrAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Organiser or scanner permissions required.' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          const wantOpen = body.open !== false;
          const dynamicStatus = resolveEventStatus(currentEvent);

          if (wantOpen && (dynamicStatus === 'Completed' || dynamicStatus === 'Cancelled')) {
            return sendJson(res, 400, {
              ok: false,
              error: 'Cannot open checkout for an event that has already concluded or been cancelled.'
            });
          }

          currentEvent.checkout_open = wantOpen;
          currentEvent.updated_at = new Date().toISOString();
          if (!await syncEventsToStorage()) return storageFailure();

          return sendJson(res, 200, {
            ok: true,
            message: currentEvent.checkout_open ? 'Checkout desk opened for participants!' : 'Checkout desk closed.',
            checkout_open: isCheckoutAutoOpen(currentEvent)
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // POST /api/events/:id/checkout (Participant Checkout with Star Rating & Feedback)
    if (req.method === 'POST' && subAction === 'checkout') {
      const isCheckoutOpen = isCheckoutAutoOpen(currentEvent);
      if (!isCheckoutOpen) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Checkout is currently closed for this event. Checkout is only available during the event up to the event end time.'
        });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          const ticketId = (body.ticket_id || '').trim();
          const phone = (body.phone || '').toString().trim().replace(/\D/g, '');
          const rating = Math.min(5, Math.max(1, parseInt(body.rating, 10) || 1));
          const feedback = (body.feedback || '').toString().trim();

          if (!phone && !ticketId) {
            return sendJson(res, 400, { ok: false, error: 'Registered mobile number or Ticket ID is required.' });
          }
          if (!feedback) {
            return sendJson(res, 400, { ok: false, field: 'feedback', error: 'Feedback & experience overview is mandatory to complete checkout.' });
          }

          const regs = inMemoryEventRegistrations.filter(r => r.event_id === eventId);
          const matchedList = [];

          for (const reg of regs) {
            if (Array.isArray(reg.attendees)) {
              for (const att of reg.attendees) {
                const attPhone = (att.phone || reg.volunteer_phone || '').replace(/\D/g, '');
                const phoneMatch = phone && attPhone && (attPhone.slice(-10) === phone.slice(-10));
                const ticketMatch = ticketId && (att.ticket_id === ticketId);
                if (ticketMatch || phoneMatch) {
                  matchedList.push({ att, reg });
                }
              }
            }
          }

          if (matchedList.length === 0) {
            return sendJson(res, 404, { ok: false, error: 'No registration found matching this phone number or ticket ID for this event.' });
          }

          // If multiple companions share the same phone and no specific ticket_id was specified, prompt client to pick
          if (matchedList.length > 1 && !ticketId) {
            return sendJson(res, 200, {
              ok: true,
              requires_selection: true,
              message: 'Multiple attendees found registered under this mobile number. Please select the participant checking out.',
              attendees: matchedList.map(m => m.att)
            });
          }

          const target = ticketId
            ? (matchedList.find(m => m.att.ticket_id === ticketId) || matchedList[0])
            : matchedList[0];

          const matchedAttendee = target.att;
          const matchedReg = target.reg;

          if (!matchedAttendee.checked_in) {
            return sendJson(res, 403, {
              ok: false,
              error: 'Check-in required: You can only submit checkout after checking in at the event.'
            });
          }

          // Mark checked out
          matchedAttendee.checked_out = true;
          matchedAttendee.checked_out_at = new Date().toISOString();
          matchedAttendee.rating = rating;
          matchedAttendee.feedback = feedback;
          matchedReg.checked_out = true;
          matchedReg.checked_out_at = matchedReg.checked_out_at || matchedAttendee.checked_out_at;

          matchedReg.updated_at = new Date().toISOString();

          // Aggregate star ratings onto event object
          let totalRating = 0;
          let ratingCount = 0;
          regs.forEach(r => {
            (r.attendees || []).forEach(a => {
              if (a.rating) {
                totalRating += a.rating;
                ratingCount++;
              }
            });
          });
          currentEvent.average_rating = ratingCount > 0 ? Number((totalRating / ratingCount).toFixed(1)) : null;
          currentEvent.rating_count = ratingCount;
          currentEvent.updated_at = new Date().toISOString();

          if (!await syncEventsToStorage()) return storageFailure();

          return sendJson(res, 200, {
            ok: true,
            message: `Checkout completed successfully for ${matchedAttendee.name}. Thank you for your feedback!`,
            attendee: matchedAttendee,
            average_rating: currentEvent.show_average_rating ? currentEvent.average_rating : null,
            rating_count: currentEvent.show_average_rating ? currentEvent.rating_count : 0,
            show_average_rating: Boolean(currentEvent.show_average_rating)
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // GET /api/events/:id/certificates/lookup?phone=... or ?ticket_id=... (Participant Certificate Lookup & Eligibility)
    if (req.method === 'GET' && subAction === 'certificates' && subSubAction === 'lookup') {
      const rawPhone = (parsedUrl.query.phone || '').toString().trim();
      const phoneKey = normalizePhoneKey(rawPhone);
      const ticketId = (parsedUrl.query.ticket_id || '').toString().trim();

      if (!phoneKey && !ticketId) {
        return sendJson(res, 400, { ok: false, error: 'Registered mobile number or ticket ID is required.' });
      }

      await syncCertificateTemplatesFromStorage();
      const tmpl = inMemoryCertificateTemplates.find(t =>
        t.event_id === eventId && String(t.status || '').toUpperCase() === 'PUBLISHED'
      );

      if (!tmpl) {
        return sendJson(res, 404, {
          ok: false,
          error: 'Certificate has not been uploaded or published by the Master Admin for this event yet.'
        });
      }

      // Check registered attendee status using normalized E.164/national phone matching
      const regs = inMemoryEventRegistrations.filter(r => r.event_id === eventId);
      const matchedList = [];

      for (const reg of regs) {
        if (Array.isArray(reg.attendees)) {
          for (const att of reg.attendees) {
            const attRawPhone = att.phone || reg.volunteer_phone || '';
            const phoneMatch = Boolean(phoneKey && phonesMatchNormalized(phoneKey, attRawPhone));
            const ticketMatch = ticketId && (att.ticket_id === ticketId);
            if (ticketMatch || phoneMatch) {
              matchedList.push({ att, reg });
            }
          }
        }
      }

      if (matchedList.length === 0) {
        return sendJson(res, 404, { ok: false, error: 'No attendee registration found matching this mobile number or ticket ID.' });
      }

      // If multiple companions share phone and no ticket_id was specified
      if (matchedList.length > 1 && !ticketId) {
        return sendJson(res, 200, {
          ok: true,
          multiple: true,
          message: 'Multiple attendees found registered under this mobile number. Please select the participant.',
          attendees: matchedList.map(m => m.att),
          event: {
            id: currentEvent.id,
            title: currentEvent.title,
            start_date: currentEvent.start_date,
            district: currentEvent.district,
            venue: currentEvent.venue
          },
          template: tmpl
        });
      }

      const target = ticketId
        ? (matchedList.find(m => m.att.ticket_id === ticketId) || matchedList[0])
        : matchedList[0];

      const matchedAttendee = target.att;

      if (!matchedAttendee.checked_out) {
        return sendJson(res, 403, {
          ok: false,
          error: 'Certificate requires completion of event checkout and feedback first. Please complete checkout before checkout closes.'
        });
      }

      return sendJson(res, 200, {
        ok: true,
        eligible: true,
        attendee: matchedAttendee,
        event: {
          id: currentEvent.id,
          title: currentEvent.title,
          start_date: currentEvent.start_date,
          district: currentEvent.district,
          venue: currentEvent.venue
        },
        template: tmpl
      });
    }

    // POST /api/events/:id/report (Post-Event Completion Report Upload)
    if (req.method === 'POST' && subAction === 'report') {
      const authUser = await getAuthUser(req);
      const access = getUserEventAccess(authUser, currentEvent);
      if (!access.isOrganiser) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Only appointed event organisers or master admins can submit reports.' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          const photos = Array.isArray(body.photos) ? body.photos.filter(Boolean) : [];
          const overview = (body.overview || '').trim();

          if (!overview) {
            return sendJson(res, 400, { ok: false, error: 'Event narrative overview is required.' });
          }

          const isDistrictScopedReport = currentEvent.event_scope === 'statewide' && !access.isFullAccess;
          let targetDistrict = null;
          if (isDistrictScopedReport) {
            const requestedDist = String(body.district || '').trim();
            const assigned = access.assignedDistricts || [];
            if (requestedDist) {
              targetDistrict = assigned.find(d => d.toLowerCase() === requestedDist.toLowerCase());
              if (!targetDistrict) {
                return sendJson(res, 403, { ok: false, error: 'Access denied: You can only submit a report for your assigned district(s).' });
              }
            } else {
              targetDistrict = assigned[0];
            }
          }

          // Count checked in / checked out attendees
          let regs = inMemoryEventRegistrations.filter(r => r.event_id === eventId);
          if (targetDistrict) {
            regs = regs.filter(r => String(r.attending_district || r.district || '').trim().toLowerCase() === targetDistrict.toLowerCase());
          }
          let checkedInCount = 0;
          let checkedOutCount = 0;
          let totalCount = 0;
          const attendeeRoster = [];

          regs.forEach(r => {
            if (Array.isArray(r.attendees)) {
              r.attendees.forEach(a => {
                totalCount++;
                if (a.checked_in) checkedInCount++;
                if (a.checked_out) checkedOutCount++;
                attendeeRoster.push({
                  name: a.name,
                  phone: a.phone,
                  checked_in: Boolean(a.checked_in),
                  checked_out: Boolean(a.checked_out),
                  rating: a.rating || null,
                  feedback: a.feedback || null
                });
              });
            }
          });

          const reportData = {
            overview,
            district: targetDistrict || undefined,
            photos: photos.slice(0, 4),
            pdf_base64: body.pdf_base64 || null,
            submitted_by: authUser ? (authUser.full_name || authUser.username) : 'Event Organiser',
            submitted_at: new Date().toISOString(),
            metrics: {
              total_registered: totalCount,
              checked_in: checkedInCount,
              checked_out: checkedOutCount
            },
            attendees: attendeeRoster
          };

          if (targetDistrict) {
            if (!currentEvent.district_reports || typeof currentEvent.district_reports !== 'object') {
              currentEvent.district_reports = {};
            }
            currentEvent.district_reports[targetDistrict] = reportData;
          } else {
            currentEvent.completion_report = reportData;
            currentEvent.status = 'Completed';
          }
          currentEvent.updated_at = new Date().toISOString();
          if (!await syncEventsToStorage()) return storageFailure();

          return sendJson(res, 200, {
            ok: true,
            message: targetDistrict
              ? `District report for ${targetDistrict} saved successfully!`
              : 'Event completion report saved successfully!',
            report: reportData
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // GET /api/events/:id/report (Retrieve Event Completion Report)
    if (req.method === 'GET' && subAction === 'report') {
      return sendJson(res, 200, {
        ok: true,
        report: currentEvent.completion_report || null,
        district_reports: currentEvent.district_reports || {},
        event: {
          id: currentEvent.id,
          title: currentEvent.title,
          start_date: currentEvent.start_date,
          district: currentEvent.district,
          event_scope: currentEvent.event_scope || 'district'
        }
      });
    }

    // GET /api/events/:id/participants (Admin & Organiser Roster of Registered Volunteers)
    if (req.method === 'GET' && subAction === 'participants') {
      const authUser = await getAuthUser(req);
      const authHeader = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const isScannerToken = authHeader.startsWith(`sc_${eventId}_`);
      const access = getUserEventAccess(authUser, currentEvent);
      if (!isScannerToken && !access.isOrganiser) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin, appointed organiser, or scanner permissions required to view registered roster' });
      }

      let { regs: participants, count: totalAttendees, checkedInCount } = computeEventHeadcount(eventId);
      if (!isScannerToken && !access.isFullAccess && currentEvent.event_scope === 'statewide') {
        const allowedSet = new Set((access.assignedDistricts || []).map(d => d.toLowerCase()));
        participants = participants.filter(r => allowedSet.has(String(r.attending_district || r.district || '').trim().toLowerCase()));
        totalAttendees = 0;
        checkedInCount = 0;
        participants.forEach(r => {
          if (Array.isArray(r.attendees) && r.attendees.length > 0) {
            totalAttendees += r.attendees.length;
            r.attendees.forEach(a => {
              if (a && a.checked_in) checkedInCount += 1;
            });
          } else {
            totalAttendees += 1;
            if (r.status === 'ATTENDED' || r.checked_in) checkedInCount += 1;
          }
        });
      }
      return sendJson(res, 200, {
        ok: true,
        event_id: eventId,
        event_title: currentEvent.title,
        assigned_districts: access.assignedDistricts,
        participants,
        total: participants.length,
        total_attendees: totalAttendees,
        checked_in_count: checkedInCount
      });
    }

    // POST /api/events/:id/participants/bulk-checkin (Master Admin Bulk Check-In All Pending)
    if (req.method === 'POST' && subAction === 'participants' && subSubAction === 'bulk-checkin') {
      const authUser = await getAuthUser(req);
      if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin role required for bulk check-in.' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = bodyStr ? JSON.parse(bodyStr) : {};
          await syncEventsFromStorage({ bypassCache: true });

          const targetRegIds = Array.isArray(body.reg_ids) ? new Set(body.reg_ids) : null;
          const nowIso = new Date().toISOString();
          let updatedAttendees = 0;

          inMemoryEventRegistrations.forEach(reg => {
            if (reg.event_id !== eventId) return;
            if (targetRegIds && !targetRegIds.has(reg.id)) return;
            if (!Array.isArray(reg.attendees) || reg.attendees.length === 0) {
              reg.attendees = [{
                ticket_id: `tkt-${reg.id}`,
                name: reg.volunteer_name,
                phone: reg.volunteer_phone,
                email: reg.volunteer_email,
                participant_category: reg.participant_category || '',
                is_primary: true,
                checked_in: Boolean(reg.checked_in || reg.status === 'ATTENDED'),
                checked_out: Boolean(reg.checked_out)
              }];
            }
            let regModified = false;
            reg.attendees.forEach(att => {
              if (!att.checked_in) {
                att.checked_in = true;
                att.checked_in_at = nowIso;
                updatedAttendees += 1;
                regModified = true;
              }
            });
            if (regModified) {
              reg.checked_in = true;
              reg.checked_in_at = reg.checked_in_at || nowIso;
              reg.status = 'ATTENDED';
              reg.updated_at = nowIso;
            }
          });

          const hc = computeEventHeadcount(eventId);
          currentEvent.registered_count = hc.count;
          currentEvent.checked_in_count = hc.checkedInCount;
          currentEvent.updated_at = nowIso;
          if (!await syncEventsToStorage()) return storageFailure();

          return sendJson(res, 200, {
            ok: true,
            updated_count: updatedAttendees,
            checked_in_count: hc.checkedInCount,
            message: updatedAttendees > 0
              ? `Checked in ${updatedAttendees} pending participant(s).`
              : 'All selected participants are already checked in.'
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // POST /api/events/:id/participants (Master Admin Create Participant Manually)
    if (req.method === 'POST' && subAction === 'participants' && !subSubAction) {
      const authUser = await getAuthUser(req);
      if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin role required to add participants.' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = bodyStr ? JSON.parse(bodyStr) : {};
          await syncEventsFromStorage({ bypassCache: true });

          const rawName = (body.name || '').trim();
          const rawEmail = (body.email || '').trim();
          const rawPhone = (body.phone || '').trim();
          const rawDistrict = (body.district || '').trim();
          const rawEmergencyPhone = (body.emergency_phone || '').trim();
          const rawAddress = (body.address || '').trim();
          const rawCategory = (body.participant_category ?? body.category ?? '').toString().trim();

          const regValidation = validateRegistrationInput({
            name: rawName,
            email: rawEmail,
            phone: rawPhone,
            district: rawDistrict,
            emergency_phone: rawEmergencyPhone,
            address: rawAddress,
            participant_category: rawCategory,
            extra_members: body.extra_members
          });
          if (!regValidation.ok) {
            return sendJson(res, 400, {
              ok: false,
              error: regValidation.error,
              field: regValidation.field,
              fieldErrors: regValidation.fieldErrors
            });
          }

          let volunteerDistrict = rawDistrict;
          let volunteerVenue = currentEvent.venue || '';
          if (currentEvent.event_scope === 'statewide' && Array.isArray(currentEvent.district_configs) && currentEvent.district_configs.length > 0) {
            const matchingConfigs = currentEvent.district_configs.filter(
              dc => String(dc.district || '').trim().toLowerCase() === rawDistrict.toLowerCase()
            );
            if (matchingConfigs.length === 0) {
              const uniqueDistricts = [...new Set(currentEvent.district_configs.map(dc => dc.district))];
              return sendJson(res, 400, {
                ok: false,
                field: 'district',
                error: `Please select a participating district (${uniqueDistricts.join(', ')}).`
              });
            }
            volunteerDistrict = matchingConfigs[0].district;
            const rawVenue = String(body.venue || '').trim();
            if (matchingConfigs.length === 1) {
              volunteerVenue = matchingConfigs[0].venue;
            } else {
              const matchedVenueCfg = rawVenue
                ? matchingConfigs.find(dc => String(dc.venue || '').trim().toLowerCase() === rawVenue.toLowerCase())
                : null;
              if (!matchedVenueCfg) {
                return sendJson(res, 400, {
                  ok: false,
                  field: 'venue',
                  error: `Please select a venue for ${volunteerDistrict} (${matchingConfigs.map(dc => dc.venue).join(', ')}).`
                });
              }
              volunteerVenue = matchedVenueCfg.venue;
            }
          }

          const cleanPhone = normalizeIndianMobile(rawPhone).normalized;
          const cleanEmail = rawEmail.toLowerCase();
          const alreadyRegistered = inMemoryEventRegistrations.some(r =>
            r.event_id === eventId && (
              (cleanEmail && r.volunteer_email && r.volunteer_email.toLowerCase() === cleanEmail) ||
              (cleanPhone && r.volunteer_phone && r.volunteer_phone.replace(/\D/g, '').slice(-10) === cleanPhone)
            )
          );
          if (alreadyRegistered) {
            return sendJson(res, 409, { ok: false, error: 'A participant with this email or mobile number is already registered for this event.' });
          }

          const participantCategory = normalizeParticipantCategory(rawCategory) || '';
          const emergencyPhone = rawEmergencyPhone ? normalizeIndianMobile(rawEmergencyPhone).normalized : '';
          const rawExtra = Array.isArray(body.extra_members) ? body.extra_members : [];
          const validExtra = rawExtra
            .filter(m => m && typeof m.name === 'string' && m.name.trim().length > 0)
            .map(m => ({
              name: m.name.trim(),
              phone: normalizeIndianMobile(m.phone || cleanPhone).normalized || cleanPhone,
              email: (m.email || '').trim(),
              participant_category: normalizeParticipantCategory(m.category ?? m.participant_category ?? '') || participantCategory || ''
            }));

          const totalNewParticipants = 1 + validExtra.length;
          const { count: currentHeadcount } = computeEventHeadcount(eventId);
          const cap = parseEventCapacity(currentEvent.capacity);
          if (cap > 0 && (currentHeadcount + totalNewParticipants) > cap) {
            return sendJson(res, 400, {
              ok: false,
              error: `Capacity limit (${cap}) would be exceeded. Remaining spots: ${Math.max(0, cap - currentHeadcount)}.`
            });
          }

          const timestamp = Date.now();
          const attendees = [
            {
              ticket_id: `tkt-${eventId.slice(-4)}-${timestamp}-0`,
              name: rawName,
              phone: cleanPhone,
              email: rawEmail,
              emergency_phone: emergencyPhone,
              participant_category: participantCategory,
              is_primary: true,
              checked_in: false,
              checked_out: false
            }
          ];
          validExtra.forEach((m, idx) => {
            attendees.push({
              ticket_id: `tkt-${eventId.slice(-4)}-${timestamp}-${idx + 1}`,
              name: m.name,
              phone: m.phone,
              email: m.email || '',
              emergency_phone: emergencyPhone,
              participant_category: m.participant_category || '',
              is_primary: false,
              checked_in: false,
              checked_out: false
            });
          });

          const registration = {
            id: `reg-${timestamp}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`,
            event_id: eventId,
            user_id: null,
            is_temporary: true,
            volunteer_name: rawName,
            volunteer_email: rawEmail,
            volunteer_phone: cleanPhone,
            emergency_phone: emergencyPhone,
            address: rawAddress,
            district: volunteerDistrict,
            venue: volunteerVenue,
            participant_category: participantCategory,
            wing: currentEvent.wing || '',
            attendees,
            registered_count: attendees.length,
            status: 'REGISTERED',
            registered_at: new Date().toISOString()
          };

          inMemoryEventRegistrations.push(registration);
          const hc = computeEventHeadcount(eventId);
          currentEvent.registered_count = hc.count;
          currentEvent.checked_in_count = hc.checkedInCount;
          currentEvent.updated_at = new Date().toISOString();
          if (!await syncEventsToStorage()) return storageFailure();

          if (body.send_email !== false) {
            const portalBase = siteUrl();
            notify({
              to: rawEmail,
              toName: rawName,
              kind: 'event_tickets',
              ...mailTemplates.eventTicketsConfirmation({
                primary_name: rawName,
                event_title: currentEvent.title,
                event_date: currentEvent.start_date,
                event_time: formatEventTimeRange(currentEvent),
                venue: volunteerVenue || currentEvent.venue,
                district: volunteerDistrict,
                attendees,
                is_temporary: true,
                event_id: currentEvent.id,
                portal_base_url: portalBase
              })
            });
          }

          return sendJson(res, 201, {
            ok: true,
            registration,
            message: 'Participant added successfully.'
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // PATCH /api/events/:id/participants/:regId/attendance (Master Admin Check-In / Check-Out toggle)
    if (req.method === 'PATCH' && subAction === 'participants' && subSubAction && segments[3] === 'attendance') {
      const authUser = await getAuthUser(req);
      if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin role required to edit check-in or check-out status.' });
      }
      const regId = decodeURIComponent(subSubAction);

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = bodyStr ? JSON.parse(bodyStr) : {};
          await syncEventsFromStorage({ bypassCache: true });

          const reg = inMemoryEventRegistrations.find(r => r.event_id === eventId && r.id === regId);
          if (!reg) {
            return sendJson(res, 404, { ok: false, error: 'Participant registration not found.' });
          }

          const nowIso = new Date().toISOString();
          if (!Array.isArray(reg.attendees) || reg.attendees.length === 0) {
            reg.attendees = [{
              ticket_id: `tkt-${reg.id}`,
              name: reg.volunteer_name,
              phone: reg.volunteer_phone,
              email: reg.volunteer_email,
              participant_category: reg.participant_category || '',
              is_primary: true,
              checked_in: Boolean(reg.checked_in || reg.status === 'ATTENDED'),
              checked_out: Boolean(reg.checked_out)
            }];
          }

          const targetTicketId = String(body.ticket_id || '').trim();
          const targets = targetTicketId
            ? reg.attendees.filter(a => a.ticket_id === targetTicketId)
            : reg.attendees;
          if (targetTicketId && targets.length === 0) {
            return sendJson(res, 404, { ok: false, error: 'Attendee ticket not found.' });
          }

          targets.forEach(att => {
            if (typeof body.checked_in === 'boolean') {
              att.checked_in = body.checked_in;
              att.checked_in_at = body.checked_in ? (att.checked_in_at || nowIso) : null;
              if (!body.checked_in) {
                att.checked_out = false;
                att.checked_out_at = null;
              }
            }
            if (typeof body.checked_out === 'boolean') {
              att.checked_out = body.checked_out;
              att.checked_out_at = body.checked_out ? (att.checked_out_at || nowIso) : null;
              if (body.checked_out && !att.checked_in) {
                att.checked_in = true;
                att.checked_in_at = att.checked_in_at || nowIso;
              }
            }
          });

          const anyIn = reg.attendees.some(a => a.checked_in);
          const anyOut = reg.attendees.some(a => a.checked_out);
          reg.checked_in = anyIn;
          reg.checked_in_at = anyIn ? (reg.checked_in_at || nowIso) : null;
          reg.checked_out = anyOut;
          reg.checked_out_at = anyOut ? (reg.checked_out_at || nowIso) : null;
          reg.status = anyIn ? 'ATTENDED' : 'REGISTERED';
          reg.updated_at = nowIso;

          const hc = computeEventHeadcount(eventId);
          currentEvent.registered_count = hc.count;
          currentEvent.checked_in_count = hc.checkedInCount;
          currentEvent.updated_at = nowIso;
          if (!await syncEventsToStorage()) return storageFailure();

          return sendJson(res, 200, { ok: true, registration: reg });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // PUT /api/events/:id/participants/:regId (Master Admin Update Participant & Check-In/Out)
    if (req.method === 'PUT' && subAction === 'participants' && subSubAction && !segments[3]) {
      const authUser = await getAuthUser(req);
      if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin role required to edit participants.' });
      }
      const regId = decodeURIComponent(subSubAction);

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = bodyStr ? JSON.parse(bodyStr) : {};
          await syncEventsFromStorage({ bypassCache: true });

          const regIdx = inMemoryEventRegistrations.findIndex(r => r.event_id === eventId && r.id === regId);
          if (regIdx === -1) {
            return sendJson(res, 404, { ok: false, error: 'Participant registration not found.' });
          }
          const existingReg = inMemoryEventRegistrations[regIdx];

          const rawName = (body.name !== undefined ? body.name : existingReg.volunteer_name || '').trim();
          const rawEmail = (body.email !== undefined ? body.email : existingReg.volunteer_email || '').trim();
          const rawPhone = (body.phone !== undefined ? body.phone : existingReg.volunteer_phone || '').trim();
          const rawDistrict = (body.district !== undefined ? body.district : existingReg.district || '').trim();
          const rawEmergencyPhone = (body.emergency_phone !== undefined ? body.emergency_phone : existingReg.emergency_phone || '').trim();
          const rawAddress = (body.address !== undefined ? body.address : existingReg.address || '').trim();
          const rawCategory = (body.participant_category ?? body.category ?? existingReg.participant_category ?? '').toString().trim();

          const regValidation = validateRegistrationInput({
            name: rawName,
            email: rawEmail,
            phone: rawPhone,
            district: rawDistrict,
            emergency_phone: rawEmergencyPhone,
            address: rawAddress,
            participant_category: rawCategory,
            extra_members: body.extra_members
          });
          if (!regValidation.ok) {
            return sendJson(res, 400, {
              ok: false,
              error: regValidation.error,
              field: regValidation.field,
              fieldErrors: regValidation.fieldErrors
            });
          }

          let volunteerDistrict = rawDistrict;
          let volunteerVenue = body.venue !== undefined ? String(body.venue || '').trim() : (existingReg.venue || currentEvent.venue || '');
          if (currentEvent.event_scope === 'statewide' && Array.isArray(currentEvent.district_configs) && currentEvent.district_configs.length > 0) {
            const matchingConfigs = currentEvent.district_configs.filter(
              dc => String(dc.district || '').trim().toLowerCase() === rawDistrict.toLowerCase()
            );
            if (matchingConfigs.length === 0) {
              const uniqueDistricts = [...new Set(currentEvent.district_configs.map(dc => dc.district))];
              return sendJson(res, 400, {
                ok: false,
                field: 'district',
                error: `Please select a participating district (${uniqueDistricts.join(', ')}).`
              });
            }
            volunteerDistrict = matchingConfigs[0].district;
            if (matchingConfigs.length === 1) {
              volunteerVenue = matchingConfigs[0].venue;
            } else {
              const matchedVenueCfg = volunteerVenue
                ? matchingConfigs.find(dc => String(dc.venue || '').trim().toLowerCase() === volunteerVenue.toLowerCase())
                : null;
              if (!matchedVenueCfg) {
                return sendJson(res, 400, {
                  ok: false,
                  field: 'venue',
                  error: `Please select a venue for ${volunteerDistrict} (${matchingConfigs.map(dc => dc.venue).join(', ')}).`
                });
              }
              volunteerVenue = matchedVenueCfg.venue;
            }
          }

          const cleanPhone = normalizeIndianMobile(rawPhone).normalized;
          const cleanEmail = rawEmail.toLowerCase();
          const duplicateOther = inMemoryEventRegistrations.some((r, idx) =>
            idx !== regIdx &&
            r.event_id === eventId && (
              (cleanEmail && r.volunteer_email && r.volunteer_email.toLowerCase() === cleanEmail) ||
              (cleanPhone && r.volunteer_phone && r.volunteer_phone.replace(/\D/g, '').slice(-10) === cleanPhone)
            )
          );
          if (duplicateOther) {
            return sendJson(res, 409, { ok: false, error: 'Another participant already uses this email or mobile number in this event.' });
          }

          const participantCategory = normalizeParticipantCategory(rawCategory) || '';
          const emergencyPhone = rawEmergencyPhone ? normalizeIndianMobile(rawEmergencyPhone).normalized : '';
          const nowIso = new Date().toISOString();

          const existingAttendees = Array.isArray(existingReg.attendees) ? existingReg.attendees : [];
          const existingPrimary = existingAttendees.find(a => a.is_primary) || existingAttendees[0] || {};
          const primaryCheckedIn = typeof body.primary_checked_in === 'boolean'
            ? body.primary_checked_in
            : Boolean(existingPrimary.checked_in ?? existingReg.checked_in);
          const primaryCheckedOut = primaryCheckedIn
            ? (typeof body.primary_checked_out === 'boolean' ? body.primary_checked_out : Boolean(existingPrimary.checked_out ?? existingReg.checked_out))
            : false;

          const nextAttendees = [
            {
              ...existingPrimary,
              ticket_id: existingPrimary.ticket_id || `tkt-${existingReg.id}-0`,
              name: rawName,
              phone: cleanPhone,
              email: rawEmail,
              emergency_phone: emergencyPhone,
              participant_category: participantCategory,
              is_primary: true,
              checked_in: primaryCheckedIn,
              checked_in_at: primaryCheckedIn ? (existingPrimary.checked_in_at || nowIso) : null,
              checked_out: primaryCheckedOut,
              checked_out_at: primaryCheckedOut ? (existingPrimary.checked_out_at || nowIso) : null
            }
          ];

          if (Array.isArray(body.extra_members)) {
            const existingCompanions = existingAttendees.filter(a => !a.is_primary);
            body.extra_members
              .filter(m => m && typeof m.name === 'string' && m.name.trim().length > 0)
              .forEach((m, idx) => {
                const prev = (m.ticket_id && existingCompanions.find(c => c.ticket_id === m.ticket_id)) || existingCompanions[idx] || {};
                const cIn = typeof m.checked_in === 'boolean' ? m.checked_in : Boolean(prev.checked_in);
                const cOut = cIn ? (typeof m.checked_out === 'boolean' ? m.checked_out : Boolean(prev.checked_out)) : false;
                nextAttendees.push({
                  ...prev,
                  ticket_id: prev.ticket_id || m.ticket_id || `tkt-${eventId.slice(-4)}-${Date.now()}-${idx + 1}`,
                  name: m.name.trim(),
                  phone: normalizeIndianMobile(m.phone || cleanPhone).normalized || cleanPhone,
                  email: (m.email || '').trim(),
                  emergency_phone: emergencyPhone,
                  participant_category: normalizeParticipantCategory(m.category ?? m.participant_category ?? '') || participantCategory || '',
                  is_primary: false,
                  checked_in: cIn,
                  checked_in_at: cIn ? (prev.checked_in_at || nowIso) : null,
                  checked_out: cOut,
                  checked_out_at: cOut ? (prev.checked_out_at || nowIso) : null
                });
              });
          } else {
            existingAttendees.filter(a => !a.is_primary).forEach(c => nextAttendees.push(c));
          }

          const anyIn = nextAttendees.some(a => a.checked_in);
          const anyOut = nextAttendees.some(a => a.checked_out);
          const updatedReg = {
            ...existingReg,
            volunteer_name: rawName,
            volunteer_email: rawEmail,
            volunteer_phone: cleanPhone,
            emergency_phone: emergencyPhone,
            address: rawAddress,
            district: volunteerDistrict,
            venue: volunteerVenue,
            participant_category: participantCategory,
            attendees: nextAttendees,
            registered_count: nextAttendees.length,
            checked_in: anyIn,
            checked_in_at: anyIn ? (existingReg.checked_in_at || nowIso) : null,
            checked_out: anyOut,
            checked_out_at: anyOut ? (existingReg.checked_out_at || nowIso) : null,
            status: anyIn ? 'ATTENDED' : 'REGISTERED',
            updated_at: nowIso
          };

          inMemoryEventRegistrations[regIdx] = updatedReg;
          const hc = computeEventHeadcount(eventId);
          currentEvent.registered_count = hc.count;
          currentEvent.checked_in_count = hc.checkedInCount;
          currentEvent.updated_at = nowIso;
          if (!await syncEventsToStorage()) return storageFailure();

          if (body.send_email === true) {
            const portalBase = siteUrl();
            notify({
              to: rawEmail,
              toName: rawName,
              kind: 'event_tickets',
              ...mailTemplates.eventTicketsConfirmation({
                primary_name: rawName,
                event_title: currentEvent.title,
                event_date: currentEvent.start_date,
                event_time: formatEventTimeRange(currentEvent),
                venue: volunteerVenue || currentEvent.venue,
                district: volunteerDistrict,
                attendees: nextAttendees,
                is_temporary: Boolean(updatedReg.is_temporary),
                event_id: currentEvent.id,
                portal_base_url: portalBase
              })
            });
          }

          return sendJson(res, 200, { ok: true, registration: updatedReg });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // DELETE /api/events/:id/participants/:regId (Master Admin Delete Participant)
    if (req.method === 'DELETE' && subAction === 'participants' && subSubAction && !segments[3]) {
      const authUser = await getAuthUser(req);
      if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin role required to delete participants.' });
      }
      const regId = decodeURIComponent(subSubAction);
      await syncEventsFromStorage({ bypassCache: true });

      const regIdx = inMemoryEventRegistrations.findIndex(r => r.event_id === eventId && r.id === regId);
      if (regIdx === -1) {
        return sendJson(res, 404, { ok: false, error: 'Participant registration not found.' });
      }
      inMemoryEventRegistrations.splice(regIdx, 1);

      const hc = computeEventHeadcount(eventId);
      currentEvent.registered_count = hc.count;
      currentEvent.checked_in_count = hc.checkedInCount;
      currentEvent.updated_at = new Date().toISOString();
      if (!await syncEventsToStorage()) return storageFailure();

      return sendJson(res, 200, { ok: true, message: 'Participant registration deleted.' });
    }

    // GET /api/events/:id/pass-lookup?phone=... or ?ticket_id=... (Show QR passes if already registered)
    if (req.method === 'GET' && subAction === 'pass-lookup') {
      const ticketIdQuery = (parsedUrl.query.ticket_id || '').toString().trim();
      const rawPhone = (parsedUrl.query.phone || '').toString().trim().replace(/\D/g, '');
      const cleanPhone = rawPhone.slice(-10);
      if (!ticketIdQuery && (!cleanPhone || cleanPhone.length < 7)) {
        return sendJson(res, 400, { ok: false, error: 'Please enter a valid registered mobile phone number or ticket ID.' });
      }

      const regs = inMemoryEventRegistrations.filter(r => r.event_id === eventId);
      const matchedReg = regs.find(r => {
        if (ticketIdQuery && Array.isArray(r.attendees)) {
          if (r.attendees.some(a => a.ticket_id === ticketIdQuery)) return true;
        }
        if (cleanPhone && cleanPhone.length >= 7) {
          const regPhone = String(r.volunteer_phone || '').replace(/\D/g, '').slice(-10);
          if (regPhone && regPhone === cleanPhone) return true;
          if (Array.isArray(r.attendees)) {
            return r.attendees.some(a => String(a.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone);
          }
        }
        return false;
      });

      if (!matchedReg) {
        return sendJson(res, 404, {
          ok: false,
          error: 'No registration found for this mobile number in this event.'
        });
      }

      const fullAttendees = Array.isArray(matchedReg.attendees) && matchedReg.attendees.length > 0
        ? matchedReg.attendees
        : [{
          ticket_id: `tkt-${matchedReg.id}`,
          name: matchedReg.volunteer_name,
          phone: matchedReg.volunteer_phone,
          email: matchedReg.volunteer_email,
          participant_category: matchedReg.participant_category || '',
          is_primary: true,
          checked_in: Boolean(matchedReg.checked_in || matchedReg.status === 'ATTENDED')
        }];

      // If a specific companion's ticket_id or distinct companion mobile was looked up, expose ONLY their own pass & details
      let scopedAttendees = fullAttendees;
      if (ticketIdQuery) {
        const ticketMatchAtt = fullAttendees.find(a => a.ticket_id === ticketIdQuery);
        if (ticketMatchAtt && !ticketMatchAtt.is_primary) {
          scopedAttendees = [ticketMatchAtt];
        }
      } else if (cleanPhone && cleanPhone.length >= 7) {
        const regPhone = String(matchedReg.volunteer_phone || '').replace(/\D/g, '').slice(-10);
        if (regPhone !== cleanPhone) {
          const companionMatches = fullAttendees.filter(a => String(a.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone);
          if (companionMatches.length > 0) {
            scopedAttendees = companionMatches;
          }
        }
      }

      return sendJson(res, 200, {
        ok: true,
        registration: scopedAttendees.length === fullAttendees.length
          ? matchedReg
          : {
            id: matchedReg.id,
            event_id: matchedReg.event_id,
            volunteer_name: scopedAttendees[0]?.name || matchedReg.volunteer_name,
            district: matchedReg.district
          },
        attendees: scopedAttendees,
        event: {
          id: currentEvent.id,
          title: currentEvent.title,
          start_date: currentEvent.start_date,
          start_time: currentEvent.start_time,
          end_time: currentEvent.end_time,
          venue: currentEvent.venue,
          district: currentEvent.district
        }
      });
    }

    // PATCH /api/events/:id/status (Lifecycle transition - Master Admin or Organiser)
    if (req.method === 'PATCH' && subAction === 'status') {
      const authUser = await getAuthUser(req);
      if (!isEventOrganiser(authUser, currentEvent)) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin or Organiser role required to update event status' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          if (!body.status || !EVENT_STATUSES.includes(body.status)) {
            return sendJson(res, 400, {
              ok: false,
              error: `Invalid status. Must be one of: ${EVENT_STATUSES.join(', ')}`
            });
          }

          currentEvent.status = body.status;
          currentEvent.updated_at = new Date().toISOString();
          if (!await syncEventsToStorage()) return storageFailure();

          return sendJson(res, 200, { ok: true, event: currentEvent });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // POST /api/events/:id/register (Volunteer registration - Authenticated or Temporary Visitor with Extra Members)
    if (req.method === 'POST' && (subAction === 'register' || subAction === 'register-public')) {
      const authUser = await getAuthUser(req);

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = bodyStr ? JSON.parse(bodyStr) : {};

          // Check if event is open for registration
          const currentStatus = resolveEventStatus(currentEvent);
          if (currentStatus !== 'Published' && currentStatus !== 'Ongoing') {
            return sendJson(res, 400, {
              ok: false,
              error: `Registration is closed for this event (current status: ${currentStatus})`
            });
          }

          // Fresh sync before checking capacity & deduplicating
          await syncEventsFromStorage({ bypassCache: true });

          // Resolve primary registrant details
          const isTemporary = !authUser;
          const volunteerId = authUser ? authUser.id : null;
          const rawName = (body.name || (authUser && (authUser.full_name || authUser.username)) || '').trim();
          const rawEmail = (body.email || (authUser && authUser.email) || '').trim();
          const rawPhone = (body.phone || (authUser && authUser.phone) || '').trim();
          const rawDistrict = (body.district || (authUser && authUser.district_name) || '').trim();
          const rawEmergencyPhone = (body.emergency_phone || '').trim();
          const rawAddress = (body.address || (authUser && authUser.address) || '').trim();
          const rawParticipantCategory = (body.participant_category ?? body.category ?? '').toString().trim();
          const volunteerWing = (authUser && authUser.wing_name) || currentEvent.wing || '';

          const regValidation = validateRegistrationInput({
            name: rawName,
            email: rawEmail,
            phone: rawPhone,
            district: rawDistrict,
            emergency_phone: rawEmergencyPhone,
            address: rawAddress,
            participant_category: rawParticipantCategory,
            extra_members: body.extra_members
          });
          if (!regValidation.ok) {
            return sendJson(res, 400, {
              ok: false,
              error: regValidation.error,
              field: regValidation.field,
              fieldErrors: regValidation.fieldErrors
            });
          }

          const volunteerName = rawName;
          const volunteerEmail = rawEmail;
          const cleanPhone = normalizeIndianMobile(rawPhone).normalized;
          const volunteerPhone = cleanPhone;
          let volunteerDistrict = rawDistrict;
          let attendingDistrict = String(body.attending_district || rawDistrict || '').trim();
          let volunteerVenue = currentEvent.venue || '';
          if (currentEvent.event_scope === 'statewide' && Array.isArray(currentEvent.district_configs) && currentEvent.district_configs.length > 0) {
            const matchingConfigs = currentEvent.district_configs.filter(
              dc => String(dc.district || '').trim().toLowerCase() === attendingDistrict.toLowerCase()
            );
            if (matchingConfigs.length === 0) {
              const uniqueDistricts = [...new Set(currentEvent.district_configs.map(dc => dc.district))];
              return sendJson(res, 400, {
                ok: false,
                field: 'attending_district',
                error: `Please select a participating district (${uniqueDistricts.join(', ')}).`
              });
            }
            attendingDistrict = matchingConfigs[0].district;
            if (!volunteerDistrict) volunteerDistrict = attendingDistrict;
            const rawVenue = String(body.venue || '').trim();
            if (matchingConfigs.length === 1) {
              if (rawVenue && rawVenue.toLowerCase() !== matchingConfigs[0].venue.toLowerCase()) {
                return sendJson(res, 400, {
                  ok: false,
                  field: 'venue',
                  error: `Invalid venue for ${attendingDistrict}. Expected "${matchingConfigs[0].venue}".`
                });
              }
              volunteerVenue = matchingConfigs[0].venue;
            } else {
              const matchedVenueCfg = rawVenue
                ? matchingConfigs.find(dc => String(dc.venue || '').trim().toLowerCase() === rawVenue.toLowerCase())
                : null;
              if (!matchedVenueCfg) {
                return sendJson(res, 400, {
                  ok: false,
                  field: 'venue',
                  error: `Please select a venue for ${attendingDistrict} (${matchingConfigs.map(dc => dc.venue).join(', ')}).`
                });
              }
              volunteerVenue = matchedVenueCfg.venue;
            }
          }
          const emergencyPhone = rawEmergencyPhone ? normalizeIndianMobile(rawEmergencyPhone).normalized : '';
          const volunteerAddress = rawAddress;
          const participantCategory = normalizeParticipantCategory(rawParticipantCategory) || '';
          const cleanEmail = volunteerEmail.toLowerCase();

          const alreadyRegistered = inMemoryEventRegistrations.some(r =>
            r.event_id === eventId && (
              (volunteerId && r.user_id && r.user_id === volunteerId) ||
              (cleanEmail && r.volunteer_email && r.volunteer_email.toLowerCase() === cleanEmail) ||
              (cleanPhone && r.volunteer_phone && r.volunteer_phone.replace(/\D/g, '').slice(-10) === cleanPhone)
            )
          );

          if (alreadyRegistered) {
            return sendJson(res, 409, {
              ok: false,
              error: 'You are already registered for this event.',
              is_registered: true
            });
          }

          // Extra Members resolution
          const rawExtra = Array.isArray(body.extra_members) ? body.extra_members : [];
          const validExtra = rawExtra
            .filter(m => m && typeof m.name === 'string' && m.name.trim().length > 0)
            .map(m => ({
              name: m.name.trim(),
              phone: normalizeIndianMobile(m.phone || volunteerPhone).normalized || volunteerPhone,
              email: (m.email || '').trim(),
              participant_category: normalizeParticipantCategory(m.category ?? m.participant_category ?? '') || participantCategory || ''
            }));

          const totalNewParticipants = 1 + validExtra.length;

          // Capacity Check (0 or null = unlimited)
          const regs = inMemoryEventRegistrations.filter(r => r.event_id === eventId);
          let currentHeadcount = 0;
          regs.forEach(r => {
            currentHeadcount += (Array.isArray(r.attendees) && r.attendees.length > 0) ? r.attendees.length : 1;
          });

          const cap = parseEventCapacity(currentEvent.capacity);
          if (cap > 0 && (currentHeadcount + totalNewParticipants) > cap) {
            return sendJson(res, 400, {
              ok: false,
              error: `Event capacity limit reached. Remaining spots: ${Math.max(0, cap - currentHeadcount)}.`
            });
          }

          // Build Attendees List with Unique Ticket Codes
          const timestamp = Date.now();
          const attendees = [
            {
              ticket_id: `tkt-${eventId.slice(-4)}-${timestamp}-0`,
              name: volunteerName,
              phone: volunteerPhone,
              email: volunteerEmail,
              emergency_phone: emergencyPhone,
              participant_category: participantCategory,
              is_primary: true,
              checked_in: false,
              checked_out: false
            }
          ];

          validExtra.forEach((m, idx) => {
            attendees.push({
              ticket_id: `tkt-${eventId.slice(-4)}-${timestamp}-${idx + 1}`,
              name: m.name,
              phone: m.phone,
              email: m.email || '',
              emergency_phone: emergencyPhone,
              participant_category: m.participant_category || '',
              is_primary: false,
              checked_in: false,
              checked_out: false
            });
          });

          // Create registration record
          const registration = {
            id: `reg-${timestamp}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`,
            event_id: eventId,
            user_id: volunteerId,
            is_temporary: isTemporary,
            volunteer_name: volunteerName,
            volunteer_email: volunteerEmail,
            volunteer_phone: volunteerPhone,
            emergency_phone: emergencyPhone,
            address: volunteerAddress,
            district: volunteerDistrict,
            attending_district: currentEvent.event_scope === 'statewide' ? attendingDistrict : volunteerDistrict,
            venue: volunteerVenue,
            participant_category: participantCategory,
            wing: volunteerWing,
            attendees,
            registered_count: attendees.length,
            status: 'REGISTERED',
            registered_at: new Date().toISOString()
          };

          inMemoryEventRegistrations.push(registration);
          const updatedTotal = currentHeadcount + totalNewParticipants;
          currentEvent.registered_count = updatedTotal;
          currentEvent.updated_at = new Date().toISOString();
          if (!await syncEventsToStorage()) return storageFailure();

          const portalBase = siteUrl();
          const regMailBatch = [
            {
              to: volunteerEmail,
              toName: volunteerName,
              kind: 'event_tickets',
              ...mailTemplates.eventTicketsConfirmation({
                primary_name: volunteerName,
                event_title: currentEvent.title,
                event_date: currentEvent.start_date,
                event_time: formatEventTimeRange(currentEvent),
                venue: currentEvent.venue,
                district: currentEvent.district,
                attendees,
                is_temporary: isTemporary,
                event_id: currentEvent.id,
                portal_base_url: portalBase
              })
            }
          ];

          // Also email individual passes to accompanying members if distinct emails were provided
          const notifiedExtraEmails = new Set([cleanEmail]);
          attendees.slice(1).forEach(att => {
            const extraEmail = (att.email || '').trim().toLowerCase();
            if (extraEmail && !notifiedExtraEmails.has(extraEmail)) {
              notifiedExtraEmails.add(extraEmail);
              regMailBatch.push({
                to: att.email.trim(),
                toName: att.name,
                kind: 'event_tickets',
                ...mailTemplates.eventTicketsConfirmation({
                  primary_name: att.name,
                  event_title: currentEvent.title,
                  event_date: currentEvent.start_date,
                  event_time: formatEventTimeRange(currentEvent),
                  venue: currentEvent.venue,
                  district: currentEvent.district,
                  attendees: [att],
                  is_temporary: true,
                  event_id: currentEvent.id,
                  portal_base_url: portalBase
                })
              });
            }
          });

          const mailCfg = mailConfig();
          const emailStatus = {
            provider: mailCfg.provider,
            configured: Boolean(mailCfg.configured && mailCfg.provider !== 'log'),
            total: regMailBatch.length,
            sent: 0,
            logged: 0,
            queued: 0,
            failed: 0
          };
          try {
            const mailRecords = await mailer.sendMany(regMailBatch);
            mailRecords.forEach(rec => {
              if (rec.status === 'sent') emailStatus.sent += 1;
              else if (rec.status === 'logged') emailStatus.logged += 1;
              else if (rec.status === 'queued') emailStatus.queued += 1;
              else if (rec.status === 'failed') emailStatus.failed += 1;
            });
          } catch (mailErr) {
            console.error('[mail] ticket dispatch failed:', mailErr.message);
            emailStatus.failed = regMailBatch.length;
          }

          return sendJson(res, 200, {
            ok: true,
            message: `Successfully registered for "${currentEvent.title}". Check-in passes sent to ${volunteerEmail}!`,
            is_registered: true,
            registered_count: updatedTotal,
            attendees,
            registration,
            email_status: emailStatus
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Registration error: ' + err.message });
        }
      });
      return;
    }

    // POST /api/events/:id/bulk-import (Master Admin Excel Bulk Registration + QR Email Dispatch)
    if (req.method === 'POST' && subAction === 'bulk-import') {
      const authUser = await getAuthUser(req);
      const isMasterAdmin = authUser && (authUser.role === 'master_admin' || authUser.role === 'admin');
      if (!isMasterAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin access required for bulk Excel import.' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');
          const rows = Array.isArray(body.registrations) ? body.registrations : [];
          if (rows.length === 0) {
            return sendJson(res, 400, { ok: false, error: 'No registration rows provided in upload batch.' });
          }

          const currentStatus = resolveEventStatus(currentEvent);
          if (currentStatus !== 'Published' && currentStatus !== 'Ongoing') {
            return sendJson(res, 400, {
              ok: false,
              error: `Bulk import is only allowed for Published or Ongoing events (current status: ${currentStatus}).`
            });
          }

          // Fresh sync before checking capacity & duplicates
          await syncEventsFromStorage({ bypassCache: true });

          // Build profile lookup maps for auto-linking existing TNV members
          let allProfiles = inMemoryProfiles.slice();
          if (supabaseBridge.isConfigured()) {
            try {
              const liveProfiles = await supabaseBridge.searchMemberProfiles('', 1000);
              if (Array.isArray(liveProfiles) && liveProfiles.length > 0) {
                const byId = new Map();
                allProfiles.forEach(p => { if (p && p.id) byId.set(p.id, p); });
                liveProfiles.forEach(p => { if (p && p.id) byId.set(p.id, p); });
                allProfiles = Array.from(byId.values());
              }
            } catch (_e) { }
          }

          const profileByEmail = new Map();
          const profileByPhone = new Map();
          allProfiles.forEach(p => {
            if (!p) return;
            const pe = String(p.email || '').trim().toLowerCase();
            const pp = String(p.phone || '').replace(/\D/g, '').slice(-10);
            if (pe && !profileByEmail.has(pe)) profileByEmail.set(pe, p);
            if (pp.length >= 10 && !profileByPhone.has(pp)) profileByPhone.set(pp, p);
          });

          const existingRegs = inMemoryEventRegistrations.filter(r => r.event_id === eventId);
          const existingEmails = new Set();
          const existingPhones = new Set();
          let currentHeadcount = 0;

          existingRegs.forEach(r => {
            currentHeadcount += (Array.isArray(r.attendees) && r.attendees.length > 0) ? r.attendees.length : 1;
            const re = String(r.volunteer_email || '').trim().toLowerCase();
            const rp = String(r.volunteer_phone || '').replace(/\D/g, '').slice(-10);
            if (re) existingEmails.add(re);
            if (rp.length >= 10) existingPhones.add(rp);
          });

          const skippedDuplicates = [];
          const rowErrors = [];
          const acceptedItems = [];
          let batchNewHeadcount = 0;

          rows.forEach((raw, idx) => {
            const name = String(raw?.name || '').trim();
            const phone = String(raw?.phone || '').trim();
            const email = String(raw?.email || '').trim();
            const district = String(raw?.district || '').trim();
            const emergencyPhone = String(raw?.emergency_phone || '').trim();
            const address = String(raw?.address || '').trim();
            const rawParticipantCat = String(raw?.participant_category ?? raw?.category ?? '').trim();
            const participantCategory = rawParticipantCat ? normalizeParticipantCategory(rawParticipantCat) : '';
            const rowRef = raw?.rowNumber || (idx + 1);

            if (rawParticipantCat && participantCategory === null) {
              rowErrors.push({
                row: rowRef,
                name: name || '(unnamed)',
                error: `Invalid category "${rawParticipantCat}".`
              });
              return;
            }

            const primaryPhoneRes = normalizeIndianMobile(phone);
            const cleanPhone = primaryPhoneRes.normalized;
            const emergencyRes = emergencyPhone ? normalizeIndianMobile(emergencyPhone) : null;
            const cleanEmergency = emergencyRes && emergencyRes.ok ? emergencyRes.normalized : '';
            const cleanEmail = email.toLowerCase();

            if (!name || name.length < 2 || !primaryPhoneRes.ok || !isValidEventEmail(cleanEmail) || !district) {
              rowErrors.push({
                row: rowRef,
                name: name || '(unnamed)',
                error: !primaryPhoneRes.ok
                  ? primaryPhoneRes.error
                  : 'Missing or invalid required field (Name, 10-digit Indian Mobile, valid Email, or District).'
              });
              return;
            }
            if (emergencyRes && !emergencyRes.ok) {
              rowErrors.push({
                row: rowRef,
                name,
                error: `Emergency phone: ${emergencyRes.error}`
              });
              return;
            }
            if (cleanEmergency && cleanPhone && cleanEmergency === cleanPhone) {
              rowErrors.push({
                row: rowRef,
                name,
                error: 'Emergency phone number cannot match primary mobile phone number.'
              });
              return;
            }

            if (existingEmails.has(cleanEmail) || existingPhones.has(cleanPhone)) {
              skippedDuplicates.push({
                row: rowRef,
                name,
                email,
                phone: cleanPhone,
                reason: 'Already registered for this event'
              });
              return;
            }

            const rawExtra = Array.isArray(raw?.extra_members) ? raw.extra_members : [];
            const validExtra = [];
            for (const m of rawExtra) {
              if (!m || typeof m.name !== 'string' || !m.name.trim()) continue;
              const mPhoneRes = normalizeIndianMobile(m.phone || cleanPhone);
              if (!mPhoneRes.ok) {
                rowErrors.push({
                  row: rowRef,
                  name,
                  error: `Companion "${m.name.trim()}": ${mPhoneRes.error}`
                });
                return;
              }
              const mEmail = String(m.email || '').trim();
              if (mEmail && !isValidEventEmail(mEmail)) {
                rowErrors.push({
                  row: rowRef,
                  name,
                  error: `Invalid companion email "${mEmail}" for ${m.name.trim()}.`
                });
                return;
              }
              const mCatRaw = String(m.category ?? m.participant_category ?? '').trim();
              const mCatNorm = mCatRaw ? normalizeParticipantCategory(mCatRaw) : '';
              if (mCatRaw && mCatNorm === null) {
                rowErrors.push({
                  row: rowRef,
                  name,
                  error: `Invalid category "${mCatRaw}" for companion ${m.name.trim()}.`
                });
                return;
              }
              validExtra.push({
                name: m.name.trim(),
                phone: mPhoneRes.normalized,
                email: mEmail,
                participant_category: mCatNorm || participantCategory || ''
              });
            }

            existingEmails.add(cleanEmail);
            existingPhones.add(cleanPhone);

            const matchedProfile = profileByEmail.get(cleanEmail) || profileByPhone.get(cleanPhone) || null;
            const totalRowAttendees = 1 + validExtra.length;
            batchNewHeadcount += totalRowAttendees;

            acceptedItems.push({
              matchedProfile,
              name,
              phone: cleanPhone,
              email,
              district,
              emergencyPhone: cleanEmergency,
              address,
              participantCategory: participantCategory || '',
              validExtra
            });
          });

          // Strict capacity check before saving any registrations from this batch
          const cap = parseEventCapacity(currentEvent.capacity);
          if (cap > 0 && (currentHeadcount + batchNewHeadcount) > cap) {
            return sendJson(res, 400, {
              ok: false,
              error: `Event capacity limit exceeded (${cap}). Remaining spots: ${Math.max(0, cap - currentHeadcount)}, upload requires: ${batchNewHeadcount}.`,
              remaining_spots: Math.max(0, cap - currentHeadcount),
              required_spots: batchNewHeadcount
            });
          }

          const timestamp = Date.now();
          const nowIso = new Date().toISOString();
          const createdRegistrations = [];
          const mailBatch = [];
          let linkedMembersCount = 0;

          acceptedItems.forEach((item, rIdx) => {
            const isMember = Boolean(item.matchedProfile);
            if (isMember) linkedMembersCount += 1;

            const attendees = [
              {
                ticket_id: `tkt-${eventId.slice(-4)}-${timestamp}-${rIdx}-0`,
                name: item.name,
                phone: item.phone,
                email: item.email,
                emergency_phone: item.emergencyPhone,
                participant_category: item.participantCategory || '',
                is_primary: true,
                checked_in: false,
                checked_out: false
              }
            ];

            item.validExtra.forEach((m, cIdx) => {
              attendees.push({
                ticket_id: `tkt-${eventId.slice(-4)}-${timestamp}-${rIdx}-${cIdx + 1}`,
                name: m.name,
                phone: m.phone,
                email: m.email || '',
                emergency_phone: item.emergencyPhone,
                participant_category: m.participant_category || item.participantCategory || '',
                is_primary: false,
                checked_in: false,
                checked_out: false
              });
            });

            const registration = {
              id: `reg-${timestamp}-${rIdx}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`,
              event_id: eventId,
              user_id: item.matchedProfile ? item.matchedProfile.id : null,
              is_temporary: !isMember,
              volunteer_name: item.name,
              volunteer_email: item.email,
              volunteer_phone: item.phone,
              emergency_phone: item.emergencyPhone,
              address: item.address,
              district: item.district,
              participant_category: item.participantCategory || '',
              wing: (item.matchedProfile && item.matchedProfile.wing_name) || currentEvent.wing || '',
              attendees,
              registered_count: attendees.length,
              status: 'REGISTERED',
              registered_at: nowIso,
              import_source: 'excel_bulk'
            };

            inMemoryEventRegistrations.push(registration);
            createdRegistrations.push(registration);

            const portalBaseUrl = siteUrl();
            // Queue confirmation email with all passes to primary email
            mailBatch.push({
              to: item.email,
              toName: item.name,
              kind: 'event_tickets',
              idempotencyKey: `evt-bulk-${eventId}-${registration.id}-primary`,
              ...mailTemplates.eventTicketsConfirmation({
                primary_name: item.name,
                event_id: currentEvent.id,
                event_title: currentEvent.title,
                event_date: currentEvent.start_date,
                event_time: formatEventTimeRange(currentEvent),
                venue: currentEvent.venue,
                district: currentEvent.district,
                attendees,
                is_temporary: !isMember,
                portal_base_url: portalBaseUrl
              })
            });

            // Queue individual pass emails for companions with distinct email IDs
            const seenBatchEmails = new Set([item.email.toLowerCase()]);
            attendees.slice(1).forEach(att => {
              const extraEmail = (att.email || '').trim().toLowerCase();
              if (extraEmail && !seenBatchEmails.has(extraEmail)) {
                seenBatchEmails.add(extraEmail);
                mailBatch.push({
                  to: att.email.trim(),
                  toName: att.name,
                  kind: 'event_tickets',
                  idempotencyKey: `evt-bulk-${eventId}-${att.ticket_id}`,
                  ...mailTemplates.eventTicketsConfirmation({
                    primary_name: att.name,
                    event_id: currentEvent.id,
                    event_title: currentEvent.title,
                    event_date: currentEvent.start_date,
                    event_time: formatEventTimeRange(currentEvent),
                    venue: currentEvent.venue,
                    district: currentEvent.district,
                    attendees: [att],
                    is_temporary: true,
                    portal_base_url: portalBaseUrl
                  })
                });
              }
            });
          });

          const updatedTotal = currentHeadcount + batchNewHeadcount;
          if (createdRegistrations.length > 0) {
            currentEvent.registered_count = updatedTotal;
            currentEvent.updated_at = nowIso;
            if (!await syncEventsToStorage()) return storageFailure();
          }

          let emailSummary = { total: mailBatch.length, sent: 0, logged: 0, queued: 0, failed: 0, skipped: 0 };
          if (mailBatch.length > 0) {
            const records = await mailer.sendMany(mailBatch);
            records.forEach(rec => {
              if (rec.status === 'sent') emailSummary.sent += 1;
              else if (rec.status === 'logged') emailSummary.logged += 1;
              else if (rec.status === 'queued') emailSummary.queued += 1;
              else if (rec.status === 'failed') emailSummary.failed += 1;
              else emailSummary.skipped += 1;
            });
          }

          return sendJson(res, 200, {
            ok: true,
            added_registrations: createdRegistrations.length,
            added_attendees: batchNewHeadcount,
            linked_members: linkedMembersCount,
            skipped_duplicates: skippedDuplicates,
            errors: rowErrors,
            email_summary: emailSummary,
            total_registered: updatedTotal
          });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Bulk import error: ' + err.message });
        }
      });
      return;
    }

    // PUT /api/events/:id (Update Event Details - Master Admin or Event Organiser)
    if (req.method === 'PUT' && !subAction) {
      const authUser = await getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: 'Session expired. Sign in again to edit this event.' });
      const access = getUserEventAccess(authUser, currentEvent);
      if (!access.isOrganiser) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin or appointed Organiser role required to update event details' });
      }

      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = JSON.parse(bodyStr || '{}');

          if (currentEvent.event_scope === 'statewide' && !access.isFullAccess) {
            const updates = Array.isArray(body.district_updates)
              ? body.district_updates
              : (body.venue !== undefined || body.location_url !== undefined)
                ? [{ district: (access.assignedDistricts || [])[0], venue: body.venue, location_url: body.location_url }]
                : [];
            if (updates.length === 0) {
              return sendJson(res, 403, { ok: false, error: 'District organisers can only update venue and location link for their assigned district(s).' });
            }
            const allowedSet = new Set((access.assignedDistricts || []).map(d => d.toLowerCase()));
            const nextConfigs = Array.isArray(currentEvent.district_configs)
              ? currentEvent.district_configs.map(dc => ({ ...dc }))
              : [];

            for (const upd of updates) {
              const dName = String(upd.district || '').trim();
              if (!dName || !allowedSet.has(dName.toLowerCase())) {
                return sendJson(res, 403, { ok: false, error: `Access denied: Cannot edit district "${dName || 'unknown'}".` });
              }
              const idx = nextConfigs.findIndex(dc => String(dc.district || '').trim().toLowerCase() === dName.toLowerCase());
              if (idx === -1) continue;
              if (upd.venue !== undefined) {
                const v = String(upd.venue || '').trim();
                if (!v || v.length < 3 || v.length > 300) {
                  return sendJson(res, 400, { ok: false, error: `${dName}: Venue address must be between 3 and 300 characters.` });
                }
                nextConfigs[idx].venue = v;
              }
              if (upd.location_url !== undefined) {
                const lu = String(upd.location_url || '').trim();
                if (lu && !isValidHttpUrl(lu)) {
                  return sendJson(res, 400, { ok: false, error: `${dName}: Enter a valid http:// or https:// Google Maps link.` });
                }
                nextConfigs[idx].location_url = lu;
              }
            }

            const updatedEvent = {
              ...currentEvent,
              district_configs: nextConfigs,
              updated_at: new Date().toISOString()
            };
            inMemoryEvents[eventIdx] = updatedEvent;
            await syncEventsToStorage();
            return sendJson(res, 200, { ok: true, event: updatedEvent });
          }

          const currentRegisteredCount = computeEventHeadcount(eventId).count;
          const nextEventScope = body.event_scope !== undefined
            ? (String(body.event_scope || 'district').trim().toLowerCase() === 'statewide' ? 'statewide' : 'district')
            : (currentEvent.event_scope || 'district');
          const updateValidation = validateEventCreateOrUpdate(
            { ...body, event_scope: nextEventScope },
            {
              isEdit: true,
              existingEvent: currentEvent,
              currentRegisteredCount
            }
          );
          if (!updateValidation.ok) {
            return sendJson(res, 400, {
              ok: false,
              error: updateValidation.error,
              field: updateValidation.field,
              fieldErrors: updateValidation.fieldErrors
            });
          }

          const rawImageUrl = body.image_url !== undefined
            ? body.image_url.trim()
            : (body.banner_url !== undefined ? body.banner_url.trim() : undefined);
          const keepStoredImage = typeof rawImageUrl === 'string' && OWN_BANNER_LINK_RE.test(rawImageUrl);
          const normalizedImage = rawImageUrl !== undefined && !keepStoredImage ? normalizeEventImageUrl(rawImageUrl) : undefined;
          const isStatewide = nextEventScope === 'statewide';
          const nextDistrictConfigs = isStatewide
            ? (body.district_configs !== undefined ? normalizeDistrictConfigs(body.district_configs) : (currentEvent.district_configs || []))
            : [];
          const nextOrganisers = !isStatewide && Array.isArray(body.organisers)
            ? body.organisers
              .filter(o => o && String(o.name || '').trim())
              .map(o => ({
                ...o,
                name: String(o.name).trim(),
                phone: normalizeIndianMobile(o.phone).normalized || String(o.phone || '').trim(),
                email: String(o.email || '').trim(),
                designation: String(o.designation || '').trim()
              }))
            : (isStatewide ? [] : currentEvent.organisers);

          const firstStateOrg = nextDistrictConfigs[0]?.organisers?.[0];
          const updatedEvent = {
            ...currentEvent,
            event_scope: nextEventScope,
            title: body.title !== undefined ? body.title.trim() : currentEvent.title,
            category: body.category !== undefined ? (body.category || '').trim() : currentEvent.category,
            department: body.department !== undefined ? (body.department || '').trim() : currentEvent.department,
            description: body.description !== undefined ? body.description.trim() : currentEvent.description,
            district: isStatewide
              ? 'Statewide'
              : (body.district !== undefined ? String(body.district).trim() : currentEvent.district),
            venue: isStatewide
              ? nextDistrictConfigs.map(d => d.district).join(', ')
              : (body.venue !== undefined ? body.venue.trim() : currentEvent.venue),
            district_configs: nextDistrictConfigs,
            wing: body.wing !== undefined ? body.wing : currentEvent.wing,
            location_url: isStatewide
              ? ''
              : (body.location_url !== undefined ? body.location_url.trim() : currentEvent.location_url),
            image_url: normalizedImage !== undefined ? normalizedImage : currentEvent.image_url,
            banner_url: normalizedImage !== undefined ? normalizedImage : currentEvent.banner_url,
            start_date: body.start_date !== undefined ? body.start_date : currentEvent.start_date,
            end_date: body.end_date !== undefined ? body.end_date : currentEvent.end_date,
            start_time: body.start_time !== undefined ? body.start_time : currentEvent.start_time,
            end_time: body.end_time !== undefined ? body.end_time : currentEvent.end_time,
            capacity: body.capacity !== undefined
              ? parseEventCapacity(body.capacity)
              : parseEventCapacity(currentEvent.capacity),
            points: body.points !== undefined && body.points !== ''
              ? Math.max(0, parseInt(body.points, 10) || 0)
              : (currentEvent.points !== undefined ? currentEvent.points : 50),
            status: !awaitingReview && EVENT_STATUSES.includes(body.status) ? body.status : currentEvent.status,
            show_average_rating: (authUser && (authUser.role === 'master_admin' || authUser.role === 'admin') && body.show_average_rating !== undefined)
              ? Boolean(body.show_average_rating)
              : Boolean(currentEvent.show_average_rating),
            organizer_name: isStatewide
              ? (firstStateOrg?.name || currentEvent.organizer_name)
              : (body.organizer_name !== undefined ? body.organizer_name.trim() : (nextOrganisers[0]?.name || currentEvent.organizer_name)),
            organizer_contact: isStatewide
              ? (firstStateOrg?.phone || currentEvent.organizer_contact)
              : (body.organizer_contact !== undefined ? body.organizer_contact.trim() : (nextOrganisers[0]?.phone || currentEvent.organizer_contact)),
            organisers: nextOrganisers,
            guests: Array.isArray(body.guests) ? body.guests : currentEvent.guests,
            tags: body.tags !== undefined ? (Array.isArray(body.tags) ? body.tags : body.tags.split(',').map(t => t.trim())) : currentEvent.tags,
            scanner_username: (body.scanner_username !== undefined && String(body.scanner_username).trim())
              ? String(body.scanner_username).trim()
              : currentEvent.scanner_username,
            scanner_password: (body.scanner_password !== undefined && String(body.scanner_password).trim())
              ? String(body.scanner_password).trim()
              : currentEvent.scanner_password,
            updated_at: new Date().toISOString()
          };

          inMemoryEvents[eventIdx] = updatedEvent;
          if (!await syncEventsToStorage()) return storageFailure();
          return sendJson(res, 200, { ok: true, event: updatedEvent });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
        }
      });
      return;
    }

    // DELETE /api/events/:id (Master Admin Only)
    if (req.method === 'DELETE' && !subAction) {
      const authUser = await getAuthUser(req);
      if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Master Admin role required to delete events' });
      }

      const removed = inMemoryEvents.splice(eventIdx, 1)[0];
      deletedEventIds.add(eventId);
      // Cascade delete event registrations
      for (let i = inMemoryEventRegistrations.length - 1; i >= 0; i--) {
        if (inMemoryEventRegistrations[i].event_id === eventId) {
          inMemoryEventRegistrations.splice(i, 1);
        }
      }
      if (!await syncEventsToStorage()) return storageFailure();
      return sendJson(res, 200, { ok: true, message: 'Event deleted successfully', event: removed });
    }
  }

  // ==========================================
  // TASK COORDINATION & LIFECYCLE API
  // Roles: Master Admin (creator/supervisor), Volunteer (assignee/executor)
  // Statuses: TODO -> IN_PROGRESS -> COMPLETED
  // ==========================================

  // Helper to calculate dynamic warning level for tasks
  function computeTaskWarning(task) {
    if (task.status === 'COMPLETED') return 'NONE';
    const now = Date.now();
    const deadline = task.deadline ? new Date(task.deadline).getTime() : 0;
    const preDeadline = task.pre_deadline ? new Date(task.pre_deadline).getTime() : 0;
    if (deadline && now >= deadline) return 'OVERDUE';
    const msToDeadline = deadline ? deadline - now : Infinity;
    const oneDayMs = 24 * 60 * 60 * 1000;
    const twoDaysMs = 48 * 60 * 60 * 1000;
    if (msToDeadline <= oneDayMs) return 'RED_WARNING';
    if (msToDeadline <= twoDaysMs) return 'YELLOW_WARNING';
    if (preDeadline && now >= preDeadline) return 'FIRST_WARNING';
    return 'NONE';
  }

  // --- GET /api/tasks/volunteers (Registered volunteers for task assignment) ---
  if (req.method === 'GET' && pathname === '/api/tasks/volunteers') {
    const user = await getAuthUser(req);
    if (!user) {
      return sendJson(res, 401, { ok: false, error: 'Authentication required' });
    }
    await syncTasksFromStorage();
    const isAdmin = user.role === 'master_admin' || user.role === 'admin';
    const isAnyLead = inMemoryTasks.some(t => Array.isArray(t.leads) && t.leads.some(l => l.id === user.id || l.username === user.username));
    if (!isAdmin && !isAnyLead) {
      return sendJson(res, 403, { ok: false, error: 'Access denied: Admin or Task Lead role required to view volunteers' });
    }

    let allProfiles = inMemoryProfiles.slice();
    if (supabaseBridge.isConfigured()) {
      try {
        const live = await supabaseBridge.searchMemberProfiles(parsedUrl.query.search || parsedUrl.query.q || '', 100);
        if (Array.isArray(live)) allProfiles = live;
      } catch (_e) { }
    }

    const searchQ = (parsedUrl.query.search || parsedUrl.query.q || '').toString().trim().toLowerCase();

    let volunteers = allProfiles
      .filter(p => p && p.role !== 'master_admin' && p.role !== 'admin' && p.role !== 'dept_admin')
      .map(v => ({
        id: v.id,
        name: v.full_name || v.name || v.username || 'Volunteer',
        username: v.username,
        district: v.district_name || v.district || 'Tamil Nadu',
        wing: v.wing_name || v.wing_to_join || v.wing || 'Volunteer Wing',
        department: v.department || '',
        email: v.email || '',
        phone: v.phone || '',
        tnv_id: v.tnv_id || '',
        registration_type: v.registration_type || 'volunteer',
        organization_name: v.organization_name || v.ngo_name || ''
      }));

    if (searchQ) {
      volunteers = volunteers.filter(v =>
        (v.name && v.name.toLowerCase().includes(searchQ)) ||
        (v.username && v.username.toLowerCase().includes(searchQ)) ||
        (v.email && v.email.toLowerCase().includes(searchQ)) ||
        (v.phone && v.phone.toLowerCase().includes(searchQ)) ||
        (v.tnv_id && v.tnv_id.toLowerCase().includes(searchQ)) ||
        (v.department && v.department.toLowerCase().includes(searchQ)) ||
        (v.district && v.district.toLowerCase().includes(searchQ)) ||
        (v.organization_name && v.organization_name.toLowerCase().includes(searchQ)) ||
        (v.registration_type && v.registration_type.toLowerCase().includes(searchQ))
      );
    }

    return sendJson(res, 200, { ok: true, volunteers, total: volunteers.length });
  }

  // --- GET /api/tasks (List tasks scoped by role & filters) ---
  if (req.method === 'GET' && pathname === '/api/tasks') {
    await syncTasksFromStorage();
    const user = await getAuthUser(req);
    if (!user) {
      return sendJson(res, 401, { ok: false, error: 'Authentication required' });
    }

    const isAdmin = user.role === 'master_admin' || user.role === 'admin';
    const statusFilter = (parsedUrl.query.status || '').toString().trim().toUpperCase();
    const priorityFilter = (parsedUrl.query.priority || '').toString().trim().toUpperCase();
    const searchFilter = (parsedUrl.query.search || '').toString().trim().toLowerCase();
    const creatorFilter = (parsedUrl.query.creator || '').toString().trim();
    const assigneeFilter = (parsedUrl.query.assignee || '').toString().trim();

    let results = inMemoryTasks.filter(t => t && (!deletedTaskIds.has(t.id) && (!t.task_id || !deletedTaskIds.has(t.task_id))));

    // Helper to evaluate if a user belongs to task
    const isUserInTask = (t) => {
      if (t.visibility === 'individual') return Boolean(portal.assigned(t, user) || t.leads?.some(l => l.id === user.id) ||
        t.subtasks?.some(s => s.assignees?.some(a => a.id === user.id)));
      if (t.assignee_id === user.id) return true;
      if (Array.isArray(t.assignees) && t.assignees.some(a => (a.id === user.id || a.username === user.username))) return true;
      if (Array.isArray(t.leads) && t.leads.some(l => (l.id === user.id || l.username === user.username))) return true;
      if (Array.isArray(t.subtasks) && t.subtasks.some(s => Array.isArray(s.assignees) && s.assignees.some(a => (a.id === user.id || a.username === user.username)))) return true;
      if (user.department && Array.isArray(t.departments) && t.departments.some(d => d && d.toLowerCase().trim() === user.department.toLowerCase().trim())) return true;
      if (user.department && t.department && t.department.toLowerCase().trim() === user.department.toLowerCase().trim()) return true;
      return false;
    };

    // Role-based visibility scoping:
    if (!isAdmin) {
      // Requests are returned separately to their authors, without private assignment details.
      results = results.filter(t => t.approval_status !== 'draft' &&
        (!t.approvalStatus || t.approvalStatus === 'approved') &&
        (t.visibility === 'public' || isUserInTask(t)));
    } else {
      // Admins can filter by assigned_by_me or specific assignee
      if (creatorFilter === 'me') {
        results = results.filter(t => t.creator_id === user.id);
      }
      if (assigneeFilter && assigneeFilter !== 'all') {
        results = results.filter(t => t.assignee_id === assigneeFilter || (Array.isArray(t.assignees) && t.assignees.some(a => a.id === assigneeFilter)));
      }
    }
    // The sidebar needs deadlines and per-user counts, never attachments or other volunteers' details.
    if (parsedUrl.query.summary === 'true') {
      const tasks = results.filter(t => t.visibility !== 'public').map(t => ({
        id: t.id, status: t.status, deadline: t.deadline, pre_deadline: t.pre_deadline,
        assignedToMe: Boolean(portal.assigned(t, user) || t.assignee_id === user.id),
        isSeen: portal.assigned(t, user)?.isSeen ?? t.seen_status === 'seen',
        warning_level: computeTaskWarning(t)
      }));
      return sendJson(res, 200, { ok: true, tasks });
    }


    // Status filter (TODO, IN_PROGRESS, COMPLETED)
    if (statusFilter && statusFilter !== 'ALL' && TASK_STATUSES.includes(statusFilter)) {
      results = results.filter(t => t.status === statusFilter);
    }

    // Priority filter (LOW, MEDIUM, HIGH)
    if (priorityFilter && priorityFilter !== 'ALL' && TASK_PRIORITIES.includes(priorityFilter)) {
      results = results.filter(t => t.priority === priorityFilter);
    }

    // Search filter
    if (searchFilter) {
      results = results.filter(t =>
        (t.title && t.title.toLowerCase().includes(searchFilter)) ||
        (t.description && t.description.toLowerCase().includes(searchFilter)) ||
        (t.category && t.category.toLowerCase().includes(searchFilter)) ||
        (t.assignee_name && t.assignee_name.toLowerCase().includes(searchFilter)) ||
        (Array.isArray(t.departments) && t.departments.some(d => d && d.toLowerCase().includes(searchFilter))) ||
        (Array.isArray(t.leads) && t.leads.some(l => l.name && l.name.toLowerCase().includes(searchFilter))) ||
        (Array.isArray(t.assignees) && t.assignees.some(a => a.name && a.name.toLowerCase().includes(searchFilter))) ||
        (t.creator_name && t.creator_name.toLowerCase().includes(searchFilter))
      );
    }

    // Sort: Urgent/high priority and upcoming deadlines first
    results.sort((a, b) => {
      if (a.status === 'COMPLETED' && b.status !== 'COMPLETED') return 1;
      if (a.status !== 'COMPLETED' && b.status === 'COMPLETED') return -1;
      const priorityOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      const pDiff = (priorityOrder[a.priority] ?? 1) - (priorityOrder[b.priority] ?? 1);
      if (pDiff !== 0) return pDiff;
      return new Date(a.deadline || 0) - new Date(b.deadline || 0);
    });

    const tasksWithProgress = results.map(task => {
      const assignment = portal.assigned(task, user);
      if (!isAdmin && task.visibility === 'public') {
        const { id, title, description, priority, deadline, department, status, visibility, approvalStatus, links } = task;
        return { id, title, description, priority, deadline, department, status, visibility, approvalStatus, links };
      }
      let subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
      if (!isAdmin && (task.proposed || task.creator_id !== user.id)) {
        subtasks = subtasks.filter(s => s.approval_status !== 'draft');
      }

      return {
        ...task,
        assignedToMe: Boolean(assignment || task.assignee_id === user.id),
        isSeen: assignment?.isSeen ?? task.seen_status === 'seen',
        subtasks,
        points: Number(task.points) || 0,
        hours: Number(task.hours) || 0,
        total_subtasks: subtasks.length,
        completed_subtasks: subtasks.filter(s => s.completed || s.status === 'COMPLETED').length,
        warning_level: computeTaskWarning(task)
      };
    });

    return sendJson(res, 200, {
      ok: true,
      tasks: tasksWithProgress,
      total: tasksWithProgress.length,
      requests: inMemoryTasks.filter(t => !isAdmin && t.proposed && t.creator_id === user.id)
        .map(({ id, title, description, priority, deadline, department, visibility, approvalStatus, rejection_reason }) =>
          ({ id, title, description, priority, deadline, department, visibility, approvalStatus, rejection_reason }))
    });
  }

  // Helper to buffer request body immediately so socket streams never stall or ECONNABORT in proxies
  function getTaskReqRawBody(request) {
    if (request._rawBodyPromise) return request._rawBodyPromise;
    request._rawBodyPromise = new Promise((resolve, reject) => {
      let data = '';
      request.on('data', chunk => { data += chunk; });
      request.on('end', () => resolve(data));
      request.on('error', err => reject(err));
    });
    return request._rawBodyPromise;
  }

  // --- POST /api/tasks (Create & assign task - Master Admin) ---
  if (req.method === 'POST' && ['/api/tasks', '/api/tasks/proposals'].includes(pathname)) {
    const proposal = pathname.endsWith('/proposals');
    getTaskReqRawBody(req);
    const user = await getAuthUser(req);
    if (!user || (!proposal && !['master_admin', 'admin'].includes(user.role))) {
      return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required to assign tasks' });
    }

    try {
      const bodyStr = await getTaskReqRawBody(req);
      const input = JSON.parse(bodyStr || '{}');
      const { title, description, department, deadline, priority, visibility } = input;
      if (proposal && (!['public', 'individual'].includes(visibility) || !TASK_PRIORITIES.includes(priority) ||
          typeof department !== 'string' || !department.trim() || department.length > 120)) {
        return sendJson(res, 400, { error: 'Choose a visibility, priority and district or wing.' });
      }
      if (visibility !== undefined && !['public', 'individual', 'team'].includes(visibility)) {
        return sendJson(res, 400, { error: 'Invalid task visibility.' });
      }
      const body = proposal ? { title, description, department, deadline, priority, visibility } : input;
      if (visibility === 'public') {
        body.assignees = [];
        body.assignee_id = null;
        body.leads = [];
      }
      const cleanTitle = sanitizeGlobalSingleLine(body.title || '');
      const cleanDesc = sanitizeGlobalMultiLine(body.description || '');
      const cleanCategory = sanitizeGlobalSingleLine(body.category || 'General Operations') || 'General Operations';
      if (!cleanTitle || cleanTitle.length < 3 || cleanTitle.length > 160) {
        return sendJson(res, 400, { ok: false, error: 'Task title must be between 3 and 160 characters.', field: 'title' });
      }
      if (!cleanDesc || cleanDesc.length < 5 || cleanDesc.length > 4000) {
        return sendJson(res, 400, { ok: false, error: 'Task description must be between 5 and 4,000 characters.', field: 'description' });
      }
      if (cleanCategory.length > 80) {
        return sendJson(res, 400, { ok: false, error: 'Category cannot exceed 80 characters.', field: 'category' });
      }
      if (!body.deadline || isNaN(new Date(body.deadline).getTime())) {
        return sendJson(res, 400, { ok: false, error: 'Valid deadline date is required.', field: 'deadline' });
      }
      const numPoints = Number(body.points ?? 0);
      const numHours = Number(body.hours ?? body.duration_hours ?? 0);
      if (!Number.isFinite(numPoints) || numPoints < 0 || numPoints > 100000) {
        return sendJson(res, 400, { ok: false, error: 'Task points must be between 0 and 100,000.', field: 'points' });
      }
      if (!Number.isFinite(numHours) || numHours < 0 || numHours > 1000) {
        return sendJson(res, 400, { ok: false, error: 'Work hours must be between 0 and 1,000.', field: 'hours' });
      }

      // Pre-deadline validation if provided
      if (body.pre_deadline) {
        const preDate = new Date(body.pre_deadline);
        const deadDate = new Date(body.deadline);
        if (isNaN(preDate.getTime())) {
          return sendJson(res, 400, { ok: false, error: 'Invalid pre-deadline date format', field: 'pre_deadline' });
        }
        if (preDate >= deadDate) {
          return sendJson(res, 400, { ok: false, error: 'Pre-deadline must be earlier than the final deadline', field: 'pre_deadline' });
        }
      }

      // Departments resolution
      const rawDepartments = Array.isArray(body.departments)
        ? body.departments
        : (body.department ? [body.department] : []);
      const departments = rawDepartments.map(d => (d || '').trim()).filter(Boolean);

      // Task Leads resolution
      const leads = (Array.isArray(body.leads) ? body.leads : []).map(l => ({
        id: l.id || l.username,
        name: l.name || l.full_name || l.username || 'Task Lead',
        username: l.username || '',
        district: l.district || l.district_name || 'Tamil Nadu',
        wing: l.wing || l.wing_name || '',
        department: l.department || '',
        email: l.email || '',
        phone: l.phone || ''
      }));

      // Task Assignees resolution
      let assignees = [];
      if (Array.isArray(body.assignees) && body.assignees.length > 0) {
        assignees = body.assignees.map(a => ({
          id: a.id || a.username,
          name: a.name || a.full_name || a.username || 'Volunteer',
          username: a.username || '',
          district: a.district || a.district_name || 'Tamil Nadu',
          wing: a.wing || a.wing_name || '',
          department: a.department || '',
          email: a.email || '',
          phone: a.phone || '',
          assigned_by: user.id,
          assigned_by_name: user.full_name || user.username,
          assigned_at: new Date().toISOString()
        }));
      } else if (body.assignee_id) {
        let assignee = inMemoryProfiles.find(p => p.id === body.assignee_id || p.username === body.assignee_id);
        if (!assignee && supabaseBridge.isConfigured()) {
          try {
            assignee = await supabaseBridge.getProfileById(body.assignee_id);
          } catch (_e) { }
        }
        assignees = [{
          id: body.assignee_id,
          name: assignee ? (assignee.full_name || assignee.name || assignee.username) : (body.assignee_name || 'Volunteer'),
          username: assignee ? assignee.username : '',
          district: assignee ? (assignee.district_name || assignee.district || 'Tamil Nadu') : 'Tamil Nadu',
          wing: assignee ? (assignee.wing_name || assignee.wing_to_join || assignee.wing || 'Volunteer Wing') : 'Volunteer Wing',
          department: assignee ? (assignee.department || '') : '',
          email: assignee ? (assignee.email || '') : '',
          phone: assignee ? (assignee.phone || '') : '',
          assigned_by: user.id,
          assigned_by_name: user.full_name || user.username,
          assigned_at: new Date().toISOString()
        }];
      }

      // At least one department, lead, or assignee should be designated
      if (visibility !== 'public' && !departments.length && !leads.length && !assignees.length) {
        return sendJson(res, 400, { ok: false, error: 'Please assign the task to at least one department, task lead, or member', field: 'assignees' });
      }

      // Supporting Files and Links
      const files = (Array.isArray(body.files) ? body.files : []).map(f => ({
        id: f.id || `file-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: f.name || 'Attachment',
        size: Number(f.size) || 0,
        type: f.type || 'application/octet-stream',
        data: f.data || '',
        url: f.url || '',
        uploaded_by: user.full_name || user.username || 'Master Administrator',
        uploaded_at: new Date().toISOString()
      }));

      const links = [];
      for (const l of (Array.isArray(body.links) ? body.links : [])) {
        const rawUrl = String((l && l.url) || '').trim();
        if (!rawUrl) continue;
        try {
          const parsedLink = new URL(rawUrl);
          if (parsedLink.protocol !== 'http:' && parsedLink.protocol !== 'https:') {
            return sendJson(res, 400, { ok: false, error: 'Attachment links must start with http:// or https://', field: 'links' });
          }
        } catch {
          return sendJson(res, 400, { ok: false, error: 'Invalid link URL in task attachments.', field: 'links' });
        }
        links.push({
          id: l.id || `link-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          title: sanitizeGlobalSingleLine(l.title || rawUrl).slice(0, 120) || 'Reference Link',
          url: rawUrl,
          added_by: user.full_name || user.username || 'Master Administrator',
          added_at: new Date().toISOString()
        });
      }

      await syncTasksFromStorage();
      let formattedTaskId = (body.task_id || '').trim();
      const currentYear = new Date().getFullYear();
      const existingTaskIds = new Set(inMemoryTasks.map(t => (t.task_id || t.id || '').toUpperCase()));
      if (!formattedTaskId || existingTaskIds.has(formattedTaskId.toUpperCase())) {
        for (let attempt = 0; attempt < 100; attempt++) {
          const randSeq = Math.floor(1000 + Math.random() * 9000);
          const candidateId = `TNV-TSK-${currentYear}-${randSeq}`;
          if (!existingTaskIds.has(candidateId)) {
            formattedTaskId = candidateId;
            break;
          }
        }
        if (!formattedTaskId) {
          formattedTaskId = `TNV-TSK-${currentYear}-${Date.now().toString().slice(-4)}`;
        }
      }

      const newTask = {
        id: `task-${Date.now()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`,
        task_id: formattedTaskId,
        title: cleanTitle,
        task_name: cleanTitle,
        category: cleanCategory,
        departments,
        department: departments[0] || (body.department || 'General Administration').trim(),
        leads,
        files,
        links,
        pre_deadline: body.pre_deadline || null,
        deadline: body.deadline,
        due_date: body.deadline || body.due_date,
        expected_output: sanitizeGlobalMultiLine(body.expected_output || ''),
        description: cleanDesc,
        priority: TASK_PRIORITIES.includes(body.priority) ? body.priority : 'MEDIUM',
        assigned_date: body.assigned_date || new Date().toISOString(),
        approval_status: body.approval_status === 'draft' ? 'draft' : 'assigned',
        proposed: proposal,
        approvalStatus: proposal ? 'pending_approval' : body.approval_status === 'draft' ? 'draft' : 'approved',
        visibility: ['public', 'individual'].includes(visibility) ? visibility : 'team',
        points: Math.max(0, Number(body.points) || 0),
        hours: Math.round(Math.max(0, Number(body.hours ?? body.duration_hours ?? 0) || 0) * 100) / 100,
        subtasks: [],
        status: body.status && TASK_STATUSES.includes(body.status) ? body.status : (body.status === 'TODO' ? 'TODO' : 'NOT_STARTED'),
        seen_status: 'not_seen',
        seen_at: null,
        completion_remarks: '',
        supporting_documents: [],
        creator_id: user.id,
        creator_name: user.full_name || user.username || 'Master Administrator',
        creator_role: user.role,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        completed_at: null
      };

      if (!proposal && newTask.visibility === 'individual' && !assignees.length) {
        return sendJson(res, 400, { error: 'Select at least one volunteer.' });
      }
      portal.setAssignments(newTask, assignees, user);
      inMemoryTasks.unshift(newTask);
      if (!await syncTasksToStorage()) return storageFailure();

      newTask.warning_level = computeTaskWarning(newTask);
      return sendJson(res, 201, { ok: true, task: newTask });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
    }
  }

  // --- Dynamic Single Task Routes: /api/tasks/:id, /api/tasks/:id/status ---
  if (pathname.startsWith('/api/tasks/')) {
    if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT') {
      getTaskReqRawBody(req);
    }

    const segments = pathname.replace('/api/tasks/', '').split('/');
    const taskId = decodeURIComponent(segments[0]);
    const subAction = segments[1] || '';

    await syncTasksFromStorage();

    const taskIdx = inMemoryTasks.findIndex(t => t.id === taskId || t.task_id === taskId);
    if (taskIdx === -1) {
      if (req.method === 'DELETE' && !subAction) {
        deletedTaskIds.add(taskId);
        if (!await syncTasksToStorage()) return storageFailure();
        return sendJson(res, 200, { ok: true, message: 'Task removed successfully', alreadyDeleted: true });
      }
      return sendJson(res, 404, { ok: false, error: 'Task not found with ID: ' + taskId });
    }

    const task = inMemoryTasks[taskIdx];
    if (task.proposed || ['individual', 'public'].includes(task.visibility)) {
      const viewer = await getAuthUser(req);
      const admin = viewer && ['master_admin', 'admin'].includes(viewer.role);
      const member = viewer && (portal.assigned(task, viewer) || task.leads?.some(l => l.id === viewer.id) ||
        task.subtasks?.some(s => s.assignees?.some(a => a.id === viewer.id)));
      if (!admin && (task.approvalStatus !== 'approved' || task.approval_status === 'draft' || !member)) {
        return sendJson(res, 403, { error: 'Access denied.' });
      }
    }
    // GET /api/tasks/:id/subtasks
    // POST /api/tasks/:id/subtasks
    // PATCH /api/tasks/:id/subtasks/:subtaskId
    // PATCH /api/tasks/:id/subtasks/:subtaskId/member-status
    // DELETE /api/tasks/:id/subtasks/:subtaskId

    if (subAction === 'subtasks') {
      const user = await getAuthUser(req);

      if (!user) {
        return sendJson(res, 401, {
          ok: false,
          error: 'Authentication required'
        });
      }

      const currentTask = inMemoryTasks[taskIdx];
      const isAdmin = user.role === 'master_admin' || user.role === 'admin';
      const isCreator = !currentTask.proposed && currentTask.creator_id === user.id;
      const isLead = Array.isArray(currentTask.leads) && currentTask.leads.some(l => l.id === user.id || l.username === user.username);
      const isAssignee = currentTask.assignee_id === user.id || (Array.isArray(currentTask.assignees) && currentTask.assignees.some(a => a.id === user.id || a.username === user.username));
      const isDeptMember = user.department && Array.isArray(currentTask.departments) && currentTask.departments.some(d => d && d.toLowerCase().trim() === user.department.toLowerCase().trim());

      const subtasks = Array.isArray(currentTask.subtasks)
        ? currentTask.subtasks
        : [];

      // GET subtasks
      if (req.method === 'GET') {
        if (!isAdmin && !isCreator && !isLead && !isAssignee && !isDeptMember) {
          return sendJson(res, 403, { ok: false, error: 'Access denied' });
        }

        const filteredSubtasks = (!isAdmin && !isCreator && !isLead)
          ? subtasks.filter(s => s.approval_status !== 'draft')
          : subtasks;

        return sendJson(res, 200, {
          ok: true,
          subtasks: filteredSubtasks
        });
      }

      // POST new subtask (Master Admin or Task Lead)
      if (req.method === 'POST') {
        if (!isAdmin && !isCreator && !isLead) {
          return sendJson(res, 403, { ok: false, error: 'Access denied: Admin or Task Lead role required to add subtasks' });
        }

        try {
          const bodyStr = await getTaskReqRawBody(req);
          const body = JSON.parse(bodyStr || '{}');
          const title = (body.title || '').trim();

          if (!title) {
            return sendJson(res, 400, {
              ok: false,
              error: 'Subtask title is required'
            });
          }

          const assigned_date = body.assigned_date || new Date().toISOString().split('T')[0];
          const due_date = body.due_date || body.deadline || null;
          const priority = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(body.priority) ? body.priority : 'MEDIUM';
          const points = Math.max(0, parseInt(body.points, 10) || 0);
          const description = (body.description || '').trim();
          const expected_output = (body.expected_output || '').trim();
          const approval_status = body.approval_status === 'draft' ? 'draft' : 'assigned';

          // Multi-assignees for subtask
          const rawAssignees = Array.isArray(body.assignees) ? body.assignees : (body.assignee_id ? [{ id: body.assignee_id, name: body.assignee_name }] : []);
          const subtaskAssignees = rawAssignees.map(a => ({
            id: a.id || a.username,
            name: a.name || a.full_name || a.username || 'Volunteer',
            username: a.username || '',
            district: a.district || a.district_name || 'Tamil Nadu',
            department: a.department || '',
            email: a.email || '',
            status: a.status || 'NOT_STARTED',
            completed_at: a.completed_at || null
          }));

          const newSubtask = {
            id: `subtask-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            subtask_id: `SUB-${String(subtasks.length + 1).padStart(3, '0')}`,
            title,
            assigned_date,
            due_date,
            priority,
            points,
            description,
            expected_output,
            approval_status,
            assignees: subtaskAssignees,
            status: 'NOT_STARTED',
            completed: false,
            created_by_id: user.id,
            created_by_name: user.full_name || user.username || (isAdmin ? 'Master Administrator' : 'Task Lead'),
            created_by_role: isAdmin ? 'master_admin' : 'task_lead',
            created_at: new Date().toISOString(),
            completed_at: null
          };

          currentTask.subtasks = subtasks;
          currentTask.subtasks.push(newSubtask);
          currentTask.updated_at = new Date().toISOString();

          if (!await syncTasksToStorage()) return storageFailure();

          return sendJson(res, 201, {
            ok: true,
            subtask: newSubtask,
            subtasks: currentTask.subtasks
          });
        } catch (err) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Invalid JSON: ' + err.message
          });
        }
      }

      const subtaskId = decodeURIComponent(segments[2] || '');
      const subtaskIndex = subtasks.findIndex(s => s.id === subtaskId);

      if (subtaskIndex === -1) {
        return sendJson(res, 404, {
          ok: false,
          error: 'Subtask not found'
        });
      }

      const subtask = subtasks[subtaskIndex];
      const subAction3 = segments[3] || '';

      // PATCH /api/tasks/:id/subtasks/:subtaskId/member-status (Individual member marks their completion status)
      if (req.method === 'PATCH' && subAction3 === 'member-status') {
        try {
          const bodyStr = await getTaskReqRawBody(req);
          const body = JSON.parse(bodyStr || '{}');
          const newStatus = (body.status || '').toUpperCase();
          if (!['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'].includes(newStatus)) {
            return sendJson(res, 400, {
              ok: false,
              error: 'Invalid status. Must be NOT_STARTED, IN_PROGRESS, or COMPLETED'
            });
          }

          if (!Array.isArray(subtask.assignees)) {
            subtask.assignees = [];
          }

          let memberAssignee = subtask.assignees.find(a => a.id === user.id || a.username === user.username);
          if (!memberAssignee && (isAdmin || isCreator || isLead)) {
            // Admin or lead can register or update their own tracking
            memberAssignee = {
              id: user.id,
              name: user.full_name || user.username || 'Staff',
              username: user.username || '',
              district: user.district_name || user.district || 'Tamil Nadu',
              department: user.department || '',
              email: user.email || '',
              status: newStatus,
              completed_at: newStatus === 'COMPLETED' ? new Date().toISOString() : null
            };
            subtask.assignees.push(memberAssignee);
          } else if (!memberAssignee) {
            // Check if user is in task assignees or leads
            if (isAssignee || isLead || isDeptMember) {
              memberAssignee = {
                id: user.id,
                name: user.full_name || user.username || 'Volunteer',
                username: user.username || '',
                district: user.district_name || user.district || 'Tamil Nadu',
                department: user.department || '',
                email: user.email || '',
                status: newStatus,
                completed_at: newStatus === 'COMPLETED' ? new Date().toISOString() : null
              };
              subtask.assignees.push(memberAssignee);
            } else {
              return sendJson(res, 403, { ok: false, error: 'You are not assigned to this subtask' });
            }
          } else {
            memberAssignee.status = newStatus;
            memberAssignee.completed_at = newStatus === 'COMPLETED' ? new Date().toISOString() : null;
          }

          // Dynamic Subtask Rollup:
          // If all assignees are COMPLETED, overall subtask becomes COMPLETED.
          const totalAssignees = subtask.assignees.length;
          const completedAssignees = subtask.assignees.filter(a => a.status === 'COMPLETED').length;
          if (totalAssignees > 0 && completedAssignees === totalAssignees) {
            subtask.status = 'COMPLETED';
            subtask.completed = true;
            subtask.completed_at = new Date().toISOString();
          } else if (subtask.assignees.some(a => a.status === 'IN_PROGRESS' || a.status === 'COMPLETED')) {
            subtask.status = 'IN_PROGRESS';
            subtask.completed = false;
            subtask.completed_at = null;
          } else {
            subtask.status = 'NOT_STARTED';
            subtask.completed = false;
            subtask.completed_at = null;
          }

          currentTask.updated_at = new Date().toISOString();
          if (!await syncTasksToStorage()) return storageFailure();

          return sendJson(res, 200, {
            ok: true,
            subtask,
            member_status: memberAssignee
          });
        } catch (err) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Invalid JSON: ' + err.message
          });
        }
      }

      // PATCH subtask status, approval, or completion
      if (req.method === 'PATCH' && !subAction3) {
        const isSubtaskAssignee = Array.isArray(subtask.assignees) && subtask.assignees.some(a => a.id === user.id || a.username === user.username);
        if (!isAdmin && !isCreator && !isLead && !isAssignee && !isSubtaskAssignee) {
          return sendJson(res, 403, { ok: false, error: 'Access denied' });
        }

        try {
          const bodyStr = await getTaskReqRawBody(req);
          const body = JSON.parse(bodyStr || '{}');

          if (!isAdmin && !isCreator && !isLead && (isAssignee || isSubtaskAssignee)) {
            // Volunteer updates status
            if (body.status !== undefined) {
              const allowedVolunteerStatuses = ['IN_PROGRESS', 'SUBMITTED_FOR_REVIEW', 'NOT_STARTED', 'COMPLETED'];
              if (!allowedVolunteerStatuses.includes(body.status)) {
                return sendJson(res, 400, {
                  ok: false,
                  error: 'Invalid status transition for volunteer'
                });
              }
              subtask.status = body.status;
              subtask.completed = (body.status === 'COMPLETED');
              subtask.completed_at = subtask.completed ? new Date().toISOString() : null;

              // Also reflect in member's assignee record
              if (Array.isArray(subtask.assignees)) {
                const mem = subtask.assignees.find(a => a.id === user.id || a.username === user.username);
                if (mem) {
                  mem.status = body.status;
                  mem.completed_at = subtask.completed_at;
                }
              }
            }
          } else {
            // Admin / Creator / Task Lead updates
            if (body.title !== undefined && body.title.trim()) {
              subtask.title = body.title.trim();
            }
            if (body.assigned_date !== undefined) {
              subtask.assigned_date = body.assigned_date;
            }
            if (body.due_date !== undefined || body.deadline !== undefined) {
              subtask.due_date = body.due_date || body.deadline;
            }
            if (body.priority !== undefined && ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(body.priority)) {
              subtask.priority = body.priority;
            }
            if (body.points !== undefined) {
              subtask.points = Math.max(0, parseInt(body.points, 10) || 0);
            }
            if (body.description !== undefined) {
              subtask.description = body.description.trim();
            }
            if (body.expected_output !== undefined) {
              subtask.expected_output = body.expected_output.trim();
            }
            if (body.approval_status !== undefined) {
              subtask.approval_status = body.approval_status === 'draft' ? 'draft' : 'assigned';
            }
            if (Array.isArray(body.assignees)) {
              subtask.assignees = body.assignees.map(a => ({
                id: a.id || a.username,
                name: a.name || a.full_name || a.username || 'Volunteer',
                username: a.username || '',
                district: a.district || a.district_name || 'Tamil Nadu',
                department: a.department || '',
                email: a.email || '',
                status: a.status || 'NOT_STARTED',
                completed_at: a.completed_at || null
              }));
            }

            if (body.status !== undefined) {
              const validStatuses = ['NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED_FOR_REVIEW', 'COMPLETED', 'REWORK_REQUIRED', 'CANCELLED'];
              if (validStatuses.includes(body.status)) {
                subtask.status = body.status;
                if (body.status === 'COMPLETED') {
                  subtask.completed = true;
                  subtask.completed_at = new Date().toISOString();
                  if (Array.isArray(subtask.assignees)) {
                    subtask.assignees.forEach(a => {
                      a.status = 'COMPLETED';
                      a.completed_at = subtask.completed_at;
                    });
                  }
                } else {
                  subtask.completed = false;
                  subtask.completed_at = null;
                }
              }
            } else if (body.completed !== undefined) {
              subtask.completed = body.completed === true;
              subtask.completed_at = subtask.completed ? new Date().toISOString() : null;
              subtask.status = subtask.completed ? 'COMPLETED' : 'IN_PROGRESS';
            }
          }

          currentTask.updated_at = new Date().toISOString();
          if (!await syncTasksToStorage()) return storageFailure();

          return sendJson(res, 200, {
            ok: true,
            subtask
          });
        } catch (err) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Invalid JSON: ' + err.message
          });
        }
      }

      // DELETE subtask (Master Admin or Task Lead)
      if (req.method === 'DELETE') {
        if (!isAdmin && !isCreator && !isLead) {
          return sendJson(res, 403, { ok: false, error: 'Access denied: Admin or Task Lead role required to delete subtasks' });
        }

        const removed = subtasks.splice(subtaskIndex, 1)[0];
        currentTask.updated_at = new Date().toISOString();

        if (!await syncTasksToStorage()) return storageFailure();

        return sendJson(res, 200, {
          ok: true,
          message: 'Subtask deleted',
          subtask: removed
        });
      }
    }

    // POST /api/tasks/:id/assignees (Add members to task - Master Admin or Task Lead)
    if (req.method === 'POST' && subAction === 'assignees') {
      const user = await getAuthUser(req);
      if (!user) {
        return sendJson(res, 401, { ok: false, error: 'Authentication required' });
      }

      const currentTask = inMemoryTasks[taskIdx];
      const isAdmin = user.role === 'master_admin' || user.role === 'admin';
      const isCreator = !currentTask.proposed && currentTask.creator_id === user.id;
      const isLead = Array.isArray(currentTask.leads) && currentTask.leads.some(l => l.id === user.id || l.username === user.username);

      if (!isAdmin && !isCreator && !isLead) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Admin or Task Lead role required to assign members' });
      }

      try {
        const bodyStr = await getTaskReqRawBody(req);
        const body = JSON.parse(bodyStr || '{}');
        const newMembers = Array.isArray(body.assignees) ? body.assignees : (body.assignee ? [body.assignee] : []);
        if (newMembers.length === 0) {
          return sendJson(res, 400, { ok: false, error: 'No members provided to assign' });
        }

        if (!Array.isArray(currentTask.assignees)) {
          currentTask.assignees = currentTask.assignee_id ? [{
            id: currentTask.assignee_id,
            name: currentTask.assignee_name || 'Volunteer',
            district: currentTask.assignee_district || '',
            wing: currentTask.assignee_wing || '',
            email: currentTask.assignee_email || ''
          }] : [];
        }

        const members = [...currentTask.assignees];
        const existingIds = new Set(currentTask.assignees.map(a => a.id));
        newMembers.forEach(m => {
          if (m && m.id && !existingIds.has(m.id)) {
            existingIds.add(m.id);
            members.push({
              id: m.id,
              name: m.name || m.full_name || m.username || 'Volunteer',
              username: m.username || '',
              district: m.district_name || m.district || 'Tamil Nadu',
              wing: m.wing_name || m.wing_to_join || m.wing || '',
              department: m.department || '',
              email: m.email || '',
              phone: m.phone || '',
              assigned_by: user.id,
              assigned_by_name: user.full_name || user.username,
              assigned_at: new Date().toISOString()
            });
          }
        });

        portal.setAssignments(currentTask, members, user);
        currentTask.updated_at = new Date().toISOString();
        if (!await syncTasksToStorage()) return storageFailure();

        return sendJson(res, 200, { ok: true, task: currentTask, assignees: currentTask.assignees });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
      }
    }

    if (req.method === 'PATCH' && subAction === 'status') {
      const user = await getAuthUser(req);
      if (!user) {
        return sendJson(res, 401, { ok: false, error: 'Authentication required' });
      }

      const currentTask = inMemoryTasks[taskIdx];
      const isAssignee = currentTask.assignee_id === user.id || (Array.isArray(currentTask.assignees) && currentTask.assignees.some(a => a.id === user.id || a.username === user.username));
      const isLead = Array.isArray(currentTask.leads) && currentTask.leads.some(l => l.id === user.id || l.username === user.username);
      const isDeptMember = user.department && Array.isArray(currentTask.departments) && currentTask.departments.some(d => d && d.toLowerCase().trim() === user.department.toLowerCase().trim());
      const isSubtaskAssignee = Array.isArray(currentTask.subtasks) && currentTask.subtasks.some(s => Array.isArray(s.assignees) && s.assignees.some(a => a.id === user.id || a.username === user.username));
      const isCreator = currentTask.creator_id === user.id;
      const isAdmin = user.role === 'master_admin' || user.role === 'admin';

      if (!isAssignee && !isLead && !isDeptMember && !isSubtaskAssignee && !isCreator && !isAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden: You do not have permission to update this task status' });
      }

      try {
        const bodyStr = await getTaskReqRawBody(req);
        const body = JSON.parse(bodyStr || '{}');
        if (!body.status || !TASK_STATUSES.includes(body.status)) {
          return sendJson(res, 400, {
            ok: false,
            error: `Invalid status. Must be one of: ${TASK_STATUSES.join(', ')}`
          });
        }

        currentTask.status = body.status;
        currentTask.updated_at = new Date().toISOString();
        if (body.status === 'COMPLETED') {
          currentTask.completed_at = new Date().toISOString();
        } else {
          currentTask.completed_at = null;
        }

        if (!await syncTasksToStorage()) return storageFailure();

        return sendJson(res, 200, { ok: true, task: currentTask });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
      }
    }

    // PATCH /api/tasks/:id/approval (Update draft -> assigned)
    if (req.method === 'PATCH' && subAction === 'approval') {
      const user = await getAuthUser(req);
      if (!user || (user.role !== 'master_admin' && user.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required to update task approval' });
      }

      const currentTask = inMemoryTasks[taskIdx];
      if (currentTask.proposed) return sendJson(res, 409, { error: 'Review this request in Task Coordination.' });
      try {
        const bodyStr = await getTaskReqRawBody(req);
        const body = JSON.parse(bodyStr || '{}');
        if (body.approval_status && (body.approval_status === 'draft' || body.approval_status === 'assigned')) {
          currentTask.approval_status = body.approval_status;
          currentTask.approvalStatus = body.approval_status === 'draft' ? 'draft' : 'approved';
          if (body.approval_status === 'assigned') {
            for (const a of currentTask.assignees || []) {
              a.assigned_at = new Date().toISOString();
              a.isSeen = false;
              a.viewedAt = null;
            }
          }
        }
        currentTask.updated_at = new Date().toISOString();
        if (!await syncTasksToStorage()) return storageFailure();
        return sendJson(res, 200, { ok: true, task: currentTask });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
      }
    }

    // POST /api/tasks/:id/seen (WhatsApp-style seen status)
    if (req.method === 'POST' && subAction === 'seen') {
      const user = await getAuthUser(req);
      if (!user) {
        return sendJson(res, 401, { ok: false, error: 'Authentication required' });
      }

      const currentTask = inMemoryTasks[taskIdx];
      const isAssignee = currentTask.assignee_id === user.id || (Array.isArray(currentTask.assignees) && currentTask.assignees.some(a => a.id === user.id || a.username === user.username));
      const isLead = Array.isArray(currentTask.leads) && currentTask.leads.some(l => l.id === user.id || l.username === user.username);
      const isDeptMember = user.department && Array.isArray(currentTask.departments) && currentTask.departments.some(d => d && d.toLowerCase().trim() === user.department.toLowerCase().trim());
      const isSubtaskAssignee = Array.isArray(currentTask.subtasks) && currentTask.subtasks.some(s => Array.isArray(s.assignees) && s.assignees.some(a => a.id === user.id || a.username === user.username));
      const isAdmin = user.role === 'master_admin' || user.role === 'admin';

      if (!isAssignee && !isLead && !isDeptMember && !isSubtaskAssignee && !isAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Access denied' });
      }

      // Mark seen status
      const assignment = portal.assigned(currentTask, user);
      if (assignment && !assignment.isSeen) {
        assignment.isSeen = true;
        assignment.viewedAt = new Date().toISOString();
      }
      if (isAssignee || isLead || isDeptMember || isSubtaskAssignee) {
        currentTask.seen_status = 'seen';
        if (!currentTask.seen_at) {
          currentTask.seen_at = new Date().toISOString();
        }
        currentTask.seen_by_name = user.full_name || user.username || 'Volunteer';
      }

      currentTask.updated_at = new Date().toISOString();
      if (!await syncTasksToStorage()) return storageFailure();
      return sendJson(res, 200, { ok: true, task: currentTask });
    }

    // POST /api/tasks/:id/remarks (Completion Remarks - Master Admin)
    if (req.method === 'POST' && subAction === 'remarks') {
      const user = await getAuthUser(req);
      if (!user || (user.role !== 'master_admin' && user.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required for completion remarks' });
      }

      const currentTask = inMemoryTasks[taskIdx];
      if (currentTask.status !== 'COMPLETED') {
        return sendJson(res, 400, { ok: false, error: 'Completion remarks can only be provided when task is completed' });
      }

      try {
        const bodyStr = await getTaskReqRawBody(req);
        const body = JSON.parse(bodyStr || '{}');
        currentTask.completion_remarks = (body.remarks || '').trim();
        currentTask.updated_at = new Date().toISOString();
        if (!await syncTasksToStorage()) return storageFailure();
        return sendJson(res, 200, { ok: true, task: currentTask });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
      }
    }

    // POST /api/tasks/:id/documents/:docId/open (Mark document opened/seen by recipient)
    const docId = segments[2] ? decodeURIComponent(segments[2]) : '';
    if (req.method === 'POST' && subAction === 'documents' && docId) {
      const user = await getAuthUser(req);
      if (!user) {
        return sendJson(res, 401, { ok: false, error: 'Authentication required' });
      }

      const currentTask = inMemoryTasks[taskIdx];
      const isAssignee = currentTask.assignee_id === user.id;
      const isAdmin = user.role === 'master_admin' || user.role === 'admin';

      if (!isAssignee && !isAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Access denied' });
      }

      if (!Array.isArray(currentTask.supporting_documents)) {
        currentTask.supporting_documents = [];
      }

      const targetDoc = currentTask.supporting_documents.find(d => d.id === docId);
      if (!targetDoc) {
        return sendJson(res, 404, { ok: false, error: 'Document not found' });
      }

      // Mark seen only if opener is the opposite person (not the uploader)
      if (targetDoc.uploaded_by_id !== user.id) {
        targetDoc.seen_by_recipient = true;
        targetDoc.seen_at = new Date().toISOString();
        targetDoc.seen_by_name = user.full_name || user.username || (isAdmin ? 'Master Administrator' : 'Volunteer');
        targetDoc.seen_by_role = isAdmin ? 'admin' : 'volunteer';
        currentTask.updated_at = new Date().toISOString();
        if (!await syncTasksToStorage()) return storageFailure();
      }

      return sendJson(res, 200, { ok: true, task: currentTask, document: targetDoc });
    }

    // POST /api/tasks/:id/documents (Bidirectional Supporting Documents Upload)
    if (req.method === 'POST' && subAction === 'documents' && !docId) {
      const user = await getAuthUser(req);
      if (!user) {
        return sendJson(res, 401, { ok: false, error: 'Authentication required' });
      }

      const currentTask = inMemoryTasks[taskIdx];
      const isAssignee = currentTask.assignee_id === user.id;
      const isAdmin = user.role === 'master_admin' || user.role === 'admin';

      if (!isAssignee && !isAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Only assignee or admin can upload documents' });
      }

      try {
        const bodyStr = await getTaskReqRawBody(req);
        const body = JSON.parse(bodyStr || '{}');
        if (!body.name) {
          return sendJson(res, 400, { ok: false, error: 'Document name is required' });
        }

        const doc = {
          id: `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          name: body.name.trim(),
          size: Number(body.size) || 0,
          type: body.type || 'application/octet-stream',
          data: body.data || '',
          uploaded_by: user.full_name || user.username || (isAdmin ? 'Master Administrator' : 'Volunteer'),
          uploaded_by_id: user.id,
          uploaded_role: isAdmin ? 'admin' : 'volunteer',
          created_at: new Date().toISOString(),
          seen_by_recipient: false,
          seen_at: null,
          seen_by_name: null,
          seen_by_role: null
        };

        if (!Array.isArray(currentTask.supporting_documents)) {
          currentTask.supporting_documents = [];
        }
        currentTask.supporting_documents.push(doc);
        currentTask.updated_at = new Date().toISOString();
        if (!await syncTasksToStorage()) return storageFailure();

        return sendJson(res, 200, { ok: true, task: currentTask, document: doc });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
      }
    }

    // GET /api/tasks/:id/documents (Fetch Supporting Documents)
    if (req.method === 'GET' && subAction === 'documents') {
      const user = await getAuthUser(req);
      if (!user) {
        return sendJson(res, 401, { ok: false, error: 'Authentication required' });
      }
      const currentTask = inMemoryTasks[taskIdx];
      const isAssignee = currentTask.assignee_id === user.id;
      const isAdmin = user.role === 'master_admin' || user.role === 'admin';

      if (!isAssignee && !isAdmin) {
        return sendJson(res, 403, { ok: false, error: 'Access denied' });
      }

      return sendJson(res, 200, {
        ok: true,
        documents: Array.isArray(currentTask.supporting_documents) ? currentTask.supporting_documents : []
      });
    }

    // PUT/PATCH /api/tasks/:id (Admin or Task Lead edits task details)
    if ((req.method === 'PUT' || req.method === 'PATCH') && !subAction) {
      const user = await getAuthUser(req);
      const currentTask = inMemoryTasks[taskIdx];
      const isAdmin = user && (user.role === 'master_admin' || user.role === 'admin');
      const isLead = user && Array.isArray(currentTask.leads) && currentTask.leads.some(l => l.id === user.id || l.username === user.username);
      if (!isAdmin && !isLead) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Admin or Task Lead required to edit tasks' });
      }
      try {
        const bodyStr = await getTaskReqRawBody(req);
        const body = JSON.parse(bodyStr || '{}');
        if (body.title !== undefined) {
          const ct = sanitizeGlobalSingleLine(body.title);
          if (!ct || ct.length < 3 || ct.length > 160) {
            return sendJson(res, 400, { ok: false, error: 'Task title must be between 3 and 160 characters.', field: 'title' });
          }
          currentTask.title = ct;
          currentTask.task_name = ct;
        }
        if (body.category !== undefined) currentTask.category = sanitizeGlobalSingleLine(body.category).slice(0, 80) || 'General Operations';
        if (body.description !== undefined) {
          const cd = sanitizeGlobalMultiLine(body.description);
          if (!cd || cd.length < 5 || cd.length > 4000) {
            return sendJson(res, 400, { ok: false, error: 'Task description must be between 5 and 4,000 characters.', field: 'description' });
          }
          currentTask.description = cd;
        }
        if (Array.isArray(body.departments)) {
          currentTask.departments = body.departments.filter(Boolean);
          currentTask.department = currentTask.departments[0] || currentTask.department || 'General';
        }
        if (Array.isArray(body.leads)) currentTask.leads = body.leads;
        if (body.visibility !== undefined && (!isAdmin || !['public', 'individual', 'team'].includes(body.visibility))) {
          return sendJson(res, 400, { error: 'Invalid visibility.' });
        }
        if (body.visibility) currentTask.visibility = body.visibility;
        if (currentTask.proposed && currentTask.visibility === 'team') {
          return sendJson(res, 400, { error: 'Choose public or individual visibility.' });
        }
        if (body.review) {
          if (!isAdmin || currentTask.approvalStatus !== 'pending_approval' || !['approve', 'reject'].includes(body.review)) {
            return sendJson(res, 409, { error: 'Only pending requests can be reviewed by an admin.' });
          }
          currentTask.approvalStatus = body.review === 'approve' ? 'approved' : 'rejected';
          currentTask.rejection_reason = body.review === 'reject' ? String(body.reason || '').trim().slice(0, 1000) : '';
          currentTask.reviewedAt = new Date().toISOString();
          currentTask.reviewedBy = user.id;
        }
        if (currentTask.visibility === 'public') {
          currentTask.leads = [];
          portal.setAssignments(currentTask, [], user);
        } else if (Array.isArray(body.assignees)) {
          portal.setAssignments(currentTask, body.assignees, user);
        }
        if (currentTask.approvalStatus === 'approved' && currentTask.visibility === 'individual' && !currentTask.assignees.length) {
          return sendJson(res, 400, { error: 'Select at least one volunteer.' });
        }
        if (['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(body.priority)) currentTask.priority = body.priority;
        if (body.pre_deadline !== undefined) currentTask.pre_deadline = body.pre_deadline || null;
        if (body.deadline !== undefined) {
          if (!body.deadline || isNaN(new Date(body.deadline).getTime())) return sendJson(res, 400, { error: 'Enter a valid deadline.' });
          currentTask.deadline = currentTask.due_date = body.deadline;
        }
        if (body.points !== undefined) {
          const pts = Number(body.points);
          if (!Number.isFinite(pts) || pts < 0 || pts > 100000) {
            return sendJson(res, 400, { ok: false, error: 'Task points must be between 0 and 100,000.', field: 'points' });
          }
          currentTask.points = pts;
        }
        if (body.hours !== undefined) {
          const hrs = Number(body.hours);
          if (!Number.isFinite(hrs) || hrs < 0 || hrs > 1000) {
            return sendJson(res, 400, { ok: false, error: 'Work hours must be between 0 and 1,000.', field: 'hours' });
          }
          currentTask.hours = Math.round(hrs * 100) / 100;
        }
        if (Array.isArray(body.files)) currentTask.files = body.files;
        if (Array.isArray(body.links)) {
          for (const l of body.links) {
            const rawUrl = String((l && l.url) || '').trim();
            if (!rawUrl) continue;
            try {
              const u = new URL(rawUrl);
              if (u.protocol !== 'http:' && u.protocol !== 'https:') {
                return sendJson(res, 400, { ok: false, error: 'Attachment links must start with http:// or https://', field: 'links' });
              }
            } catch {
              return sendJson(res, 400, { ok: false, error: 'Invalid link URL in task attachments.', field: 'links' });
            }
          }
          currentTask.links = body.links;
        }
        currentTask.updated_at = new Date().toISOString();
        if (!await syncTasksToStorage()) return storageFailure();
        return sendJson(res, 200, { ok: true, task: currentTask });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON: ' + err.message });
      }
    }

    // DELETE /api/tasks/:id (Admin removes task)
    if (req.method === 'DELETE' && !subAction) {
      const user = await getAuthUser(req);
      if (!user || (user.role !== 'master_admin' && user.role !== 'admin')) {
        return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required to delete tasks' });
      }

      const removed = inMemoryTasks.splice(taskIdx, 1)[0];
      deletedTaskIds.add(taskId);
      if (removed) {
        if (removed.id) deletedTaskIds.add(removed.id);
        if (removed.task_id) deletedTaskIds.add(removed.task_id);
      }
      if (!await syncTasksToStorage()) return storageFailure();
      return sendJson(res, 200, { ok: true, message: 'Task removed successfully', task: removed });
    }
  }

  // =========================================================================
  // CERTIFICATE MANAGEMENT ROUTES
  // =========================================================================

  // Serve static certificate template uploads
  if (pathname.startsWith('/assets/templates/')) {
    const filename = path.basename(pathname);
    const templateFilePath = path.join(__dirname, 'assets', 'templates', filename);
    if (fs.existsSync(templateFilePath) && fs.statSync(templateFilePath).isFile()) {
      const ext = path.extname(templateFilePath).toLowerCase();
      const contentType = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=86400' });
      return fs.createReadStream(templateFilePath).pipe(res);
    }
  }

  // --- GET /api/certificates/templates (List all configured templates with event stats) ---
  if (req.method === 'GET' && pathname === '/api/certificates/templates') {
    await Promise.all([syncEventsFromStorage(), syncCertificateTemplatesFromStorage()]);
    const authUser = await getAuthUser(req);
    if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
      return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required' });
    }

    const results = inMemoryCertificateTemplates.map(tmpl => {
      const evt = inMemoryEvents.find(e => e.id === tmpl.event_id) || {};
      const regCount = inMemoryEventRegistrations.filter(r => r.event_id === tmpl.event_id).length;
      return {
        id: tmpl.id,
        event_id: tmpl.event_id,
        event_title: evt.title || tmpl.event_title || 'Unnamed Event',
        event_date: evt.start_date || tmpl.event_date || '',
        event_district: evt.district || tmpl.event_district || '',
        image_url: tmpl.image_url,
        name_position: tmpl.name_position,
        qr_position: tmpl.qr_position,
        status: tmpl.status || 'DRAFT',
        registered_count: regCount,
        published_at: tmpl.published_at || null,
        created_at: tmpl.created_at || new Date().toISOString(),
        updated_at: tmpl.updated_at || new Date().toISOString()
      };
    });

    return sendJson(res, 200, { ok: true, templates: results });
  }

  // --- GET /api/certificates/templates/:eventId (Get single event template details) ---
  if (req.method === 'GET' && pathname.startsWith('/api/certificates/templates/')) {
    const eventId = decodeURIComponent(pathname.replace('/api/certificates/templates/', '').trim());
    await Promise.all([syncEventsFromStorage(), syncCertificateTemplatesFromStorage()]);

    const tmpl = inMemoryCertificateTemplates.find(t => t.event_id === eventId);
    const evt = inMemoryEvents.find(e => e.id === eventId);
    const participants = inMemoryEventRegistrations.filter(r => r.event_id === eventId);

    if (!tmpl) {
      return sendJson(res, 404, {
        ok: false,
        error: 'No certificate template configured for this event',
        event: evt || null,
        registered_count: participants.length
      });
    }

    return sendJson(res, 200, {
      ok: true,
      template: tmpl,
      event: evt || null,
      registered_count: participants.length,
      participants: participants
    });
  }

  // --- DELETE /api/certificates/templates/:eventId (Delete Active/Draft Certificate Template - Admin) ---
  if (req.method === 'DELETE' && pathname.startsWith('/api/certificates/templates/')) {
    const eventIdOrTmplId = decodeURIComponent(pathname.replace('/api/certificates/templates/', '').trim());
    const authUser = await getAuthUser(req);
    if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
      return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required to delete certificates' });
    }

    await syncCertificateTemplatesFromStorage({ bypassCache: true });
    let removed = null;
    for (let i = inMemoryCertificateTemplates.length - 1; i >= 0; i--) {
      const t = inMemoryCertificateTemplates[i];
      if (t && (t.id === eventIdOrTmplId || t.event_id === eventIdOrTmplId)) {
        const [spliced] = inMemoryCertificateTemplates.splice(i, 1);
        if (!removed) removed = spliced;
        if (spliced?.id) deletedCertificateIds.add(spliced.id);
        if (spliced?.file_name) {
          try {
            const assetFile = path.join(__dirname, 'assets', 'templates', path.basename(spliced.file_name));
            if (fs.existsSync(assetFile)) fs.unlinkSync(assetFile);
          } catch (_e) { }
        }
      }
    }
    if (!removed) {
      return sendJson(res, 404, { ok: false, error: 'Certificate template not found.' });
    }

    if (!await syncCertificateTemplatesToStorage()) return storageFailure();
    return sendJson(res, 200, {
      ok: true,
      deleted_id: removed?.id || null,
      event_id: removed?.event_id || eventIdOrTmplId,
      message: `Certificate configuration for "${removed?.event_title || eventIdOrTmplId}" removed successfully.`
    });
  }

  // --- POST /api/certificates/templates (Save or Update Certificate Template - Admin) ---
  if (req.method === 'POST' && pathname === '/api/certificates/templates') {
    const authUser = await getAuthUser(req);
    if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
      return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required' });
    }

    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyStr || '{}');
        const { eventId, imageBase64, imageName, namePosition, qrPosition } = body;

        if (!eventId) {
          return sendJson(res, 400, { ok: false, error: 'Event ID is required', field: 'eventId' });
        }
        if (!namePosition || !qrPosition) {
          return sendJson(res, 400, { ok: false, error: 'Name and QR positions are required' });
        }

        await syncEventsFromStorage();
        await syncCertificateTemplatesFromStorage();

        const evt = inMemoryEvents.find(e => e.id === eventId);
        if (!evt) {
          return sendJson(res, 404, { ok: false, error: 'Event not found with ID: ' + eventId });
        }

        let finalImageUrl = '';

        if (IS_HOSTED && typeof imageBase64 === 'string' && imageBase64) {
          // Function-local files are not shared between Vercel requests.
          finalImageUrl = imageBase64;
        } else if (imageBase64 && typeof imageBase64 === 'string') {
          try {
            const ext = imageName ? path.extname(imageName) : '.png';
            const filename = `template-${eventId}-${Date.now()}${ext}`;
            const targetDir = path.join(__dirname, 'assets', 'templates');
            if (!fs.existsSync(targetDir)) {
              fs.mkdirSync(targetDir, { recursive: true });
            }
            const filePath = path.join(targetDir, filename);
            const rawBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
            fs.writeFileSync(filePath, Buffer.from(rawBase64, 'base64'));
            finalImageUrl = `/assets/templates/${filename}`;
          } catch (writeErr) {
            finalImageUrl = imageBase64;
          }
        } else {
          const existing = inMemoryCertificateTemplates.find(t => t.event_id === eventId);
          if (existing && existing.image_url) {
            finalImageUrl = existing.image_url;
          } else {
            return sendJson(res, 400, { ok: false, error: 'Template image file is required' });
          }
        }

        const existingIdx = inMemoryCertificateTemplates.findIndex(t => t.event_id === eventId);
        const templateRecord = {
          id: existingIdx !== -1 ? inMemoryCertificateTemplates[existingIdx].id : `cert-tmpl-${Date.now()}`,
          event_id: eventId,
          event_title: evt.title,
          event_date: evt.start_date,
          event_district: evt.district,
          event_category: normalizeEventCategory(body.eventCategory || body.event_category || evt.category, evt.title),
          certificate_type: sanitizeGlobalSingleLine(String(body.certificateType || body.certificate_type || 'Participation')) || 'Participation',
          image_url: finalImageUrl,
          name_position: namePosition,
          qr_position: qrPosition,
          status: existingIdx !== -1 ? (inMemoryCertificateTemplates[existingIdx].status || 'DRAFT') : 'DRAFT',
          published_at: existingIdx !== -1 ? inMemoryCertificateTemplates[existingIdx].published_at : null,
          created_at: existingIdx !== -1 ? inMemoryCertificateTemplates[existingIdx].created_at : new Date().toISOString(),
          updated_at: new Date().toISOString()
        };

        // Persist the layout and publication in the same versioned write.
        if (body.publish === true) {
          templateRecord.status = 'PUBLISHED';
          templateRecord.published_at = templateRecord.updated_at;
        }

        if (existingIdx !== -1) {
          inMemoryCertificateTemplates[existingIdx] = templateRecord;
        } else {
          inMemoryCertificateTemplates.push(templateRecord);
        }
        deletedCertificateIds.delete(templateRecord.id);

        if (!await syncCertificateTemplatesToStorage()) return storageFailure();

        return sendJson(res, 200, {
          ok: true,
          message: 'Certificate template configuration saved successfully',
          template: templateRecord
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON body: ' + err.message });
      }
    });
    return;
  }

  // --- POST /api/certificates/templates/:eventId/publish (Publish Certificates for Event - Admin) ---
  if (req.method === 'POST' && pathname.startsWith('/api/certificates/templates/') && pathname.endsWith('/publish')) {
    const eventId = decodeURIComponent(pathname.replace('/api/certificates/templates/', '').replace('/publish', '').trim());
    const authUser = await getAuthUser(req);
    if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
      return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required to publish certificates' });
    }

    await Promise.all([syncEventsFromStorage(), syncCertificateTemplatesFromStorage()]);

    const tmplIdx = inMemoryCertificateTemplates.findIndex(t => t.event_id === eventId);
    if (tmplIdx === -1) {
      return sendJson(res, 404, { ok: false, error: 'Please configure and save a certificate template first' });
    }

    inMemoryCertificateTemplates[tmplIdx].status = 'PUBLISHED';
    inMemoryCertificateTemplates[tmplIdx].published_at = new Date().toISOString();
    inMemoryCertificateTemplates[tmplIdx].updated_at = new Date().toISOString();

    if (!await syncCertificateTemplatesToStorage()) return storageFailure();

    return sendJson(res, 200, {
      ok: true,
      message: 'Certificates successfully published! Registered volunteers can now view and download their certificates.',
      template: inMemoryCertificateTemplates[tmplIdx]
    });
  }

  // --- POST /api/certificates/link (Admin: Phone-normalized certificate import & duplicate-safe linking) ---
  if (req.method === 'POST' && pathname === '/api/certificates/link') {
    const authUser = await getAuthUser(req);
    if (!authUser || (authUser.role !== 'master_admin' && authUser.role !== 'admin')) {
      return sendJson(res, 403, { ok: false, error: 'Access denied: Admin role required' });
    }
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyStr || '{}');
        const entries = Array.isArray(body.certificates) ? body.certificates : [body];
        await syncCertificateTemplatesFromStorage();
        const result = importLinkedCertificates(inMemoryLinkedCertificates, entries);
        if (!result.ok) {
          return sendJson(res, 400, { ok: false, error: result.error });
        }
        if (!await syncCertificateTemplatesToStorage()) return storageFailure();
        return sendJson(res, 200, {
          ok: true,
          imported_count: result.imported.length,
          skipped_duplicates: result.skipped_duplicates,
          certificates: result.imported
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid JSON body: ' + err.message });
      }
    });
    return;
  }

  // --- GET /api/certificates/my-certificates (Volunteer: List issued certificates) ---
  if (req.method === 'GET' && pathname === '/api/certificates/my-certificates') {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return sendJson(res, 401, { ok: false, error: 'Authentication required' });
    }

    await Promise.all([syncEventsFromStorage(), syncCertificateTemplatesFromStorage()]);

    // Find registrations belonging to authUser (user_id, email, name, or normalized phone)
    const myRegistrations = inMemoryEventRegistrations.filter(r => isUserMatchRegistration(authUser, r));

    const publishedCertificates = [];
    const seenCertKeys = new Set();
    const authPhoneKey = normalizePhoneKey(authUser.phone || '');

    for (const reg of myRegistrations) {
      const tmpl = inMemoryCertificateTemplates.find(t => t.event_id === reg.event_id && String(t.status || '').toUpperCase() === 'PUBLISHED');
      if (tmpl) {
        const evt = inMemoryEvents.find(e => e.id === reg.event_id) || {};
        const certType = tmpl.certificate_type || 'Participation';
        const dedupKey = buildCertificateDedupKey({
          normalizedPhone: reg.volunteer_phone || authPhoneKey || authUser.id,
          eventId: reg.event_id,
          certificateType: certType
        });
        if (seenCertKeys.has(dedupKey)) continue;
        seenCertKeys.add(dedupKey);
        const primaryAtt = Array.isArray(reg.attendees) && reg.attendees.length > 0
          ? (reg.attendees.find(a => a.is_primary) || reg.attendees[0])
          : null;
        const isCheckedIn = Boolean(primaryAtt ? primaryAtt.checked_in : (reg.checked_in || reg.status === 'ATTENDED'));
        const isCheckedOut = Boolean(primaryAtt ? primaryAtt.checked_out : reg.checked_out);
        publishedCertificates.push({
          registration_id: reg.id,
          event_id: reg.event_id,
          is_checked_in: isCheckedIn,
          is_checked_out: isCheckedOut,
          is_checkout_open: isCheckoutAutoOpen(evt),
          user_ticket_id: primaryAtt?.ticket_id || null,
          event_title: evt.title || tmpl.event_title || 'TNV Event',
          event_date: evt.start_date || tmpl.event_date || '',
          event_venue: evt.venue || 'Tamil Nadu',
          event_district: evt.district || tmpl.event_district || 'Tamil Nadu',
          event_category: normalizeEventCategory(tmpl.event_category || evt.category, evt.title || tmpl.event_title || ''),
          certificate_type: certType,
          volunteer_name: reg.volunteer_name || authUser.full_name,
          volunteer_email: reg.volunteer_email || authUser.email,
          image_url: tmpl.image_url,
          name_position: tmpl.name_position,
          qr_position: tmpl.qr_position,
          published_at: tmpl.published_at,
          registered_at: reg.registered_at
        });
      }
    }

    // Merge phone-linked imported certificates (e.g. legacy Medical Camp or Sevai Chemmal Award function)
    for (const linked of inMemoryLinkedCertificates) {
      const matchesPhone = authPhoneKey && phonesMatchNormalized(authPhoneKey, linked.normalized_phone);
      const matchesEmail = authUser.email && linked.volunteer_email && authUser.email.toLowerCase() === linked.volunteer_email;
      if (!matchesPhone && !matchesEmail) continue;
      if (seenCertKeys.has(linked.dedup_key)) continue;
      seenCertKeys.add(linked.dedup_key);
      publishedCertificates.push({
        registration_id: linked.registration_id,
        event_id: linked.event_id,
        event_title: linked.event_title,
        event_date: linked.event_date,
        event_venue: linked.event_venue,
        event_district: linked.event_district,
        event_category: linked.event_category || normalizeEventCategory('', linked.event_title),
        certificate_type: linked.certificate_type || 'Participation',
        volunteer_name: linked.volunteer_name || authUser.full_name,
        volunteer_email: linked.volunteer_email || authUser.email,
        image_url: linked.image_url,
        name_position: linked.name_position,
        qr_position: linked.qr_position,
        published_at: linked.published_at
      });
    }

    return sendJson(res, 200, { ok: true, certificates: publishedCertificates });
  }

  // --- GET /api/certificates/verify/:regId (Public Verification Endpoint for QR scans) ---
  if (req.method === 'GET' && pathname.startsWith('/api/certificates/verify/')) {
    const code = decodeURIComponent(pathname.replace('/api/certificates/verify/', '').trim());
    await Promise.all([syncEventsFromStorage({ bypassCache: true }), syncCertificateTemplatesFromStorage()]);

    let matchedReg = inMemoryEventRegistrations.find(r => r.id === code) || null;
    let matchedAtt = null;

    if (!matchedReg && code) {
      for (const reg of inMemoryEventRegistrations) {
        if (Array.isArray(reg.attendees)) {
          const foundAtt = reg.attendees.find(a => a && a.ticket_id === code);
          if (foundAtt) {
            matchedReg = reg;
            matchedAtt = foundAtt;
            break;
          }
        }
      }
    }

    if (!matchedReg) {
      return sendJson(res, 404, {
        ok: false,
        verified: false,
        error: 'Certificate registration ID or ticket ID not found or invalid'
      });
    }

    const evt = inMemoryEvents.find(e => e.id === matchedReg.event_id) || {};
    const tmpl = inMemoryCertificateTemplates.find(t => t.event_id === matchedReg.event_id);

    if (!tmpl || String(tmpl.status || '').toUpperCase() !== 'PUBLISHED') {
      return sendJson(res, 404, {
        ok: false,
        verified: false,
        error: 'Certificate template is not published or has been deleted.'
      });
    }

    return sendJson(res, 200, {
      ok: true,
      verified: true,
      certificate_id: matchedAtt?.ticket_id || matchedReg.id,
      recipient_name: matchedAtt?.name || matchedReg.volunteer_name || 'Volunteer',
      event_title: evt.title || tmpl?.event_title || 'TNV Event',
      event_date: evt.start_date || tmpl?.event_date || '',
      district: evt.district || tmpl?.event_district || 'Tamil Nadu',
      issued_by: 'Tamil Nadu Volunteers (TNV) State Core',
      verified_at: new Date().toISOString()
    });
  }

  // --- GET /api/districts ---
  if (req.method === 'GET' && pathname === '/api/districts') {
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600');
    if (supabaseBridge.isConfigured()) {
      try {
        const liveDistricts = await supabaseBridge.getDistricts();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ districts: liveDistricts }));
      } catch (err) {
        console.warn('Supabase districts fetch warning:', err.message);
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ districts: DISTRICTS }));
    return;
  }

  // --- GET /api/options ---
  if (req.method === 'GET' && pathname === '/api/options') {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=60');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({...OPTIONS, designations:(await phase1.designations()).map(r=>r.label)}));
    return;
  }

  // --- GET /api/constituencies ---
  if (req.method === 'GET' && pathname === '/api/constituencies') {
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    const districtId = parseInt(parsedUrl.query.district_id, 10);
    if (districtId && DISTRICT_CONSTITUENCIES[districtId]) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ district_id: districtId, constituencies: DISTRICT_CONSTITUENCIES[districtId] }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ constituencies_by_district: DISTRICT_CONSTITUENCIES }));
  }

  // --- GET /api/username-available (Step 2) ---
  if (req.method === 'GET' && pathname === '/api/username-available') {
    const u = (parsedUrl.query.u || '').toString();
    if (!u || !USERNAME_REGEX.test(u)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ available: false, reason: 'Invalid format' }));
      return;
    }

    if (supabaseBridge.isConfigured()) {
      try {
        const available = await supabaseBridge.checkUsernameAvailable(u);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ available: Boolean(available) }));
      } catch (err) {
        console.warn('Supabase username check fallback:', err.message);
        if (refuseHostedFallback(res, err, 'username check')) return;
      }
    }

    const exists = inMemoryProfiles.some(p => p.username.toLowerCase() === u.toLowerCase());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ available: !exists }));
    return;
  }

  // --- GET /api/email-available (Email Uniqueness Check) ---
  if (req.method === 'GET' && pathname === '/api/email-available') {
    const e = (parsedUrl.query.e || '').toString().trim().toLowerCase();
    if (!e || !EMAIL_REGEX.test(e)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ available: false, reason: 'Invalid email format' }));
      return;
    }

    if (supabaseBridge.isConfigured()) {
      try {
        const available = await supabaseBridge.checkEmailAvailable(e);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ available: Boolean(available) }));
      } catch (err) {
        console.warn('Supabase email check fallback:', err.message);
        if (refuseHostedFallback(res, err, 'email check')) return;
      }
    }

    const exists = inMemoryProfiles.some(p => p.email.toLowerCase() === e);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ available: !exists }));
    return;
  }

  // --- GET /api/profiles (Queue, admins only) ---
  if (req.method === 'GET' && pathname === '/api/profiles') {
    const user = await getAuthUser(req);
    if (!user || (user.role !== 'master_admin' && user.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        error: 'Access Denied: Admin role required to view applicant profiles.'
      }));
    }

    if (supabaseBridge.isConfigured()) {
      try {
        const liveProfiles = await supabaseBridge.getPublicProfiles();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ profiles: liveProfiles }));
      } catch (err) {
        console.warn('Supabase getPublicProfiles fallback:', err.message);
        if (refuseHostedFallback(res, err, 'getPublicProfiles')) return;
      }
    }

    const publicProfiles = inMemoryProfiles.map(({ aadhaar_enc, password, ...rest }) => rest);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ profiles: publicProfiles }));
    return;
  }

  // --- POST /api/register (Step 3) ---
  if (req.method === 'POST' && pathname === '/api/register') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyStr);

        if (!body.full_name || body.full_name.trim().length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Full name is required', field: 'full_name' }));
        }

        const email = (body.email || '').trim().toLowerCase();
        if (!EMAIL_REGEX.test(email)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Valid email address is required', field: 'email' }));
        }

        // The form no longer asks for a username: members sign in with their email
        const username = (body.username || '').trim() || await generateUsername(email);
        if (!USERNAME_REGEX.test(username)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Username must be 4 to 20 alphanumeric characters or underscore', field: 'username' }));
        }

        // Where the volunteer lives: Tamil Nadu, another Indian state, or outside India.
        // Those outside India give a passport (no Aadhaar) and an international number.
        const residency = ['tamil_nadu', 'india', 'abroad'].includes(body.residency) ? body.residency : 'tamil_nadu';
        const abroad = residency === 'abroad';
        const phone = (body.phone || '').replace(/[\s-()]/g, '');
        if (abroad ? !INTL_PHONE_REGEX.test(phone) : !PHONE_REGEX.test(phone)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: abroad ? 'Enter your phone number with the country code, for example +971501234567' : 'Phone number must be exactly 10 digits starting with 6, 7, 8, or 9', field: 'phone' }));
        }
        if (abroad && !String(body.country || '').trim()) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Choose the country you live in', field: 'country' }));
        }
        if (residency === 'india' && !String(body.state || '').trim()) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Choose the state you live in', field: 'state' }));
        }

        if (!body.password || body.password.length < 6) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Password must be at least 6 characters long', field: 'password' }));
        }

        if (body.confirm_password !== undefined && body.password !== body.confirm_password) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Password and Confirm Password do not match', field: 'confirm_password' }));
        }

        // Identity document: Aadhaar for residents of India, passport for those abroad.
        // Both are stored encrypted in the same column; id_type says which it is.
        let aadhaar;
        if (abroad) {
          aadhaar = String(body.passport_number || '').replace(/\s/g, '').toUpperCase();
          if (!PASSPORT_REGEX.test(aadhaar)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Enter your passport number (6 to 12 letters and numbers)', field: 'passport_number' }));
          }
        } else {
          const rawAadhaar = body.aadhaarNumber !== undefined ? body.aadhaarNumber : (body.aadhaar || '');
          aadhaar = String(rawAadhaar).replace(/[\s-]/g, '');
          if (!AADHAAR_REGEX.test(aadhaar)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Aadhaar card number must be exactly 12 digits (numbers only)', field: 'aadhaarNumber' }));
          }
        }

        if (body.id_consent !== true) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Please agree to how we use your ID number before registering', field: 'id_consent' }));
        }

        const districtId = parseInt(body.district_id, 10);
        const districtObj = DISTRICTS.find(d => d.id === districtId);
        if (!districtObj) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Selected district does not exist', field: 'district_id' }));
        }

        const pincode = (body.pincode || '').toString().trim();
        if (pincode && (abroad ? !/^[A-Za-z0-9 -]{3,10}$/.test(pincode) : !/^\d{6}$/.test(pincode))) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: abroad ? 'Enter a valid postal code' : 'PIN code must contain exactly 6 digits (numbers only)', field: 'pincode' }));
        }

        const cleanPanchayat = sanitizeGlobalSingleLine(body.panchayat || '');
        if (cleanPanchayat && (cleanPanchayat.length > 120 || !/[A-Za-z0-9\u0B80-\u0BFF]/.test(cleanPanchayat))) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Area / Village / Locality must contain letters or numbers (max 120 characters).', field: 'panchayat' }));
        }

        const cleanCity = body.city !== undefined ? sanitizeGlobalSingleLine(body.city || '') : '';
        if (body.city !== undefined && (cleanCity.length < 2 || cleanCity.length > 80 || !/[A-Za-z0-9\u0B80-\u0BFF]/.test(cleanCity))) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Town / City must be 2–80 characters.', field: 'city' }));
        }

        const cleanAddress = body.address !== undefined ? sanitizeGlobalMultiLine(body.address || '') : '';
        if (body.address !== undefined && (cleanAddress.length < 5 || cleanAddress.length > 300)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Street address must be 5–300 characters.', field: 'address' }));
        }

        const nativeSame = body.native_same_as_volunteering !== false;
        const cleanNativeState = nativeSame ? null : (sanitizeGlobalSingleLine(body.native_state || '') || null);
        const cleanNativeDistrict = nativeSame ? null : (sanitizeGlobalSingleLine(body.native_district || '') || null);
        if (!nativeSame && cleanNativeDistrict && (cleanNativeDistrict.length > 120 || !/[A-Za-z0-9\u0B80-\u0BFF]/.test(cleanNativeDistrict))) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Native district must contain letters or numbers (max 120 characters).', field: 'native_district' }));
        }

        // Blood Group is mandatory (module parity)
        if (!body.blood_group || body.blood_group.trim().length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Blood group is required', field: 'blood_group' }));
        }

        // Past field work & Previous experience / Motivation / Skills / Leadership Readiness
        const countWordsServer = val => String(val || '').trim().split(/\s+/).filter(t => /[a-zA-Z0-9\u0B80-\u0BFF]/.test(t)).length;
        const pastWorkArr = (Array.isArray(body.past_field_work) ? body.past_field_work : (body.past_field_work ? [body.past_field_work] : []))
          .map(x => sanitizeGlobalSingleLine(String(x || '')))
          .filter(Boolean);
        const hasFresher = pastWorkArr.some(x => x.toLowerCase() === 'fresher');
        if (hasFresher && pastWorkArr.length > 1) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Fresher cannot be combined with other field work experiences.', field: 'past_field_work' }));
        }

        const rawPrevExp = sanitizeGlobalMultiLine(body.previous_works || body.previous_experience || '');
        let prevExp = hasFresher
          ? null
          : (rawPrevExp || (pastWorkArr.length ? pastWorkArr.join(', ') : '')).trim() || null;

        if (!hasFresher && !prevExp && pastWorkArr.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Previous experience or past field work selection is required', field: 'previous_experience' }));
        }
        if (!hasFresher && prevExp) {
          const prevWords = countWordsServer(prevExp);
          const isNilWorks = /^(nil|none|na|n\/a|fresher)$/i.test(prevExp) || pastWorkArr.length > 0;
          if (!isNilWorks && prevWords < 5) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Previous works / experience must have at least 5 words, or specify Nil', field: 'previous_experience' }));
          }
          if (prevWords > 150) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Previous experience must not exceed 150 words', field: 'previous_experience' }));
          }
        }

        const cleanMotivation = sanitizeGlobalMultiLine(body.motivation || '');
        const submitsStepFour = Object.hasOwn(body, 'motivation');
        if (hasFresher && submitsStepFour && !countWordsServer(cleanMotivation)) {
          return sendJson(res, 400, { error: 'Tell us why you want to volunteer.', field: 'motivation' });
        }
        if (cleanMotivation && countWordsServer(cleanMotivation) > 150) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Why do you want to volunteer must not exceed 150 words', field: 'motivation' }));
        }

        // Skills validation (max 20 unique, 2-40 chars, XSS-sanitized, optional levels)
        const rawSkills = Array.isArray(body.skills) ? body.skills : [];
        const cleanSkills = [];
        const seenSkillLow = new Set();
        for (const s of rawSkills) {
          const tag = sanitizeGlobalSingleLine(String(s || '')).replace(/,+/g, ' ').trim();
          if (!tag) continue;
          if (tag.length < 2 || tag.length > 40 || !/[a-zA-Z0-9\u0B80-\u0BFF]/.test(tag)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Each skill must be 2–40 characters and contain letters or numbers.', field: 'skills' }));
          }
          const low = tag.toLowerCase();
          if (!seenSkillLow.has(low)) {
            seenSkillLow.add(low);
            cleanSkills.push(tag);
          }
        }
        if (cleanSkills.length > 20) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'You can add at most 20 skills.', field: 'skills' }));
        }
        const cleanSkillLevels = {};
        if (body.skill_levels && typeof body.skill_levels === 'object' && !Array.isArray(body.skill_levels)) {
          for (const sk of cleanSkills) {
            const lvl = body.skill_levels[sk];
            if (['Familiar', 'Confident', 'Strong'].includes(lvl)) cleanSkillLevels[sk] = lvl;
          }
        }

        // Conditional Leadership Readiness (validated & stored only when willing_to_lead is yes/true)
        const willingToLeadFlag = body.willing_to_lead === 'yes' || body.willing_to_lead === true;
        const LEADERSHIP_EXP_ENUM = ['Led formal team/club/event', 'Coordinated informal groups', 'First time — eager to learn'];
        const LEADERSHIP_AREAS_ENUM = ['Event Coordination', 'District / Community Outreach', 'Youth & Student Teams', 'Disaster Relief / Field Ops', 'Media & Documentation', 'Partnerships / Mobilization'];
        const LEADERSHIP_SIZE_ENUM = ['2–5 members', '6–15 members', '15+ members'];
        let cleanLeadExp = null;
        let cleanLeadAreas = [];
        let cleanLeadSize = null;
        let cleanLeadInit = null;
        if (willingToLeadFlag) {
          if (body.leadership_experience) {
            const val = sanitizeGlobalSingleLine(body.leadership_experience);
            if (!LEADERSHIP_EXP_ENUM.includes(val)) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: 'Select a valid leadership experience option.', field: 'leadership_experience' }));
            }
            cleanLeadExp = val;
          }
          if (Array.isArray(body.leadership_areas) && body.leadership_areas.length) {
            const areas = [...new Set(body.leadership_areas.map(a => sanitizeGlobalSingleLine(String(a || ''))).filter(Boolean))];
            if (!areas.every(a => LEADERSHIP_AREAS_ENUM.includes(a))) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: 'Select valid leadership areas.', field: 'leadership_areas' }));
            }
            cleanLeadAreas = areas;
          }
          if (body.leadership_team_size) {
            const sz = sanitizeGlobalSingleLine(body.leadership_team_size);
            if (!LEADERSHIP_SIZE_ENUM.includes(sz)) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: 'Select a valid team size.', field: 'leadership_team_size' }));
            }
            cleanLeadSize = sz;
          }
          if (body.leadership_initiative) {
            const initText = sanitizeGlobalMultiLine(body.leadership_initiative);
            if (countWordsServer(initText) > 100) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: 'Leadership initiative example must not exceed 100 words.', field: 'leadership_initiative' }));
            }
            cleanLeadInit = initText || null;
          }
          if (submitsStepFour) {
            const missing = !cleanLeadExp ? 'leadership_experience' : !cleanLeadAreas.length ? 'leadership_areas'
              : !cleanLeadSize ? 'leadership_team_size' : null;
            if (missing) return sendJson(res, 400, { error: 'Complete the required leadership readiness fields.', field: missing });
          }
        }

        // Derive work_study_status from occupation when the volunteer form omits Work / Study Status
        const occText = (body.occupation || '').trim();
        const occLow = occText.toLowerCase();
        const derivedWorkStudyStatus = (body.work_study_status || '').trim() || (
          !occText ? null
            : (occLow.includes('student') || occLow.includes('school') || occLow.includes('college')) ? 'Student'
              : occLow.includes('homemaker') ? 'Homemaker'
                : occLow.includes('retired') ? 'Retired'
                  : occLow.includes('unemployed') ? 'Unemployed'
                    : 'Working'
        );

        // Company / Institution Location Area (module parity)
        const compArea = (body.company_area || '').trim();
        if ((derivedWorkStudyStatus || occText) && !compArea) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Company / Work / Residence Location Area is required', field: 'company_area' }));
        }

        // Tree plantation dedication (optional unless membership + dedicate_for=other)
        let treeDedication = null;
        if (body.tree_dedication && typeof body.tree_dedication === 'object') {
          const td = validateTreeDedication(body.tree_dedication, body.full_name);
          if (!td.ok) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: td.error, field: td.field }));
          }
          treeDedication = td.dedication;
        }

        // Chennai zone and ward, and the registered NGO the volunteer belongs to
        const extrasProblem = await phase1.validateRegistrationExtras(body, districtId);
        if (extrasProblem) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(extrasProblem));
        }

        // Live Supabase Registration (with in-memory offline fallback)
        if (supabaseBridge.isConfigured()) {
          try {
            const liveResult = await supabaseBridge.registerUser({
              full_name: body.full_name,
              username: username,
              email: email,
              phone: phone,
              password: body.password,
              aadhaar: aadhaar,
              district_id: districtId,
              address: cleanAddress,
              residency: residency,
              country: body.country ? body.country.trim() : (residency === 'abroad' ? null : 'India'),
              nationality: body.nationality ? body.nationality.trim() : null,
              state: body.state ? body.state.trim() : (residency === 'tamil_nadu' ? 'Tamil Nadu' : null),
              home_district: body.home_district ? body.home_district.trim() : null,
              city: body.city ? body.city.trim() : null,
              zone: body.zone ? Number(body.zone) : null,
              ward: body.ward ? Number(body.ward) : null,
              id_consent: body.id_consent === true,
              dob: body.dob || null,
              gender: body.gender || null,
              marital_status: body.marital_status || null,
              father_or_husband_name: body.father_or_husband_name || null,
              category: body.category || body.affiliation || null,
              affiliation: body.affiliation || body.category || null,
              organization_name: body.organization_name ? body.organization_name.trim() : null,
              work_study_status: derivedWorkStudyStatus || null,
              employer_name: body.employer_name ? body.employer_name.trim() : null,
              company_area: compArea || null,
              blood_group: body.blood_group ? body.blood_group.trim() : null,
              occupation: body.occupation ? body.occupation.trim() : null,
              assembly_constituency: body.assembly_constituency || null,
              panchayat: cleanPanchayat || null,
              participation_type: body.participation_type === 'membership' ? 'membership' : 'volunteer',
              tree_dedication: treeDedication,
              previous_experience: prevExp,
              past_field_work: pastWorkArr,
              wing_to_join: body.wing_to_join || null,
              department: body.department || null,
              mode_of_work: body.mode_of_work || null,
              pincode: /^\d{6}$/.test(body.pincode || '') ? body.pincode : null,
              preferred_designation: body.preferred_designation || null,
              photo_path: body.photo_path || null,
              volunteering_district: districtObj.name,
              native_same_as_volunteering: nativeSame,
              native_state: cleanNativeState,
              native_district: cleanNativeDistrict,
              skills: cleanSkills,
              skill_levels: cleanSkillLevels,
              motivation: cleanMotivation || null,
              willing_to_lead: body.willing_to_lead == null ? null : willingToLeadFlag,
              leadership_experience: cleanLeadExp,
              leadership_areas: cleanLeadAreas,
              leadership_team_size: cleanLeadSize,
              leadership_initiative: cleanLeadInit
            });

            if (liveResult && !liveResult.error) {
              await phase1.saveRegistrationExtras(liveResult.user?.id || liveResult.profile?.id, body, districtId, true);
              await notify({ to: email, toName: body.full_name, ...mailTemplates.welcome({ full_name: body.full_name }), kind: 'welcome', meta: { profile_id: liveResult.user?.id || null } });
              res.writeHead(201, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify(liveResult));
            } else if (liveResult && liveResult.status && liveResult.status !== 500 && !String(liveResult.error || '').includes('fetch failed')) {
              res.writeHead(liveResult.status || 400, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify(liveResult));
            }
            if (refuseHostedFallback(res, new Error(liveResult?.error || 'Registration write failed'), 'registration')) return;
          } catch (liveErr) {
            console.warn('Supabase registration fallback:', liveErr.message);
            if (refuseHostedFallback(res, liveErr, 'registration')) return;
          }
        }

        // In-Memory Fallback: Duplicates check
        if (inMemoryProfiles.some(p => p.username.toLowerCase() === username.toLowerCase())) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Username is already taken', field: 'username' }));
        }

        if (inMemoryProfiles.some(p => p.email.toLowerCase() === email.toLowerCase())) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'This email address is already registered. Only one account can be created per email ID.', field: 'email' }));
        }

        const userId = 'usr_' + crypto.randomUUID().slice(0, 8);
        const { aadhaar_enc, aadhaar_last4 } = encryptAadhaar(aadhaar);

        const newProfile = {
          id: userId,
          username: username,
          password: body.password,
          full_name: body.full_name.trim(),
          email: email,
          phone: phone,
          address: cleanAddress,
          district_id: districtId,
          district_name: districtObj.name,
          volunteering_district: districtObj.name,
          native_same_as_volunteering: nativeSame,
          native_state: cleanNativeState,
          native_district: cleanNativeDistrict,
          aadhaar_enc: aadhaar_enc,
          aadhaar_last4: aadhaar_last4,
          status: 'pending', // Under Review
          role: null, // Null until verified
          membership_paid: false,
          receipt_no: null,
          residency: residency,
          country: body.country ? body.country.trim() : (residency === 'abroad' ? null : 'India'),
          nationality: body.nationality ? body.nationality.trim() : null,
          state: body.state ? body.state.trim() : (residency === 'tamil_nadu' ? 'Tamil Nadu' : null),
          home_district: body.home_district ? body.home_district.trim() : null,
          city: cleanCity || null,
          zone: body.zone ? Number(body.zone) : null,
          ward: body.ward ? Number(body.ward) : null,
          id_consent: body.id_consent === true,
          dob: body.dob || null,
          gender: body.gender || null,
          marital_status: body.marital_status || null,
          father_or_husband_name: body.father_or_husband_name ? body.father_or_husband_name.trim() : null,
          category: body.category || body.affiliation || null,
          affiliation: body.affiliation || body.category || null,
          organization_name: body.organization_name ? body.organization_name.trim() : null,
          work_study_status: derivedWorkStudyStatus || null,
          employer_name: body.employer_name ? body.employer_name.trim() : null,
          company_area: compArea || null,
          blood_group: body.blood_group ? body.blood_group.trim() : null,
          occupation: body.occupation ? body.occupation.trim() : null,
          study_standard: body.study_standard ? String(body.study_standard).trim() : null,
          degree: body.degree ? String(body.degree).trim() : null,
          year_of_study: body.year_of_study ? String(body.year_of_study).trim() : null,
          subject: body.subject ? String(body.subject).trim() : null,
          qualification: body.qualification ? String(body.qualification).trim() : null,
          participation_type: body.participation_type === 'volunteer' ? 'volunteer' : 'membership',
          mode_of_work_list: Array.isArray(body.mode_of_work_list) ? body.mode_of_work_list : null,
          skills: cleanSkills,
          skill_levels: cleanSkillLevels,
          assembly_constituency: body.assembly_constituency || null,
          panchayat: cleanPanchayat || null,
          previous_experience: prevExp,
          previous_works: prevExp,
          motivation: cleanMotivation || null,
          willing_to_lead: body.willing_to_lead === undefined || body.willing_to_lead === null ? null : willingToLeadFlag,
          leadership_experience: cleanLeadExp,
          leadership_areas: cleanLeadAreas,
          leadership_team_size: cleanLeadSize,
          leadership_initiative: cleanLeadInit,
          wing_to_join: body.wing_to_join || null,
          wing_name: body.wing_to_join ? body.wing_to_join.split('—')[0].trim() : null,
          department: body.department || null,
          mode_of_work: body.mode_of_work || null,
          pincode: body.pincode || null,
          preferred_designation: willingToLeadFlag ? (body.preferred_designation || 'Willing to lead') : null,
          past_field_work: pastWorkArr,
          photo_path: body.photo_path || null,
          photo_url: body.photo_path || null,
          tree_dedication: treeDedication,
          verification_status: 'unverified',
          payment_status: 'not_applicable',
          membership_tier: 'volunteer_free',
          registered_at: new Date().toISOString(),
          payment_confirmed_at: null,
          sla_due_at: new Date(Date.now() + FREE_VERIFICATION_SLA_HOURS * 3600_000).toISOString(),
          version: 1,
          updated_at: new Date().toISOString(),
          created_at: new Date().toISOString()
        };
        inMemoryProfiles.push(newProfile);
        await phase1.saveRegistrationExtras(userId, body, districtId, true);
        await notify({ to: email, toName: newProfile.full_name, ...mailTemplates.welcome({ full_name: newProfile.full_name }), kind: 'welcome', meta: { profile_id: userId } });

        const sessionToken = 'tnv_jwt_' + crypto.randomBytes(16).toString('hex');
        inMemorySessions[sessionToken] = userId;

        const notif = {
          id: 'notif_' + Date.now(),
          kind: 'new_registration',
          profile_id: userId,
          message: `New volunteer registration: ${newProfile.full_name} (@${username}) from ${districtObj.name}`,
          read: false,
          created_at: new Date().toISOString()
        };
        inMemoryNotifications.unshift(notif);

        const { aadhaar_enc: _, password: __, ...publicProfile } = newProfile;

        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          message: 'Registration successful. Application is under review.',
          user: { id: userId, email: email, username: username },
          session: {
            access_token: sessionToken,
            token_type: 'bearer',
            expires_in: 3600
          },
          profile: attachVerificationFields(publicProfile),
          notification: notif
        }));

      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Server error: ' + err.message }));
      }
    });
    return;
  }

  // --- POST /api/login (Step 6: Login by Username & Password) ---
  if (req.method === 'POST' && pathname === '/api/login') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const { username, password, portal } = JSON.parse(bodyStr);

        // Spec Step 6: Generic error message so nobody discovers existing usernames
        const genericError = 'Invalid email or password.';

        if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: genericError }));
        }

        // Keep organisation tokens separate. The selected admin always authenticates again.
        const ngoLogin = portal === 'admin' ? null : await phase1.tryNgoLogin(username, password);
        if (ngoLogin?.status === 200) {
          if (portal === 'choose') {
            const adminName = await sharedMasterName(username);
            if (adminName) return sendJson(res, 200, { choosePortal: true, adminName });
          }
          return sendJson(res, 200, ngoLogin.body);
        }
        if (portal === 'organisation' || (ngoLogin && portal !== 'choose')) {
          return sendJson(res, 401, { error: genericError });
        }
        // The two passwords can change independently after setup.
        const masterOnly = portal === 'admin' || Boolean(ngoLogin);

        // Live Supabase Login (with in-memory offline fallback)
        if (supabaseBridge.isConfigured()) {
          try {
            const liveLogin = await supabaseBridge.loginUser(username, password);
            if (masterOnly && !activeMaster(liveLogin?.profile)) {
              return sendJson(res, 401, { error: genericError });
            }
            if (liveLogin && !liveLogin.error) {
              if (liveLogin.profile?.blocked) {
                res.writeHead(403, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ error: BLOCKED_LOGIN_ERROR }));
              }
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify(liveLogin));
            }
          } catch (liveErr) {
            console.warn('Supabase login fallback:', liveErr.message);
            if (refuseHostedFallback(res, liveErr, 'login')) return;
          }
        }

        // In-Memory Fallback: resolves the email (or an older account's username) to a profile
        const profile = localLoginProfile(username);
        if (IS_HOSTED || !profile || profile.password !== password || (masterOnly && !activeMaster(profile))) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: genericError }));
        }
        if (profile.blocked) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: BLOCKED_LOGIN_ERROR }));
        }

        const sessionToken = 'tnv_jwt_' + crypto.randomBytes(16).toString('hex');
        const refreshToken = 'tnv_ref_' + crypto.randomBytes(16).toString('hex');
        inMemorySessions[sessionToken] = profile.id;
        inMemoryRefreshTokens[refreshToken] = profile.id;

        const { aadhaar_enc: _, password: __, ...publicProfile } = profile;

        const userPayment = latestLocalPayment(profile.id);
        if (userPayment) {
          publicProfile.membership_paid = true;
          publicProfile.receipt_no = userPayment.receipt_no;
          publicProfile.membership_paid_at = userPayment.paid_at || null;
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          message: 'Sign in successful',
          session: {
            access_token: sessionToken,
            refresh_token: refreshToken,
            token_type: 'bearer',
            expires_in: 3600
          },
          profile: attachVerificationFields(publicProfile)
        }));

      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Login error: ' + err.message }));
      }
    });
    return;
  }

  // --- POST /api/auth/refresh (Rotate Session with Refresh Token) ---
  if (req.method === 'POST' && pathname === '/api/auth/refresh') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyStr || '{}');
        const refreshToken = (body.refresh_token || '').trim();
        if (!refreshToken) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, error: 'refresh_token is required' }));
        }

        if (supabaseBridge.isConfigured()) {
          const liveRefresh = await supabaseBridge.refreshSession(refreshToken);
          if (liveRefresh?.unavailable) return sendJson(res, 503, { ok: false, error: 'Session refresh unavailable. Retry shortly.' });
          if (liveRefresh && liveRefresh.session) {
            if (liveRefresh.profile?.blocked) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ ok: false, error: BLOCKED_LOGIN_ERROR }));
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({
              ok: true,
              message: 'Session refreshed successfully',
              ...liveRefresh
            }));
          }
        }

        // In-Memory Fallback
        const userId = inMemoryRefreshTokens[refreshToken];
        if (!userId) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, error: 'Invalid or expired refresh token' }));
        }

        const profile = inMemoryProfiles.find(p => p.id === userId);
        if (!profile || profile.blocked) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: false, error: BLOCKED_LOGIN_ERROR }));
        }

        const newAccessToken = 'tnv_jwt_' + crypto.randomBytes(16).toString('hex');
        const newRefreshToken = 'tnv_ref_' + crypto.randomBytes(16).toString('hex');
        delete inMemoryRefreshTokens[refreshToken];
        inMemorySessions[newAccessToken] = profile.id;
        inMemoryRefreshTokens[newRefreshToken] = profile.id;

        const { aadhaar_enc: _, password: __, ...publicProfile } = profile;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ok: true,
          message: 'Session refreshed successfully',
          session: {
            access_token: newAccessToken,
            refresh_token: newRefreshToken,
            token_type: 'bearer',
            expires_in: 3600
          },
          profile: publicProfile
        }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: 'Malformed request: ' + err.message }));
      }
    });
    return;
  }

  // --- POST /api/auth/forgot-password ---
  if (req.method === 'POST' && pathname === '/api/auth/forgot-password') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyStr || '{}');
        const identifier = String(body.identifier || body.email || body.username || '').trim();
        if (!identifier) {
          return sendJson(res, 400, { ok: false, error: 'Username or email is required.' });
        }

        let target = null;
        if (supabaseBridge.isConfigured()) {
          try {
            target = await supabaseBridge.resolveUserForReset(identifier);
          } catch (e) {
            console.warn('Supabase reset lookup error:', e.message);
          }
        }
        if (!target) {
          const lower = identifier.toLowerCase();
          const prof = inMemoryProfiles.find(p =>
            lower.includes('@') ? (p.email || '').toLowerCase() === lower : (p.username || '').toLowerCase() === lower
          );
          if (prof && !prof.blocked && prof.email) {
            target = { id: prof.id, email: prof.email, full_name: prof.full_name, source: 'memory' };
          }
        }

        if (target && target.email) {
          const payload = {
            id: target.id,
            email: target.email,
            source: target.source || 'supabase',
            exp: Date.now() + 30 * 60 * 1000,
            jti: crypto.randomBytes(8).toString('hex')
          };
          const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
          const sig = crypto.createHmac('sha256', SECRET_KEY).update(b64).digest('base64url');
          const resetToken = `${b64}.${sig}`;
          const portalBase = siteUrl();
          const resetUrl = `${portalBase}/reset-password?token=${encodeURIComponent(resetToken)}`;
          const msg = mailTemplates.passwordResetEmail({
            full_name: target.full_name || 'Volunteer',
            reset_url: resetUrl,
            portal_base_url: portalBase
          });
          await mailer.send({
            to: target.email,
            toName: target.full_name || 'Volunteer',
            ...msg,
            kind: 'password_reset'
          });
        }

        return sendJson(res, 200, {
          ok: true,
          message: 'If an account matches, a password reset link has been sent.'
        });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: 'Unable to process password reset request.' });
      }
    });
    return;
  }

  // --- POST /api/auth/reset-password ---
  if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = JSON.parse(bodyStr || '{}');
        const token = String(body.token || '').trim();
        const newPassword = String(body.password || '');
        if (!token) return sendJson(res, 400, { ok: false, error: 'Reset token is missing.' });
        if (newPassword.length < 8) return sendJson(res, 400, { ok: false, error: 'Password must be at least 8 characters long.' });

        const [b64, sig] = token.split('.');
        if (!b64 || !sig) return sendJson(res, 400, { ok: false, error: 'Invalid reset link.' });
        const expected = crypto.createHmac('sha256', SECRET_KEY).update(b64).digest('base64url');
        const sigBuf = Buffer.from(sig);
        const expBuf = Buffer.from(expected);
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid reset link.' });
        }

        const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
        if (!payload.exp || Date.now() > payload.exp) {
          return sendJson(res, 400, { ok: false, error: 'This reset link has expired. Please request a new one.' });
        }

        // shortcut: in-memory Set prevents replay per instance; add a DB column if strict cross-instance single-use is needed
        if (!global.__tnvUsedResetTokens) global.__tnvUsedResetTokens = new Set();
        if (global.__tnvUsedResetTokens.has(payload.jti)) {
          return sendJson(res, 400, { ok: false, error: 'This reset link has already been used.' });
        }

        let updated = false;
        if (payload.source !== 'memory' && supabaseBridge.isConfigured()) {
          updated = await supabaseBridge.updateUserPassword(payload.id, newPassword);
        }
        const memProf = inMemoryProfiles.find(p => p.id === payload.id || (p.email || '').toLowerCase() === String(payload.email || '').toLowerCase());
        if (memProf) {
          memProf.password = newPassword;
          updated = true;
        }
        if (!updated) {
          return sendJson(res, 400, { ok: false, error: 'Unable to update password for this account.' });
        }
        global.__tnvUsedResetTokens.add(payload.jti);
        return sendJson(res, 200, { ok: true, message: 'Password updated successfully.' });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: 'Invalid or expired reset link.' });
      }
    });
    return;
  }

  // --- GET /api/my-profile (Step 5: Load Authenticated Dashboard Profile) ---
  if (req.method === 'GET' && pathname === '/api/my-profile') {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized: invalid session' }));
    }

    const { aadhaar_enc: _, password: __, ...publicProfile } = user;
    const userPayment = latestLocalPayment(user.id);
    if (userPayment) {
      publicProfile.membership_paid = true;
      publicProfile.receipt_no = userPayment.receipt_no;
      publicProfile.membership_paid_at = userPayment.paid_at || null;
    }
    const hosted = supabaseBridge.isConfigured();
    const [extraFields, stored, payment, activity] = await Promise.all([
      phase1.memberExtras(user.id),
      hosted && supabaseBridge.getProfileById(user.id),
      hosted && supabaseBridge.getLatestMembershipPayment(user.id),
      phase1.prepareMemberActivity()
    ]);
    if (extraFields && typeof extraFields === 'object') {
      const { status: _s, id: _id, updated_at: _u, emergency_contact, ...safeExtras } = extraFields;
      Object.assign(publicProfile, safeExtras);
    }
    if (hosted) {
      if (stored) {
        for (const field of ['registered_on_previous_site','appointment_title','photo_path', 'tree_dedication', 'volunteering_district', 'native_same_as_volunteering',
          'native_state', 'native_district', 'skills', 'skill_levels', 'motivation', 'willing_to_lead',
          'leadership_experience', 'leadership_areas', 'leadership_team_size', 'leadership_initiative',
          'verification_status', 'verification_note', 'rejection_reason', 'verified_at', 'approved_at', 'version',
          'sla_due_at', 'payment_confirmed_at', 'status', 'membership_paid', 'tnv_id']) {
          if (stored[field] != null && (stored.volunteering_district || publicProfile[field] == null || ![
            'skills', 'skill_levels', 'leadership_areas', 'native_same_as_volunteering'
          ].includes(field))) {
            publicProfile[field] = stored[field];
          }
        }
        Object.assign(publicProfile,require('./routes/migrated').approvedDetails(stored,publicProfile,payment));
        if (stored.gateway_payment_status) publicProfile.payment_status = stored.gateway_payment_status;
      }
      {
        // The proof snapshot is newest first. Only return this member's submission.
        const proofs = await supabaseBridge.getSupabaseSnapshot('payment_proofs', { bypassCache: true });
        const proof = proofs?.find(item => item.profile_id === user.id);
        if (proof && (!publicProfile.membership_paid || (['pending_verification','rejected'].includes(proof.status) &&
            (!payment?.paid_at || Date.parse(proof.created_at)>Date.parse(payment.paid_at))))) {
          publicProfile.payment_status = proof.status;
          publicProfile.gateway_ref = proof.gateway_ref;
          publicProfile.payment_submitted_at = proof.created_at;
          publicProfile.payment_screenshot = proof.screenshot;
        }
      }
      publicProfile.membership_paid_at = payment?.paid_at ||
        (stored?.membership_paid && !stored.previous_membership_expiry && !stored.previous_payment_verified_on
          ? stored.payment_confirmed_at : null) || null;
      publicProfile.receipt_no = payment?.receipt_no || null;
    }
    res.setHeader('Cache-Control','private, no-store');
    Object.assign(publicProfile, activity(publicProfile));

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ profile: attachVerificationFields(publicProfile) }));
    return;
  }

  // --- GET /api/my-links (Step 5 & 14: Strict RLS enforcement) ---
  // Spec Rule: "Returns zero rows for a pending user. Derives district from caller's profile."
  if (req.method === 'GET' && pathname === '/api/my-links') {
    const authHeader = req.headers['authorization'] || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }

    if (user.status !== 'approved') {
      // PENDING USER GETS ZERO ROWS!
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        status: user.status,
        links: [],
        notice: 'Zero rows returned: WhatsApp community links are locked while application is Under Review.'
      }));
    }

    // Live Supabase RPC call
    if (supabaseBridge.isConfigured() && token) {
      try {
        const liveLinks = await supabaseBridge.getMyLinks(token);
        if (liveLinks && Array.isArray(liveLinks.links)) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            status: user.status,
            links: liveLinks.links
          }));
        }
      } catch (err) {
        console.warn('Supabase my_links fallback:', err.message);
        if (refuseHostedFallback(res, err, 'my_links')) return;
      }
    }

    // Fallback: If approved, return own district link, wing link, all 13 sector links, announcements, and social links!
    const districtLink = {
      id: 100 + user.district_id,
      kind: 'district',
      label: `${user.district_name || 'District'} Volunteer WhatsApp Group`,
      url: `https://chat.whatsapp.com/mock-tnv-${(user.district_name || 'district').toLowerCase().replace(/\s+/g, '-')}`
    };

    const wingLink = {
      id: 201,
      kind: 'wing',
      label: `${user.wing_name || 'Administration'} Wing Volunteer Group`,
      url: 'https://chat.whatsapp.com/mock-tnv-wing-admin'
    };

    const sectorLinks = SECTOR_NAMES.map((sec, idx) => ({
      id: 301 + idx,
      kind: 'sector',
      label: `${idx + 1}. ${sec} Sector Group`,
      url: `https://chat.whatsapp.com/mock-sector-${idx + 1}`
    }));

    const generalLinks = [
      { id: 401, kind: 'announcements', label: 'TNV Official Announcements Channel', url: 'https://chat.whatsapp.com/mock-tnv-announcements' },
      { id: 402, kind: 'social', label: 'TNV Social Initiatives Group', url: 'https://chat.whatsapp.com/mock-tnv-social' }
    ];

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: user.status,
      links: [districtLink, wingLink, ...sectorLinks, ...generalLinks]
    }));
    return;
  }

  // --- GET /api/member-documents (Step 5 & 13: ID card & Appointment letter) ---
  if (req.method === 'GET' && pathname === '/api/member-documents') {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }

    const credentialProfile=supabaseBridge.isConfigured()?await supabaseBridge.getProfileById(user.id):user;
    if (!require('./routes/migrated').documentsAvailable(credentialProfile)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        error: 'Forbidden: ID card and Appointment Letter are locked until approved by admin.'
      }));
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      documents: {
        id_card: `/api/id-card/${user.id}.pdf`,
        appointment_letter: `/api/appointment/${user.id}.pdf`
      }
    }));
    return;
  }

  // --- GET /api/id-card/:id.pdf (Step 13: Official Member ID Card Download) ---
  if (req.method === 'GET' && pathname.startsWith('/api/id-card/')) {
    const user = await getAuthUser(req);
    const targetId = pathname.replace('/api/id-card/', '').replace(/\.pdf$/i, '');
    let targetUser = (user && (user.id === targetId || user.username === targetId))
      ? user
      : inMemoryProfiles.find(p => p.id === targetId || p.username === targetId) || null; // never fall back to the viewer's own record

    if (supabaseBridge.isConfigured()) {
      if (!targetUser) {
        targetUser = await supabaseBridge.getProfileById(targetId);
      } else if (targetUser.registered_on_previous_site !== false || !targetUser.address || !targetUser.tnv_id || !targetUser.district_name) {
        const fullProf = await supabaseBridge.getProfileById(targetUser.id || targetId);
        if (fullProf) {
          targetUser = {
            ...fullProf,
            ...targetUser,
            registered_on_previous_site: fullProf.registered_on_previous_site,
            appointment_title: fullProf.appointment_title,
            blocked: fullProf.blocked,
            address: fullProf.address || targetUser.address,
            district_name: fullProf.district_name || targetUser.district_name,
            district: fullProf.district || targetUser.district,
            tnv_id: fullProf.tnv_id || targetUser.tnv_id,
            status: fullProf.status || targetUser.status,
            role: fullProf.role || targetUser.role
          };
        }
      }
    }

    if (!targetUser) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('User not found');
    }

    if (!require('./routes/migrated').documentsAvailable(targetUser)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('Forbidden: ID card is locked until approved by admin.');
    }

    // The signed-in profile carries no photo (egress); the card prints it
    if (!targetUser.photo_path && !targetUser.photo_url && supabaseBridge.isConfigured()) {
      targetUser = { ...targetUser, photo_path: await supabaseBridge.getProfilePhoto(targetUser.id) };
    }

    if (targetUser.tnv_id) res.setHeader('X-Verification-Path', '/verify/member/' + phase1.memberVerifyCode(targetUser.tnv_id));
    const pdfBuf = generateIdCardPdfBinary(targetUser, {
      paidAt: await latestPaidAt(targetUser),
      verifyUrl: targetUser.tnv_id ? `${publicBaseUrl(req)}/verify/member/${phase1.memberVerifyCode(targetUser.tnv_id)}` : null
    });
    const isDownload = String(req.url || '').includes('download=1');
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${isDownload ? 'attachment' : 'inline'}; filename="TNV-ID-Card-${targetUser.username}.pdf"`,
      'Content-Length': pdfBuf.length,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    res.end(pdfBuf);
    return;
  }

  // --- GET /api/appointment/:id.pdf (Step 13: Official Appointment Letter Download) ---
  if (req.method === 'GET' && pathname.startsWith('/api/appointment/')) {
    const user = await getAuthUser(req);
    const targetId = pathname.replace('/api/appointment/', '').replace(/\.pdf$/i, '');
    let targetUser = (user && (user.id === targetId || user.username === targetId))
      ? user
      : inMemoryProfiles.find(p => p.id === targetId || p.username === targetId) || null; // never fall back to the viewer's own record

    if (supabaseBridge.isConfigured()) {
      if (!targetUser) {
        targetUser = await supabaseBridge.getProfileById(targetId);
      } else if (targetUser.registered_on_previous_site !== false || !targetUser.address || !targetUser.tnv_id || !targetUser.district_name) {
        const fullProf = await supabaseBridge.getProfileById(targetUser.id || targetId);
        if (fullProf) {
          targetUser = {
            ...fullProf,
            ...targetUser,
            registered_on_previous_site: fullProf.registered_on_previous_site,
            appointment_title: fullProf.appointment_title,
            blocked: fullProf.blocked,
            address: fullProf.address || targetUser.address,
            district_name: fullProf.district_name || targetUser.district_name,
            district: fullProf.district || targetUser.district,
            tnv_id: fullProf.tnv_id || targetUser.tnv_id,
            status: fullProf.status || targetUser.status,
            role: fullProf.role || targetUser.role
          };
        }
      }
    }

    if (!targetUser) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('User not found');
    }

    if (!require('./routes/migrated').documentsAvailable(targetUser)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('Forbidden: Appointment Letter is locked until approved by admin.');
    }

    const pdfBuf = generateAppointmentPdfBinary(targetUser);
    const isDownload = String(req.url || '').includes('download=1');
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${isDownload ? 'attachment' : 'inline'}; filename="TNV-Appointment-Letter-${targetUser.username}.pdf"`,
      'Content-Length': pdfBuf.length,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    res.end(pdfBuf);
    return;
  }

  // --- POST /api/test/toggle-approval (Part C: Test Approval Switcher) ---
  if (req.method === 'POST' && pathname === '/api/test/toggle-approval') {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized: login required' }));
    }

    if(user.registered_on_previous_site||supabaseBridge.isConfigured())return sendJson(res,403,{error:'Use Appointment & Approval.'});
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', () => {
      try {
        const body = bodyStr ? JSON.parse(bodyStr) : {};
        const targetStatus = body.status === 'approved' ? 'approved' : 'pending';
        const targetRole = body.role || user.preferred_designation || 'Volunteer';

        if (targetStatus === 'approved') {
          user.status = 'approved';
          user.approved_at = user.approved_at || new Date().toISOString();
          user.role = targetRole;
          user.wing_id = 1;
          user.wing_name = 'Administration';
          if (!user.tnv_id) {
            user.tnv_id = generateTnvId(user.district_name);
          }
        } else {
          user.status = 'pending';
          user.role = null;
          user.wing_id = null;
          user.wing_name = null;
          user.tnv_id = null;
        }

        const { aadhaar_enc: _, password: __, ...publicProfile } = user;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          status: user.status,
          profile: publicProfile,
          message: `Profile status updated to ${user.status}`
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // --- POST /api/update-photo (Update profile photo for volunteer) ---
  if (req.method === 'POST' && pathname === '/api/update-photo') {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized: login required to update photo' }));
    }

    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', () => {
      try {
        const body = JSON.parse(bodyStr || '{}');
        const photoPath = (body.photo_path || '').trim();
        if (!photoPath) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Photo data or URL is required' }));
        }

        user.photo_path = photoPath;
        user.photo_url = photoPath;

        const { aadhaar_enc: _, password: __, ...publicProfile } = user;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          message: 'Profile photo updated successfully',
          profile: publicProfile
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // =========================================================================
  // PART B: MASTER ADMIN VERIFICATION ENDPOINTS (Tasks T5 - T8)
  // =========================================================================

  // --- GET /api/admin/queue (Task T5 / Step 7) ---
  if (req.method === 'GET' && pathname === '/api/admin/queue') {
    const user = await getAuthUser(req);
    if (!user || (user.role !== 'master_admin' && user.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        error: 'Access Refused: 403 Forbidden. Admin credentials required to access the verification queue.'
      }));
    }

    const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();

    if (supabaseBridge.isConfigured()) {
      try {
        const { photos, proof, member } = parsedUrl.query;
        if (member && (!/^[0-9a-f-]{36}$/i.test(member) || photos || proof)) {
          return sendJson(res, 400, { error: 'Invalid member selection' });
        }
        const media = photos || proof;
        if (media) {
          const ids = String(media).split(',');
          if ((photos && proof) || ids.length > (photos ? 20 : 1) ||
              !ids.every(id => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))) {
            return sendJson(res, 400, { error: 'Invalid member selection' });
          }
        }
        const compact = !media && parsedUrl.query.compact === 'true';
        const rows = await supabaseBridge.getAdminQueue(token, { compact, photos, proof, member });
        const queue = await phase1.decorateQueue(rows, user, { includeActivity: !media });
        // Fetch details only after the district / constituency access checks.
        if(member && !media && queue.length===1 && queue[0].id===member){
          const [stored,payment]=await Promise.all([supabaseBridge.getProfileById(member),
            supabaseBridge.getLatestMembershipPayment(member)]);
          if(!stored)return sendJson(res,503,{error:'Unable to load the current profile.'});
          queue[0]=require('./routes/migrated').approvedDetails(stored,queue[0],payment);
        }
        if(!media && queue.some(row=>row.registered_on_previous_site)){
          const {requests,portfolioState}=require('./routes/migrated');
          const edits=await supabaseBridge.getSupabaseSnapshot(requests,{strict:true,bypassCache:true})||{};
          for(const row of queue)row.portfolio_review=portfolioState(row,edits);
        }
        res.setHeader('Cache-Control', 'private, no-store');
        if (media) {
          const field = photos ? 'photo_path' : 'payment_screenshot';
          return sendJson(res, 200, { queue: queue.map(row => ({ id: row.id, [field]: row[field] || null })) });
        }
        return sendJson(res, 200, { queue });
      } catch (err) {
        console.error('Supabase getAdminQueue error:', err.message);
        if (refuseHostedFallback(res, err, 'getAdminQueue')) return;
      }
    }

    // In-Memory Fallback Queue (All volunteer applicants)
    const queue = inMemoryProfiles.filter(p => p.role !== 'master_admin' && p.username !== 'masteradmin'
      && (!parsedUrl.query.member || p.id === parsedUrl.query.member)).map(p => {
      const calls = inMemoryCallLogs.filter(c => c.profile_id === p.id).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      const latest = calls[0] || null;
      const marked = inMemoryScores.filter(x => x.profile_id === p.id);
      return {
        scored_count: marked.length, appointment_title: p.appointment_title,
        total_score: marked.length ? marked.reduce((n,x) => n+x.score,0) + (marked.some(x=>x.tie_breaker) ? 0.5 : 0) : null,
        id: p.id,
        full_name: p.full_name,
        username: p.username,
        email: p.email,
        phone: p.phone,
        district_id: p.district_id,
        district_name: p.district_name || 'Tamil Nadu',
        volunteering_district: p.volunteering_district || p.district_name || 'Tamil Nadu',
        native_same_as_volunteering: p.native_same_as_volunteering !== false,
        native_state: p.native_state || null,
        native_district: p.native_district || null,
        aadhaar_last4: p.aadhaar_last4 || (p.aadhaar ? p.aadhaar.slice(-4) : '----'),
        application_status: p.status || 'pending',
        status: p.status || 'pending',
        role: p.role || null,
        wing_id: p.wing_id || null,
        wing_name: p.wing_name || null,
        membership_paid: Boolean(p.membership_paid),
        created_at: p.created_at || new Date().toISOString(),
        photo_path: p.photo_path || null,
        affiliation: p.affiliation || null,
        category: p.category || null,
        assembly_constituency: p.assembly_constituency || null,
        panchayat: p.panchayat || null,
        occupation: p.occupation || null,
        preferred_designation: p.preferred_designation || null,
        wing_to_join: p.wing_to_join || null,
        department: p.department || null,
        mode_of_work: p.mode_of_work || null,
        // Shown on the applicant review screen (past field work, profile details)
        blood_group: p.blood_group || null,
        pincode: p.pincode || null,
        work_study_status: p.work_study_status || null,
        organization_name: p.organization_name || null,
        employer_name: p.employer_name || null,
        company_area: p.company_area || null,
        past_field_work: Array.isArray(p.past_field_work) ? p.past_field_work : [],
        previous_works: p.previous_works || p.previous_experience || null,
        call_status: latest ? latest.outcome : 'not_called',
        latest_callback_at: latest ? latest.callback_at : null,
        latest_call_at: latest ? latest.created_at : null,
        latest_call_note: latest ? latest.note : null,
        latest_caller_id: latest?.admin_id,
        latest_caller_name: latest?.caller,
        total_call_attempts: calls.length,
        // Member management: birthdays, IDs, approvals, payment dates, blocking
        dob: p.dob || null,
        tnv_id: p.tnv_id || null,
        approved_at: p.approved_at || null,
        membership_paid_at: latestLocalPayment(p.id)?.paid_at || null,
        previous_membership_expiry: p.previous_membership_expiry,
        previous_payment_verified_on: p.previous_payment_verified_on,
        payment_confirmed_at: p.payment_confirmed_at,
        payment_submitted_at: p.payment_submitted_at,
        registered_on_previous_site: p.registered_on_previous_site,
        payment_screenshot: p.payment_screenshot || null,
        gateway_ref: p.gateway_ref || (inMemoryPayments.find(x => x.profile_id === p.id) || {}).gateway_ref || null,
        receipt_no: p.receipt_no || latestLocalPayment(p.id)?.receipt_no || null,
        blocked: Boolean(p.blocked),
        blocked_at: p.blocked_at || null,
        gender: p.gender || null,
        marital_status: p.marital_status || null,
        address: p.address || null,
        residency: p.residency || 'tamil_nadu',
        country: p.country || null,
        nationality: p.nationality || null,
        state: p.state || null,
        home_district: p.home_district || null,
        city: p.city || null,
        zone: p.zone || null,
        ward: p.ward || null,
        id_consent: Boolean(p.id_consent),
        study_standard: p.study_standard || null,
        degree: p.degree || null,
        year_of_study: p.year_of_study || null,
        subject: p.subject || null,
        qualification: p.qualification || null,
        participation_type: p.participation_type || null,
        skills: Array.isArray(p.skills) ? p.skills : [],
        skill_levels: p.skill_levels && typeof p.skill_levels === 'object' ? p.skill_levels : {},
        motivation: p.motivation || null,
        willing_to_lead: typeof p.willing_to_lead === 'boolean' ? p.willing_to_lead : null,
        leadership_experience: p.leadership_experience || null,
        leadership_areas: Array.isArray(p.leadership_areas) ? p.leadership_areas : [],
        leadership_team_size: p.leadership_team_size || null,
        leadership_initiative: p.leadership_initiative || null,
        availability_days: p.availability_days || null,
        availability_hours: p.availability_hours || null,
        tree_dedication: p.tree_dedication || null,
        ...(() => {
          const derived = deriveMemberVerificationRecord(p, inMemoryPayments);
          // Let decorateQueue supply the recorded club/volunteer type instead of the inferred tier.
          if (!p.registration_type) delete derived.registration_type;
          const legacyPayStatus = p.payment_status || (p.membership_paid ? 'paid' : 'unpaid');
          return {
            ...derived,
            canonical_payment_status: derived.payment_status,
            payment_submitted_at: p.payment_submitted_at, payment_status: legacyPayStatus
          };
        })()
      };
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ queue: await phase1.decorateQueue(queue, user) }));
  }

  // --- Phase 5: Separated Verification Queues, Transitions, Bulk Verify & Audit Logs ---
  if (pathname.startsWith('/api/admin/verification')) {
    const authToken = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
    const isPartnerCaller = Boolean(authToken && phase1.isNgoToken(authToken));
    const adminUser = isPartnerCaller ? null : await getAuthUser(req);

    if (!adminUser && !isPartnerCaller && !authToken) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Authentication required.' }));
    }
    if (isPartnerCaller || !adminUser || (adminUser.role !== 'master_admin' && adminUser.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Access Refused: 403 Forbidden. Admin role required.' }));
    }
    const hosted = supabaseBridge.isConfigured();
    const canReview = p => p && p.role !== 'master_admin' && p.username !== 'masteradmin';
    const scopeQueue = rows => phase1.decorateQueue(rows, adminUser, { includeActivity: false });

    if (req.method === 'GET' && pathname === '/api/admin/verification-queue') {
      let applicants = inMemoryProfiles;
      let payments = inMemoryPayments;
      if (hosted) {
        try {
          const [profiles, proofs] = await Promise.all([
            supabaseBridge.listVerificationProfiles(),
            supabaseBridge.getSupabaseSnapshot('payment_proofs', { bypassCache: true, strict: true })
          ]);
          applicants = profiles;
          payments = (proofs?.items || proofs || []).map(p => ({
            ...p,
            status: p.status === 'pending_verification' ? 'pending' : p.status,
            paid_at: p.paid_at || null
          }));
        } catch (err) {
          console.error('Supabase verification queue error:', err.message);
          res.writeHead(503, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Verification queue is temporarily unavailable.' }));
        }
      }
      const applicantsOnly = await scopeQueue(applicants.filter(canReview).map(p => ({
        ...p, district_name: p.volunteering_district || p.district_name || DISTRICTS.find(d => d.id === Number(p.district_id))?.name || 'Tamil Nadu'
      })));
      const result = queryVerificationQueue(applicantsOnly, payments, parsedUrl.query || {});
      if (!result.valid) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: result.error, errors: result.errors }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        ...result,
        notifications: inMemoryAdminNotifications.slice(0, 20),
        unread_paid_notifications: inMemoryAdminNotifications.filter(n => !n.read).length
      }));
    }

    if (req.method === 'GET' && pathname === '/api/admin/verification/audit-logs') {
      const targetId = String((parsedUrl.query && parsedUrl.query.target_user_id) || '').trim();
      if (adminUser.role !== 'master_admin') {
        if (!targetId) return sendJson(res, 403, { error: 'Choose a member to view their audit history.' });
        const target = hosted ? await supabaseBridge.getProfileById(targetId) : inMemoryProfiles.find(p => p.id === targetId);
        if (!canReview(target) || !(await scopeQueue([target])).length) return sendJson(res, 404, { error: 'Member profile not found.' });
      }
      const lim = Math.min(200, Math.max(1, Number((parsedUrl.query && parsedUrl.query.limit) || 50) || 50));
      if (supabaseBridge.isConfigured()) {
        try {
          const logs = await supabaseBridge.getVerificationAuditLogs(targetId, lim);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: true, logs }));
        } catch (err) {
          console.error('Supabase verification audit log error:', err.message);
          res.writeHead(503, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Verification audit log is temporarily unavailable.' }));
        }
      }
      let logs = targetId
        ? inMemoryVerificationAuditLogs.filter(l => l.target_user_id === targetId)
        : inMemoryVerificationAuditLogs;
      logs = [...logs].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, lim);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, logs }));
    }

    if (req.method === 'POST' && pathname === '/api/admin/verification/notifications/read') {
      inMemoryAdminNotifications.forEach(n => { n.read = true; });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }

    if (req.method === 'POST' && pathname === '/api/admin/verification/transition') {
      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = bodyStr ? JSON.parse(bodyStr) : {};
          const profileId = String(body.profile_id || '').trim();
          const nextStatus = String(body.next_status || '').trim();
          if (!profileId || !nextStatus) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'profile_id and next_status are required.' }));
          }

          const target = hosted ? await supabaseBridge.getProfileById(profileId) : inMemoryProfiles.find(p => p.id === profileId);
          if (!canReview(target) || !(await scopeQueue([target])).length) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Member profile not found.' }));
          }

          const currentVersion = Number(target.version) || 1;
          if (body.version !== undefined && body.version !== null && Number(body.version) !== currentVersion) {
            res.writeHead(409, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({
              error: 'Conflict: member verification state was updated by another admin. Please refresh and retry.',
              current_version: currentVersion,
              current_status: normalizeVerificationStatus(target)
            }));
          }
          if (body.expected_updated_at && target.updated_at && body.expected_updated_at !== target.updated_at) {
            res.writeHead(409, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({
              error: 'Conflict: stale updated_at timestamp. Please refresh and retry.',
              current_updated_at: target.updated_at,
              current_version: currentVersion
            }));
          }

          if(nextStatus==='verified'&&target.registered_on_previous_site)return sendJson(res,409,{error:'Complete the member’s Appointment & Approval review instead.'});
          const fromStatus = normalizeVerificationStatus(target);
          const check = validateVerificationTransition({
            currentStatus: fromStatus,
            nextStatus,
            actorRole: adminUser.role,
            reason: body.reason
          });
          if (!check.valid) {
            res.writeHead(check.status || 400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: check.error, field: check.field }));
          }

          const nowIso = new Date().toISOString();
          target.verification_status = nextStatus;
          target.version = currentVersion + 1;
          target.updated_at = nowIso;

          if (nextStatus === 'verified') {
            target.status = 'approved';
            if (!hosted && !target.tnv_id) target.tnv_id = generateTnvId(target.district_name);
            target.role = target.role || 'volunteer';
            if (!target.wing_name && target.wing_to_join) target.wing_name = target.wing_to_join.split('—')[0].trim();
            target.approved_at = target.approved_at || nowIso;
            target.verified_at = nowIso;
            target.verified_by = adminUser.id;
            target.verified_by_name = adminUser.full_name || adminUser.username || 'Admin';
            if (check.reason) target.verification_note = check.reason;
            target.rejection_reason = null;
          } else if (nextStatus === 'needs_info') {
            target.status = 'pending';
            target.verification_note = check.reason;
          } else if (nextStatus === 'rejected') {
            target.status = 'rejected';
            target.rejection_reason = check.reason;
            target.verification_note = check.reason;
          } else if (nextStatus === 'unverified') {
            target.status = 'pending';
            target.verified_at = null;
            target.verified_by = null;
            target.verified_by_name = null;
            target.verification_note = check.reason;
          }

          const auditEntry = {
            id: 'vaud_' + crypto.randomUUID().slice(0, 10),
            actor_id: adminUser.id,
            actor_name: adminUser.full_name || adminUser.username || 'Admin',
            actor_role: adminUser.role,
            target_user_id: target.id,
            target_tnv_id: target.tnv_id || null,
            target_name: target.full_name || target.username,
            from_status: fromStatus,
            to_status: nextStatus,
            reason: check.reason || null,
            timestamp: nowIso
          };

          if (supabaseBridge.isConfigured()) {
            const persisted = await supabaseBridge.updateVerificationProfile(profileId, currentVersion, {
              verification_status: nextStatus,
              version: currentVersion + 1,
              updated_at: nowIso,
              status: target.status,
              tnv_id: target.tnv_id,
              role: target.role,
              wing_id: target.wing_id || null,
              approved_at: target.approved_at || null,
              verified_at: target.verified_at || null,
              verified_by: target.verified_by || null,
              verified_by_name: target.verified_by_name || null,
              verification_note: target.verification_note || null,
              rejection_reason: target.rejection_reason || null
            }, auditEntry);
            if (!persisted) {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: 'Conflict: member verification state was updated by another admin. Please refresh and retry.' }));
            }
            Object.assign(target, persisted);
            auditEntry.target_tnv_id = target.tnv_id;
          }
          if (nextStatus === 'verified') {
            await notifyApproved(target);
            await phase1.recordApproval(target.id, adminUser);
          }

          if (!hosted) inMemoryVerificationAuditLogs.unshift(auditEntry);
          if (!hosted) inMemoryAuditLogs.push({
            id: 'audit_' + Date.now(),
            actor: adminUser.id,
            action: `verification_${nextStatus}`,
            target: target.id,
            detail: { from_status: fromStatus, to_status: nextStatus, reason: check.reason || null },
            at: nowIso
          });

          res.writeHead(200, { 'Content-Type': 'application/json' });
          const { password: _password, aadhaar_enc: _aadhaarEnc, ...safeTarget } = target;
          return res.end(JSON.stringify({
            ok: true,
            member: {
              ...safeTarget,
              ...deriveMemberVerificationRecord(target, supabaseBridge.isConfigured() ? [] : inMemoryPayments)
            },
            audit_entry: auditEntry
          }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Invalid request payload.' }));
        }
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/admin/verification/bulk') {
      let bodyStr = '';
      req.on('data', chunk => { bodyStr += chunk; });
      req.on('end', async () => {
        try {
          const body = bodyStr ? JSON.parse(bodyStr) : {};
          const rawIds = Array.isArray(body.profile_ids) ? body.profile_ids : [];
          const uniqueIds = Array.from(new Set(rawIds.map(id => String(id || '').trim()).filter(Boolean)));
          const nextStatus = String(body.next_status || 'verified').trim();
          const requestKey = String(body.idempotency_key || req.headers['idempotency-key'] || '').trim();
          if (requestKey.length > 200) return sendJson(res, 400, { error: 'Idempotency key is too long.' });
          const idemKey = requestKey ? JSON.stringify([adminUser.id, requestKey, [...uniqueIds].sort(), nextStatus, body.reason || '']) : '';
          const versions = (body.versions && typeof body.versions === 'object') ? body.versions : {};

          if (!uniqueIds.length) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Select at least one member for bulk action.' }));
          }
          if (uniqueIds.length > VERIFICATION_BULK_LIMIT) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: `Bulk actions are capped at ${VERIFICATION_BULK_LIMIT} members per batch.` }));
          }
          if (nextStatus !== 'verified') return sendJson(res, 400, { error: 'Bulk actions only support verification.' });
          const prior = idemKey && (hosted ? await supabaseBridge.getVerificationBulkResult(idemKey) : inMemoryBulkVerificationKeys.get(idemKey));
          if (prior) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ ...prior, idempotent: true }));
          }

          // Pre-validate all items transactionally before mutating any state
          const rows = hosted ? await supabaseBridge.getVerificationTargets(uniqueIds) : inMemoryProfiles;
          if(nextStatus==='verified'&&rows.some(p=>uniqueIds.includes(p.id)&&p.registered_on_previous_site))return sendJson(res,409,{error:'Use Appointment & Approval for previous website members.'});
          const targets = new Map(rows.filter(p => uniqueIds.includes(p.id) && canReview(p)).map(p => [p.id, p]));
          const allowed = new Set((await scopeQueue([...targets.values()])).map(p => p.id));
          const plans = [];
          for (const pid of uniqueIds) {
            const target = targets.get(pid);
            if (!target || !allowed.has(pid)) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: `Member profile not found: ${pid}` }));
            }
            const curVer = Number(target.version) || 1;
            if (versions[pid] !== undefined && versions[pid] !== null && Number(versions[pid]) !== curVer) {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: `Concurrency conflict for ${target.full_name || pid}. Refresh queue and retry.` }));
            }
            const fromStatus = normalizeVerificationStatus(target);
            const check = validateVerificationTransition({
              currentStatus: fromStatus,
              nextStatus,
              actorRole: adminUser.role,
              reason: body.reason
            });
            if (!check.valid) {
              res.writeHead(check.status || 400, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({ error: `${target.full_name || pid}: ${check.error}`, field: check.field }));
            }
            plans.push({ target, fromStatus, reason: check.reason, curVer });
          }

          const nowIso = new Date().toISOString();
          const updated = [];
          const auditEntries = [];
          const supabaseUpdates = [];
          for (const plan of plans) {
            const { target, fromStatus, reason, curVer } = plan;
            target.verification_status = nextStatus;
            target.version = curVer + 1;
            target.updated_at = nowIso;
            if (nextStatus === 'verified') {
              target.status = 'approved';
              if (!hosted && !target.tnv_id) target.tnv_id = generateTnvId(target.district_name);
              target.role = target.role || 'volunteer';
              if (!target.wing_name && target.wing_to_join) target.wing_name = target.wing_to_join.split('—')[0].trim();
              target.approved_at = target.approved_at || nowIso;
              target.verified_at = nowIso;
              target.verified_by = adminUser.id;
              target.verified_by_name = adminUser.full_name || adminUser.username || 'Admin';
              if (reason) target.verification_note = reason;
              target.rejection_reason = null;
            } else if (nextStatus === 'needs_info') {
              target.status = 'pending';
              target.verification_note = reason;
            } else if (nextStatus === 'rejected') {
              target.status = 'rejected';
              target.rejection_reason = reason;
              target.verification_note = reason;
            }
            const auditEntry = {
              id: 'vaud_' + crypto.randomUUID().slice(0, 10),
              actor_id: adminUser.id,
              actor_name: adminUser.full_name || adminUser.username || 'Admin',
              actor_role: adminUser.role,
              target_user_id: target.id,
              target_tnv_id: target.tnv_id || null,
              target_name: target.full_name || target.username,
              from_status: fromStatus,
              to_status: nextStatus,
              reason: reason || null,
              bulk: true,
              timestamp: nowIso
            };
            if (supabaseBridge.isConfigured()) {
              supabaseUpdates.push({ profile_id: target.id, expected_version: curVer, fields: {
                verification_status: nextStatus,
                updated_at: nowIso,
                status: target.status,
                tnv_id: target.tnv_id || null,
                role: target.role || null,
                approved_at: target.approved_at || null,
                verified_at: target.verified_at || null,
                verified_by: target.verified_by || null,
                verified_by_name: target.verified_by_name || null,
                verification_note: target.verification_note || null,
                rejection_reason: target.rejection_reason || null
              }, audit: auditEntry });
            }
            if (!hosted) inMemoryVerificationAuditLogs.unshift(auditEntry);
            auditEntries.push(auditEntry);
            updated.push(target.id);
          }

          const persisted = hosted && await supabaseBridge.updateVerificationProfiles(supabaseUpdates, idemKey);
          if (persisted?.idempotent) return sendJson(res, 200, persisted);
          const savedAudits = persisted?.audit_entries || auditEntries;
          const memberIds = new Map(savedAudits.map(entry => [entry.target_user_id, entry.target_tnv_id]));
          if (nextStatus === 'verified') {
            const approved = plans.map(({ target }) => ({ ...target, tnv_id: memberIds.get(target.id) }));
            await Promise.all([notifyApproved(approved), phase1.recordApproval(updated, adminUser)]);
          }

          const payload = { ok: true, count: updated.length, updated_ids: updated, audit_entries: auditEntries };
          if (idemKey && !hosted) inMemoryBulkVerificationKeys.set(idemKey, payload);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(persisted || payload));
        } catch (err) {
          if (err.status === 409) return sendJson(res, 409, { error: 'Member verification changed. Refresh the queue and retry.' });
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Invalid bulk verification request.' }));
        }
      });
      return;
    }
  }

  // --- POST /api/admin/members/block (block or unblock a member, Master Admin only) ---
  if (req.method === 'POST' && pathname === '/api/admin/members/block') {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'master_admin') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Only the Master Admin can block or unblock members.' }));
    }

    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      let body;
      try {
        body = JSON.parse(bodyStr || '{}');
      } catch (_e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Invalid request body.' }));
      }
      const { profile_id, blocked, reason } = body;
      if (!profile_id || typeof blocked !== 'boolean') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'profile_id and blocked (true/false) are required.' }));
      }
      if (profile_id === user.id) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: "You can't block your own account." }));
      }

      if (supabaseBridge.isConfigured()) {
        try {
          const updated = await supabaseBridge.setProfileBlocked(profile_id, blocked, reason);
          if (!updated) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Member not found.' }));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true, profile_id, blocked: Boolean(updated.blocked) }));
        } catch (err) {
          console.warn('Supabase block member fallback:', err.message);
          if (refuseHostedFallback(res, err, 'block member')) return;
        }
      }

      const target = inMemoryProfiles.find(p => p.id === profile_id);
      if (!target) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Member not found.' }));
      }
      if (target.role === 'master_admin') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: "The Master Admin account can't be blocked." }));
      }
      target.blocked = blocked;
      target.blocked_at = blocked ? new Date().toISOString() : null;
      target.blocked_reason = blocked ? (reason || null) : null;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, profile_id, blocked }));
    });
    return;
  }

  // --- DELETE /api/admin/members/:id (Master Admin: wipe member & all their data) ---
  if (req.method === 'DELETE' && pathname.startsWith('/api/admin/members/')) {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'master_admin') {
      return sendJson(res, 403, { error: 'Only the Master Admin can permanently delete a member.' });
    }
    const profileId = decodeURIComponent(pathname.slice('/api/admin/members/'.length)).trim();
    if (!profileId) return sendJson(res, 400, { error: 'Member ID is required.' });
    if (profileId === user.id) return sendJson(res, 400, { error: "You can't delete your own account." });

    await syncEventsFromStorage();
    let deletedInDb = false;
    if (supabaseBridge.isConfigured()) {
      try {
        const result = await supabaseBridge.deleteMemberAccount(profileId);
        if (result.forbidden) return sendJson(res, 400, { error: "The Master Admin account can't be deleted." });
        if (result.deleted) deletedInDb = true;
        else if (result.notFound && !inMemoryProfiles.some(p => p.id === profileId)) {
          return sendJson(res, 404, { error: 'Member not found.' });
        }
      } catch (err) {
        console.warn('Supabase delete member error:', err.message);
        if (refuseHostedFallback(res, err, 'delete member')) return;
      }
    }

    const memIdx = inMemoryProfiles.findIndex(p => p.id === profileId);
    if (memIdx !== -1) {
      if (inMemoryProfiles[memIdx].role === 'master_admin') {
        return sendJson(res, 400, { error: "The Master Admin account can't be deleted." });
      }
      inMemoryProfiles.splice(memIdx, 1);
      deletedInDb = true;
    } else if (!deletedInDb) {
      return sendJson(res, 404, { error: 'Member not found.' });
    }

    // Wipe in-memory payments, logs, scores, registrations, sessions & extras
    for (let i = inMemoryPayments.length - 1; i >= 0; i--) {
      if (inMemoryPayments[i].profile_id === profileId) inMemoryPayments.splice(i, 1);
    }
    for (let i = inMemoryCallLogs.length - 1; i >= 0; i--) {
      if (inMemoryCallLogs[i].profile_id === profileId) inMemoryCallLogs.splice(i, 1);
    }
    inMemoryDrafts.delete(profileId);
    for (let i = inMemoryScores.length - 1; i >= 0; i--) {
      if (inMemoryScores[i].profile_id === profileId) inMemoryScores.splice(i, 1);
    }
    for (let i = inMemoryEventRegistrations.length - 1; i >= 0; i--) {
      if (inMemoryEventRegistrations[i].user_id === profileId) inMemoryEventRegistrations.splice(i, 1);
    }
    Object.keys(inMemorySessions).forEach(t => { if (inMemorySessions[t] === profileId) delete inMemorySessions[t]; });
    Object.keys(inMemoryRefreshTokens).forEach(t => { if (inMemoryRefreshTokens[t] === profileId) delete inMemoryRefreshTokens[t]; });
    await phase1.deleteMemberExtras(profileId);
    if (!await syncEventsToStorage()) return storageFailure();

    return sendJson(res, 200, { ok: true, deleted: profileId });
  }

  // --- GET /api/admin/followups (Task T6 / Follow-ups) ---
  if (req.method === 'GET' && pathname === '/api/admin/followups') {
    const user = await getAuthUser(req);
    if (!user || (user.role !== 'master_admin' && user.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Access Refused: 403 Forbidden.' }));
    }

    const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();

    if (supabaseBridge.isConfigured()) {
      try {
        const followups = await supabaseBridge.getAdminFollowups(token);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ followups }));
      } catch (err) {
        console.error('Supabase getAdminFollowups error:', err.message);
        if (refuseHostedFallback(res, err, 'getAdminFollowups')) return;
      }
    }

    // In-memory followups
    const now = Date.now();
    const followups = [];
    inMemoryProfiles.forEach(p => {
      if (p.status !== 'pending') return;
      const calls = inMemoryCallLogs.filter(c => c.profile_id === p.id).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      const latest = calls[0];
      if (!latest) return;
      if (latest.outcome === 'scheduled' && latest.callback_at && new Date(latest.callback_at).getTime() <= now) {
        followups.push({ ...p, call_status: 'scheduled', latest_callback_at: latest.callback_at });
      } else if (latest.outcome === 'no_answer' && new Date(latest.created_at).getTime() <= now - 24 * 3600 * 1000) {
        followups.push({ ...p, call_status: 'no_answer', latest_call_at: latest.created_at });
      }
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ followups }));
  }

  // --- POST /api/admin/reveal-aadhaar (Task T5 / Step 7 - Master Admin ONLY) ---
  if (req.method === 'POST' && pathname === '/api/admin/reveal-aadhaar') {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'master_admin') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        error: 'Access Denied: Master Admin role strictly required to reveal full Aadhaar.'
      }));
    }

    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const { profile_id, admin_password } = JSON.parse(bodyStr || '{}');
        if (!profile_id) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'profile_id is required' }));
        }

        res.setHeader('Cache-Control', 'private, no-store');
        if (typeof admin_password !== 'string' || !admin_password) {
          return sendJson(res, 400, { error: 'Admin password is required.' });
        }
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
        const live = supabaseBridge.isConfigured();
        const verified = live
          ? await supabaseBridge.confirmSessionPassword(token, user.id, admin_password)
          : !IS_HOSTED && inMemoryProfiles.some(p => p.id === user.id && !p.blocked && p.password === admin_password);
        if (!verified) return sendJson(res, 401, { code: 'invalid_admin_password', error: 'Incorrect admin password.' });
        if (live) {
          const result = await supabaseBridge.revealAadhaar(token, profile_id);
          if (result?.error) return sendJson(res, result.status === 403 ? 403 : 503,
            { error: result.status === 403 ? 'Access denied.' : 'Identity service unavailable. Try again.' });
          return sendJson(res, 200, result);
        }

        // In-Memory Fallback
        const target = inMemoryProfiles.find(p => p.id === profile_id);
        if (!target) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Profile not found' }));
        }

        const plain = target.aadhaar || (target.aadhaar_enc && supabaseBridge.decryptAadhaar(target.aadhaar_enc));
        if (!plain) return sendJson(res, 404, { error: 'No identity number on file.' });

        inMemoryAuditLogs.push({
          id: 'audit_' + Date.now(),
          actor: user.id,
          action: 'reveal_aadhaar',
          target: profile_id,
          detail: { full_name: target.full_name, aadhaar_last4: target.aadhaar_last4 },
          at: new Date().toISOString()
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          profile_id,
          full_name: target.full_name,
          aadhaar: plain,
          aadhaar_last4: target.aadhaar_last4 || (plain ? plain.slice(-4) : '----'),
          audited: true
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Identity service unavailable. Try again.' }));
      }
    });
    return;
  }

  // --- POST /api/admin/log-call (Task T6 / Steps 8 & 9) ---
  if (req.method === 'POST' && pathname === '/api/admin/log-call') {
    const user = await getAuthUser(req);
    if (!user || (user.role !== 'master_admin' && user.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Access Denied: Admin role required' }));
    }

    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(bodyStr || '{}');
        const profile_id = payload.profile_id;
        let callStatus = payload.status || payload.outcome;

        // Backward compatibility mapping
        if (callStatus === 'attended') callStatus = 'Attending';
        else if (callStatus === 'no_answer') callStatus = 'No Answer';
        else if (callStatus === 'scheduled') callStatus = 'Postponed';

        const rawNotes = payload.notes !== undefined ? payload.notes : (payload.note || null);
        const notes = rawNotes ? sanitizeGlobalMultiLine(String(rawNotes)).slice(0, 1000) : null;
        // When to call again (Postponed / No Answer); ignored if it isn't a valid date
        const callbackAt = payload.callback_at && !isNaN(new Date(payload.callback_at).getTime()) ? new Date(payload.callback_at).toISOString() : null;
        if (callStatus === 'No Answer' && payload.callback_at && !callbackAt) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Invalid follow-up date and time.', field: 'callback_at' }));
        }

        if (!profile_id || !callStatus) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'profile_id and status are required' }));
        }

        const validStatuses = ['Attending', 'Not Attending', 'Postponed', 'No Answer'];
        if (!validStatuses.includes(callStatus)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: `Invalid status: ${callStatus}. Must be one of: ${validStatuses.join(', ')}` }));
        }

        const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();

        if (supabaseBridge.isConfigured()) {
          try {
            const result = await supabaseBridge.logCall(token, { profile_id, status: callStatus, notes, callback_at: callbackAt });
            if (result && !result.error) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({
                success: true,
                status: callStatus,
                notes,
                caller: user.full_name || user.username,
                ...result
              }));
            }
          } catch (liveErr) {
            console.warn('Supabase logCall fallback:', liveErr.message);
            if (refuseHostedFallback(res, liveErr, 'logCall')) return;
          }
        }

        // In-memory call log
        const logEntry = {
          id: 'call_' + Date.now(),
          profile_id,
          admin_id: user.id,
          caller: user.full_name || user.username,
          status: callStatus,
          outcome: callStatus,
          notes: notes ? notes.trim() : null,
          note: notes ? notes.trim() : null,
          callback_at: callbackAt,
          created_at: new Date().toISOString()
        };
        inMemoryCallLogs.push(logEntry);

        // Update profile latest call status
        const targetProfile = inMemoryProfiles.find(p => p.id === profile_id);
        if (targetProfile) {
          targetProfile.call_status = callStatus;
          targetProfile.total_call_attempts = (targetProfile.total_call_attempts || 0) + 1;
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, log: logEntry }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // --- GET /api/admin/call-logs (Task T6) ---
  if (req.method === 'GET' && pathname === '/api/admin/call-logs') {
    const user = await getAuthUser(req);
    if (!user || (user.role !== 'master_admin' && user.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Access Denied: Admin role required' }));
    }

    const profileId = parsedUrl.query.profile_id;
    if (!profileId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'profile_id query parameter is required' }));
    }

    const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();

    if (supabaseBridge.isConfigured()) {
      try {
        const logs = await supabaseBridge.getCallLogs(token, profileId);
        if (logs && !logs.error && Array.isArray(logs)) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ logs }));
        }
      } catch (liveErr) {
        console.warn('Supabase getCallLogs fallback:', liveErr.message);
        if (refuseHostedFallback(res, liveErr, 'getCallLogs')) return;
      }
    }

    const logs = inMemoryCallLogs.filter(c => c.profile_id === profileId).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ logs }));
  }

  // --- GET /api/admin/questions (Bilingual questions & active set) ---
  if (req.method === 'GET' && pathname === '/api/admin/questions') {
    const user = await getAuthUser(req);
    if (!['master_admin', 'dept_admin'].includes(user?.role)) return sendJson(res, 403, { error: 'Admin role required' });
    const onlyActive = parsedUrl.query.active_only === 'true';
    if (supabaseBridge.isConfigured()) {
      try {
        const questions = await supabaseBridge.getInterviewQuestions(onlyActive);
        return sendJson(res, 200, { questions });
      } catch {
        return sendJson(res, 502, { error: 'Could not load the interview questions.' });
      }
    }

    const result = onlyActive ? inMemoryQuestions.filter(q => q.active) : inMemoryQuestions;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ questions: result }));
  }

  if (pathname.startsWith('/api/admin/questions') && req.method !== 'GET') {
    const user = await getAuthUser(req);
    if (user?.role !== 'master_admin') return sendJson(res,403,{error:'Master Admin required.'});
    return sendJson(res,409,{error:'The standard 16-question rubric is locked.'});
  }
  if (req.method === 'GET' && pathname === '/api/public/contacts') {
    try {
      const contacts = [];
      if (supabaseBridge.isConfigured()) {
        for (let offset = 0; ; offset += 500) {
          const rows = await supabaseBridge.adminRows('appointed_contacts', '?order=id&limit=500&offset=' + offset);
          contacts.push(...rows.flatMap(row => publicContact(row, row.directory_contact)));
          if (rows.length < 500) break;
        }
      } else {
        for (const v of inMemoryVerifications) {
          contacts.push(...publicContact(inMemoryProfiles.find(p => p.id === v.profile_id), v.directory_contact));
        }
      }
      return sendJson(res, 200, { contacts });
    } catch {
      return sendJson(res, 503, { error: 'Directory temporarily unavailable.' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/admin/appointment-contact') {
    const user = await getAuthUser(req);
    if (!['master_admin', 'dept_admin'].includes(user?.role)) return sendJson(res, 403, { error: 'Admin required.' });
    try {
      const { profile_id, contact } = JSON.parse(await getTaskReqRawBody(req));
      const settings = validateContact(contact);
      if (!contact || !settings || typeof profile_id !== 'string' || !profile_id) return sendJson(res, 400, { error: 'Check jurisdiction and official contact information.' });
      if (supabaseBridge.isConfigured()) {
        const rows = await supabaseBridge.adminRows('verifications', '?profile_id=eq.' + encodeURIComponent(profile_id) + '&select=profile_id', 'PATCH', { directory_contact: settings });
        if (!rows.length) return sendJson(res, 404, { error: 'Appointment not found.' });
      } else {
        const record = inMemoryVerifications.find(v => v.profile_id === profile_id);
        if (!record) return sendJson(res, 404, { error: 'Appointment not found.' });
        record.directory_contact = settings;
      }
      return sendJson(res, 200, { success: true });
    } catch {
      return sendJson(res, 503, { error: 'Could not update directory settings.' });
    }
  }

  // --- GET /api/admin/scores (Task T7) ---
  if (req.method === 'GET' && pathname === '/api/admin/scores') {
    const user = await getAuthUser(req);
    if (!user || (user.role !== 'master_admin' && user.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Access Denied: Admin role required' }));
    }

    const profileId = parsedUrl.query.profile_id;
    if (!profileId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'profile_id query parameter is required' }));
    }

    const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();

    if (supabaseBridge.isConfigured()) {
      try {
        const filter = '?profile_id=eq.' + encodeURIComponent(profileId);
        const [scores, [evaluation], [verification]] = await Promise.all([
          supabaseBridge.getInterviewScores(token, profileId),
          supabaseBridge.adminRows('interview_evaluations', filter),
          supabaseBridge.adminRows('verifications', filter + '&select=directory_contact')
        ]);
        return sendJson(res, 200, { scores, draft: evaluation?.draft, recommendedRole: evaluation?.recommended_role, contact: verification?.directory_contact });
      } catch {
        return sendJson(res, 502, { error: 'Could not load saved interview scores.' });
      }
    }

    const scores = inMemoryScores.filter(s => s.profile_id === profileId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ scores, draft: inMemoryDrafts.get(profileId),
      recommendedRole: scores[0]?.recommendedRole,
      contact: inMemoryVerifications.find(v => v.profile_id === profileId)?.directory_contact }));
  }

  // --- POST /api/admin/save-scores (Task T7 / Step 10) ---
  if (req.method === 'POST' && pathname === '/api/admin/save-scores') {
    const user = await getAuthUser(req);
    if (!user || (user.role !== 'master_admin' && user.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Access Denied: Admin role required' }));
    }

    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const { profile_id, scores, draft = false, tie_breaker = false } = JSON.parse(bodyStr || '{}');
        if (typeof profile_id !== 'string' || !profile_id || !Array.isArray(scores)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'profile_id and scores array are required' }));
        }

        const bank = supabaseBridge.isConfigured() ? await supabaseBridge.getInterviewQuestions(true).catch(() => null) : STANDARD_QUESTIONS;
        if (!Array.isArray(bank)) return sendJson(res, 502, { error: 'Could not load the interview questions.' });
        const allowed = new Set(bank.filter(q=>q.active).map(q=>Number(q.id)));
        if (allowed.size !== 16 || !scores.length || typeof draft !== 'boolean' || typeof tie_breaker !== 'boolean' ||
            scores.some(x => !x || !['string','number'].includes(typeof x.question_id) ||
              !/^\d+$/.test(x.question_id) || !allowed.delete(Number(x.question_id)) || (!(draft && x.score === null) && ![0,0.5,1].includes(x.score)) ||
              typeof (x.note ?? '') !== 'string' || x.note?.length > 4000) || ((draft || tie_breaker) && allowed.size)) {
          return sendJson(res,400,{error:'Check the active questions, marks and remarks. Tie-break requires a complete sheet.'});
        }
        const suggestion = !draft && !allowed.size
          ? recommendedRole(scores.reduce((n, item) => n + item.score, tie_breaker ? 0.5 : 0)) : null;
        for (const item of scores) {
          item.tie_breaker = tie_breaker;
          item.note = sanitizeGlobalMultiLine(String(item.note || ''));
        }

        const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();

        if (supabaseBridge.isConfigured()) {
          try {
            const result = await supabaseBridge.saveScores(token, profile_id, scores, draft, suggestion);
            if (result?.success) return sendJson(res, 200, result);
            return sendJson(res, result?.status || 502, { error: result?.error || 'Score write failed' });
          } catch {
            return sendJson(res, 502, { error: 'Could not save scores.' });
          }
        }

        if (draft) {
          if (!inMemoryProfiles.some(p => p.id === profile_id)) return sendJson(res, 404, { error: 'Applicant not found.' });
          inMemoryDrafts.set(profile_id, scores);
          return sendJson(res, 200, { success: true, is_complete: false });
        }
        inMemoryDrafts.delete(profile_id);
        // In-memory score saving
        scores.forEach(item => {
          const qId = parseInt(item.question_id);
          const sc = parseFloat(item.score);
          const existingIdx = inMemoryScores.findIndex(s => s.profile_id === profile_id && s.question_id === qId);
          const scoreObj = {
            profile_id,
            question_id: qId,
            score: sc,
            tie_breaker,
            note: item.note || null,
            scored_by: user.id,
            updated_at: new Date().toISOString()
          };
          if (existingIdx !== -1) {
            inMemoryScores[existingIdx] = scoreObj;
          } else {
            inMemoryScores.push(scoreObj);
          }
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        const saved = inMemoryScores.filter(s => s.profile_id === profile_id);
        const label = saved.length === 16 ? recommendedRole(saved.reduce((n, s) => n + s.score, saved.some(s => s.tie_breaker) ? 0.5 : 0)) : null;
        saved.forEach(s => { s.recommendedRole = label; });
        return res.end(JSON.stringify({ success: true, saved_count: scores.length, recommendedRole: label, is_complete: saved.length === 16 }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // --- POST /api/admin/approve (Task T8 / Step 11) ---
  if (req.method === 'POST' && pathname === '/api/admin/approve') {
    const user = await getAuthUser(req);
    if (!user || (user.role !== 'master_admin' && user.role !== 'dept_admin')) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Access Denied: Admin role required' }));
    }

    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const { profile_id, role, wing_id, notes = '', contact } = JSON.parse(bodyStr || '{}');
        const settings = validateContact(contact);
        if (!settings) return sendJson(res, 400, { error: 'Check jurisdiction and official contact information.' });
        if (typeof notes !== 'string' || notes.length > 4000) return sendJson(res, 400, { error: 'Invalid appointment remarks.' });
        const remarks = sanitizeGlobalMultiLine(notes.trim());
        const wingName = typeof wing_id === 'string' && !/^\d+$/.test(wing_id) ? wing_id : null;
        if (wing_id != null && !(wingName ? appointmentWings.includes(wingName)
          : ['string','number'].includes(typeof wing_id) && Number.isSafeInteger(Number(wing_id)) && Number(wing_id) > 0)) {
          return sendJson(res, 400, { error: 'Select a valid wing.' });
        }
        if (!profile_id) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'profile_id is required' }));
        }

        if (/admin/i.test(String(role || '')) && user.role !== 'master_admin') {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Only the Master Admin can assign admin roles.' }));
        }
        const assignedRole = role || 'volunteer';
        if (assignedRole !== 'volunteer' && !appointmentRoles.includes(assignedRole) && !(await phase1.designations()).some(r => r.label === assignedRole)) {
          return sendJson(res,400,{error:'Select an active designation.'});
        }
        const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();

        if (supabaseBridge.isConfigured()) {
          try {
            const candidate=await supabaseBridge.getProfileById(profile_id);
            if(!candidate)return sendJson(res,404,{error:'Member unavailable.'});
            if(candidate.registered_on_previous_site){
              const {requests,canAppoint}=require('./routes/migrated');
              const edits=await supabaseBridge.getSupabaseSnapshot(requests,{strict:true,bypassCache:true})||{};
              if(!canAppoint(candidate,edits,user.role))return sendJson(res,409,{error:'Master Admin portfolio approval is required before appointment.'});
              if(!role)return sendJson(res,400,{error:'Choose an appointment designation.'});
            }
            const result = await supabaseBridge.approveApplicant(token, {
              profile_id,
              role: assignedRole,
              wing_id: wingName ? null : Number(wing_id) || null, wing_name: wingName, remarks, contact: settings
            });
            if (result?.tnv_id || result?.profile?.tnv_id) {
              const status = result.status || result.profile?.status || 'approved';
              const tnvId = result.tnv_id || result.profile?.tnv_id;
              const assignedRoleRet = assignedRole;
              const approvedProfile = result.profile?.email ? result.profile : await supabaseBridge.getProfileById(profile_id).catch(() => null);
              if (approvedProfile) await notifyApproved({ ...approvedProfile, tnv_id: tnvId || approvedProfile.tnv_id, role: assignedRoleRet });
              const approval = await phase1.recordApproval(profile_id, user);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({
                ...result,
                ...(approval || {}),
                status,
                tnv_id: tnvId,
                role: assignedRoleRet
              }));
            } else if (result && result.error) {
              res.writeHead(result.status || 400, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({
                error: result.error,
                missing_question_ids: result.missing_question_ids
              }));
            }
          } catch (liveErr) {
            console.error('Could not confirm approval:', liveErr.message);
          }
          return sendJson(res, 502, { error: 'Could not confirm approval. Refresh the queue before retrying.' });
        }

        // In-Memory Approval
        const target = inMemoryProfiles.find(p => p.id === profile_id);
        if (!target) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Applicant profile not found' }));
        }

        if (target.status === 'approved') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Applicant is already approved' }));
        }

        if (inMemoryDrafts.has(profile_id)) return sendJson(res, 409, { error: 'Save the current draft before approval.' });
        // Verify all active questions are scored
        const applicantScores = inMemoryScores.filter(s => s.profile_id === profile_id);
        const scoredQuestionIds = new Set(applicantScores.map(s => s.question_id));
        const activeQuestions = STANDARD_QUESTIONS.filter(q => q.active);
        const missing = activeQuestions.filter(q => !scoredQuestionIds.has(q.id)).map(q => q.id);

        if (missing.length > 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            error: 'Cannot approve applicant: all active interview questions must be scored',
            missing_question_ids: missing
          }));
        }

        const totalScore = applicantScores.reduce((acc, s) => acc + s.score, 0) + (applicantScores.some(x => x.tie_breaker) ? 0.5 : 0);
        const tnvId = generateTnvId(target.district_name);

        const prevStatus = normalizeVerificationStatus(target);
        const nowIso = new Date().toISOString();
        target.status = 'approved';
        target.verification_status = 'verified';
        target.approved_at = nowIso;
        target.verified_at = nowIso;
        target.verified_by = user.id;
        target.verified_by_name = user.full_name || user.username || 'Admin';
        target.version = (Number(target.version) || 1) + 1;
        target.updated_at = nowIso;
        target.appointment_title = assignedRole;
        target.role = 'volunteer';
        target.tnv_id = tnvId;
        target.wing_name = wingName;
        target.wing_id = wingName ? null : Number(wing_id) || null;

        inMemoryVerifications.push({
          profile_id,
          appointment_remarks: remarks,
          total_score: totalScore,
          recommended_role: recommendedRole(totalScore),
          directory_contact: settings,
          approved_by: user.id,
          approved_at: nowIso
        });

        inMemoryVerificationAuditLogs.unshift({
          id: 'vaud_' + crypto.randomUUID().slice(0, 10),
          actor_id: user.id,
          actor_name: user.full_name || user.username || 'Admin',
          actor_role: user.role,
          target_user_id: profile_id,
          target_tnv_id: tnvId,
          target_name: target.full_name || target.username,
          from_status: prevStatus,
          to_status: 'verified',
          reason: null,
          timestamp: nowIso
        });

        inMemoryAuditLogs.push({
          id: 'audit_' + Date.now(),
          actor: user.id,
          action: 'approve_applicant',
          target: profile_id,
          detail: { role: assignedRole, total_score: totalScore, tnv_id: tnvId },
          at: new Date().toISOString()
        });

        await notifyApproved(target);
        const approval = await phase1.recordApproval(profile_id, user);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ...(approval || {}),
          success: true,
          profile_id,
          tnv_id: tnvId,
          wing_name: target.wing_name,
          role: assignedRole,
          status: 'approved',
          total_score: totalScore,
          approved_at: new Date().toISOString()
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }



  // --- POST /api/record-payment (Step 4) ---
  if (req.method === 'POST' && pathname === '/api/record-payment') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const authHeader = req.headers['authorization'] || '';
        const token = authHeader.replace(/^Bearer\s+/i, '').trim();

        const body = bodyStr ? JSON.parse(bodyStr) : {};
        const details = receiptDetails(body);
        if (details.error) return sendJson(res, 400, details);
        // Live Supabase Payment Recording
        if (supabaseBridge.isConfigured() && token) {
          const screenshot = body.screenshot || null;
          let gatewayRef = (body.gateway_ref || body.utr || body.mock_marker || '').toString().trim();
          if (!gatewayRef && screenshot) {
            gatewayRef = `SCREENSHOT-${crypto.randomUUID()}`;
          }
          if (!screenshot && !isValidUtrNumber(gatewayRef)) {
            return sendJson(res, 400, { error: 'Upload a screenshot or enter a valid 12-digit UTR.' });
          }
          const livePayment = await supabaseBridge.recordPayment(token, gatewayRef, screenshot, details);
          if (livePayment.error) {
            res.writeHead(livePayment.status || 500, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify(livePayment));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(livePayment));
        }

        const authUser = await getAuthUser(req);
        let user = authUser;

        // Fallback for direct profile_id ONLY in non-production test mode
        if (!user && bodyStr && process.env.NODE_ENV !== 'production') {
          try {
            const parsed = JSON.parse(bodyStr);
            if (parsed.profile_id) {
              user = inMemoryProfiles.find(p => p.id === parsed.profile_id);
            }
          } catch (_e) { }
        }

        if (!user) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Unauthorized: valid bearer token required' }));
        }

        const clientIp = req.socket.remoteAddress || 'unknown';
        const rateLimitKey = `${clientIp}_${user.id}`;
        if (!checkPaymentRateLimit(rateLimitKey)) {
          res.writeHead(429, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: false,
            error: 'Too many payment verification attempts. Please wait 15 minutes before retrying.'
          }));
        }

        const screenshot = body.screenshot || null;
        let gatewayRef = (body.gateway_ref || body.utr || body.mock_marker || '').toString().trim();

        // If volunteer uploaded a screenshot without manual UTR typing, auto-generate a verification reference
        if (!gatewayRef && screenshot) {
          gatewayRef = `SCREENSHOT-${user.id.slice(0, 8)}-${Date.now()}`;
        }

        // Strict UTR validation (only when manual UTR is provided and not screenshot/mock mode)
        if (!screenshot && !body.mock_marker && !body.mock_fail && !gatewayRef.startsWith('mock_tx_')) {
          if (!isValidUtrNumber(gatewayRef)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({
              success: false,
              error: 'Please upload your UPI payment screenshot or enter a valid 12-digit UTR.'
            }));
          }
        }

        // Check for duplicate UTR usage across all recorded payments (Double Payment / Fraud Guard)
        const duplicateUtr = inMemoryPayments.find(p => p.gateway_ref === gatewayRef && p.profile_id !== user.id && p.status === 'paid');
        if (duplicateUtr) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: false,
            error: 'This UPI transaction reference has already been claimed for another membership receipt.'
          }));
        }

        // Idempotency: Return existing receipt or pending record for identical idempotency_key or gateway_ref
        const reqIdemKey = String(req.headers['idempotency-key'] || body.idempotency_key || '').trim();
        if (reqIdemKey) {
          const existingByIdem = inMemoryPayments.find(p => p.profile_id === user.id && p.idempotency_key === reqIdemKey);
          if (existingByIdem) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({
              success: existingByIdem.status !== 'failed',
              status: existingByIdem.status,
              payment_status: existingByIdem.status,
              receipt_no: existingByIdem.receipt_no || null,
              amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
              currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
              signed_url: existingByIdem.receipt_no ? `/api/receipts/${existingByIdem.receipt_no}.pdf` : null,
              message: 'Payment was previously recorded (idempotent response)'
            }));
          }
        }

        const existingPayment = inMemoryPayments.find(p => p.gateway_ref === gatewayRef && p.status === 'paid');
        if (existingPayment) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: true,
            status: 'paid',
            receipt_no: existingPayment.receipt_no,
            amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
            currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
            signed_url: `/api/receipts/${existingPayment.receipt_no}.pdf`,
            message: 'Payment was previously recorded (idempotent response)'
          }));
        }

        if (user.payment_status === 'pending_verification') {
          return sendJson(res, 409, {error:'Payment proof is already awaiting verification.'});
        }
        const userPay = latestLocalPayment(user.id);
        const paidAt = userPay?.paid_at || user.membership_paid_at;
        const priorEnd = user.previous_membership_expiry;
        const period = membershipPeriod(user, new Date(), {
          paidAt: paidAt || user.previous_payment_verified_on || (user.membership_paid && user.payment_confirmed_at)
        });
        const active = !paidAt && priorEnd
          ? priorEnd > new Date().toLocaleDateString('en-CA', {timeZone:'Asia/Kolkata'})
          : period.paid ? !period.expired : user.membership_paid;
        if (active) {
          if (userPay) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({
              success: true,
              status: 'paid',
              receipt_no: userPay.receipt_no,
              amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
              currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
              signed_url: `/api/receipts/${userPay.receipt_no}.pdf`,
              message: 'Membership fee is already paid'
            }));
          }
          return sendJson(res, 409, {error:'Membership is already paid. Check your expiry date.'});
        }

        // Check if mock fail
        const isMockFailure = body.mock_fail === true || gatewayRef.includes('fail');
        if (isMockFailure) {
          inMemoryPayments.push({
            id: 'pay_' + Date.now(),
            profile_id: user.id,
            amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
            currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
            idempotency_key: reqIdemKey || null,
            status: 'failed',
            gateway_ref: gatewayRef,
            created_at: new Date().toISOString()
          });

          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: false,
            status: 'failed',
            error: 'Payment failed. Registration and queue entry are unaffected.'
          }));
        }

        // If screenshot or UTR submitted by volunteer: Mark as 'pending_verification'
        // Receipt is NOT issued yet; Admin or verified gateway webhook must confirm payment first
        inMemoryPayments.push({
          id: 'pay_' + Date.now(),
          profile_id: user.id,
          amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
          currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
          idempotency_key: reqIdemKey || null,
          status: 'pending_verification',
          gateway_ref: gatewayRef,
          details: { ...details, full_name: user.full_name, address: details.address || user.address },
          screenshot: screenshot,
          created_at: new Date().toISOString()
        });

        user.payment_status = 'pending_verification';
        user.payment_screenshot = screenshot;
        user.gateway_ref = gatewayRef;
        user.payment_submitted_at = new Date().toISOString();

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          status: 'pending_verification',
          payment_status: 'pending_verification',
          amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
          currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
          message: 'Payment proof submitted successfully. Our team will verify and issue your official receipt.'
        }));

      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Payment error: ' + err.message }));
      }
    });
    return;
  }

  if (req.method === 'GET' && (pathname === '/api/membership-receipts' || pathname.startsWith('/api/receipts/'))) {
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      const viewer = await getAuthUser(req);
      if (!viewer) return sendJson(res, 401, { error: 'Sign in to view receipts.' });
      const admin = ['master_admin','admin'].includes(viewer.role);
      if (pathname === '/api/membership-receipts') {
        const filing = parsedUrl.query.filing === '1';
        const ledger = parsedUrl.query.ledger === '1';
        const listing = ledger || filing;
        if (listing && !admin) return sendJson(res, 403, { error: 'Admin access required.' });
        const rows = supabaseBridge.isConfigured()
          ? await supabaseBridge.membershipReceipts(listing ? 'receipt_no=not.is.null' : 'profile_id=eq.' + encodeURIComponent(viewer.id))
          : inMemoryPayments.filter(p => p.status === 'paid' && p.receipt_no && (listing || p.profile_id === viewer.id));
        const receipts = rows.map(p => {
          const d = p.details || {};
          const pan = d.pan_number || d.pan || '';
          return {
            receipt_no: p.receipt_no, amount: p.amount_inr, verified_at: p.paid_at, utr: p.gateway_ref,
            ...(listing ? { profile_id: p.profile_id, donor_name: d.full_name || p.full_name,
              address: d.address || p.address, bank_name: d.bank_name, branch_name: d.branch_name,
              pan_number: pan, taxDeductionRequested: d.taxDeductionRequested === true || Boolean(pan.trim()) } : {})
          };
        });
        return sendJson(res, 200, { receipts: filing ? receipts.filter(r => r.taxDeductionRequested) : receipts });
      }
      const receiptNo = pathname.slice('/api/receipts/'.length).replace(/%2f/i, '/').replace(/\.pdf$/i, '');
      if (!/^(M\/RCP-\d+|TNV-R-[\d-]+)$/.test(receiptNo)) return sendJson(res, 404, { error: 'Receipt not found.' });
      const payment = await memberReceipt(receiptNo);
      if (!payment || (!admin && viewer.id !== payment.profile_id)) return sendJson(res, 404, { error: 'Receipt not found.' });
      const member = payment.full_name ? payment : inMemoryProfiles.find(p => p.id === payment.profile_id);
      if (!member) return sendJson(res, 404, { error: 'Member not found.' });
      const pdf = await membershipPdf(publicBaseUrl(req), payment, member);
      res.writeHead(200, {
        'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store',
        'Content-Disposition': `${parsedUrl.query.download ? 'attachment' : 'inline'}; filename="${receiptNo.replace('/', '-')}.pdf"`
      });
      return res.end(pdf);
    } catch (error) {
      console.error('Receipt unavailable:', error.message);
      return sendJson(res, 503, { error: 'Could not load receipts. Please retry.' });
    }
  }

  // --- POST /api/admin/verify-payment ---
  // Master Admin verifies screenshot proof and issues official receipt
  if (req.method === 'POST' && pathname === '/api/admin/verify-payment') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const adminUser = await getAuthUser(req);
        if (!adminUser || (adminUser.role !== 'admin' && adminUser.role !== 'master_admin' && !adminUser.is_admin)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Unauthorized: Master Admin access required' }));
        }

        const body = bodyStr ? JSON.parse(bodyStr) : {};
        const { applicant_id } = body;
        const action = body.action === 'reject' ? 'reject' : 'approve';
        const remark = String(body.remark || '').trim().slice(0, 300);
        let applicant = inMemoryProfiles.find(p => p.id === applicant_id);

        if (!applicant && supabaseBridge.isConfigured()) {
          try {
            const spProfile = await supabaseBridge.getProfileById(applicant_id);
            if (spProfile) {
              applicant = spProfile;
            }
          } catch (_e) { }
        }

        if (!applicant) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Applicant record not found' }));
        }

        // Review the latest proof independently of earlier years' decisions.
        const live = supabaseBridge.isConfigured();
        const proof = live
          ? (await supabaseBridge.getSupabaseSnapshot('payment_proofs', {bypassCache:true, strict:true}))
            ?.find(row => row.profile_id === applicant_id)
          : inMemoryPayments.findLast(row => row.profile_id === applicant_id && row.gateway_ref === applicant.gateway_ref);
        if (!proof?.gateway_ref || (body.reference && body.reference !== proof.gateway_ref)) {
          return sendJson(res,409,{error:'Payment proof changed. Refresh before reviewing.'});
        }
        const previous = proof.status === 'paid' ? 'approve' : proof.status === 'rejected' ? 'reject' : null;
        if (previous === action) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: action === 'approve' ? 'This payment is already approved.' : 'This payment is already rejected.' }));
        }
        if (previous && remark.length < 4) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Write a remark explaining why the decision is being changed.', field: 'remark' }));
        }
        const by = adminUser.full_name || adminUser.username || 'Admin';

        const previousReceipt = proof.receipt_no || proof.voided_receipt;
        let saved;
        if (live) {
          saved = await supabaseBridge.reviewMembershipPayment(applicant_id, action, { reference:proof.gateway_ref });
          if (saved.error) return sendJson(res, saved.status || 500, saved);
          applicant.gateway_ref = saved.gateway_ref;
        }
        const currentPayment = live ? null : proof;
        if (action === 'reject') {
          const voidedReceipt = previous === 'approve' ? previousReceipt : null;
          applicant.payment_status = 'rejected';
          applicant.membership_paid = false;
          applicant.receipt_no = null;
          applicant.membership_paid_at = null;
          if (currentPayment) currentPayment.status = 'rejected';
          const decisions = await phase1.recordPaymentDecision(applicant_id, { action, remark, by, voided_receipt: voidedReceipt, edit: Boolean(previous) });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: true, status: 'rejected', payment_decisions: decisions, message: previous ? 'Decision changed to rejected.' : 'Payment rejected.' }));
        }

        // Approve: issue a receipt (a payment approved before keeps its number)
        const receiptNo = saved?.receipt_no || previousReceipt || generateReceiptNo();
        const paidAt = saved?.paid_at || new Date().toISOString();

        applicant.membership_paid = true;
        applicant.payment_status = 'paid';
        applicant.receipt_no = receiptNo;
        applicant.membership_paid_at = paidAt;

        const pRecObj = {
          id: 'pay_' + Date.now(),
          profile_id: applicant.id,
          amount_inr: MEMBERSHIP_FEE_INR,
          status: 'paid',
          gateway_ref: applicant.gateway_ref || 'UPI-HDFC',
          receipt_no: receiptNo,
          paid_at: paidAt
        };
        const pRecord = currentPayment;
        if (pRecord) {
          pRecord.status = 'paid';
          pRecord.receipt_no = receiptNo;
          pRecord.paid_at = paidAt;
        } else if (!saved) {
          inMemoryPayments.push(pRecObj);
        }
        markPaidConfirmedOnProfile(applicant, paidAt, pRecord || pRecObj);

        // Queue tree-plantation record only once payment is verified
        const treeRecord = (() => {
          if (!applicant.tree_dedication) return null;
          const year = new Date(paidAt).getFullYear();
          const existingTree = inMemoryTreePlantations.find(t => t.profile_id === applicant.id && t.year === year);
          if (existingTree) return existingTree;
          const td = applicant.tree_dedication || {
            dedicate_for: 'self',
            honoree_name: applicant.full_name,
            occasion: '',
            custom_occasion: '',
            note: ''
          };
          const rec = {
            id: `tree_${crypto.randomUUID().slice(0, 10)}`,
            profile_id: applicant.id,
            tnv_id: applicant.tnv_id || null,
            member_name: applicant.full_name,
            receipt_no: receiptNo,
            year,
            status: 'queued',
            ...td,
            honoree_name: td.dedicate_for === 'other' ? td.honoree_name : applicant.full_name,
            created_at: paidAt
          };
          inMemoryTreePlantations.unshift(rec);
          return rec;
        })();
        void treeRecord;

        await notify({
          to: applicant.email,
          toName: applicant.full_name,
          ...mailTemplates.paymentVerified({
            full_name: applicant.full_name,
            receipt_no: receiptNo,
            amount: MEMBERSHIP_FEE_INR,
            tree_dedication: applicant.tree_dedication || null
          }),
          kind: 'payment',
          meta: { profile_id: applicant.id, receipt_no: receiptNo }
        });

        const decisions = await phase1.recordPaymentDecision(applicant_id, { action, remark, by, receipt_no: receiptNo, edit: Boolean(previous) });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          status: 'paid',
          payment_decisions: decisions,
          paid_at: paidAt,
          receipt_no: receiptNo,
          amount_inr: MEMBERSHIP_FEE_INR,
          signed_url: `/api/receipts/${receiptNo}.pdf`,
          message: `Payment verified. Receipt ${receiptNo} generated and emailed to ${applicant.email}.`
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Payment verification failed: ' + err.message }));
      }
    });
    return;
  }

  // --- POST /api/supporting-member/register (TNV 365) ---
  // Server-derived ₹365 INR plan, idempotency protection, and existing-volunteer linking.
  if (req.method === 'POST' && pathname === '/api/supporting-member/register') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const body = bodyStr ? JSON.parse(bodyStr) : {};
        const idemKey = String(req.headers['idempotency-key'] || body.idempotency_key || '').trim();
        if (idemKey) {
          const existingOrder = inMemorySupportingOrders.find(o => o.idempotency_key === idemKey);
          if (existingOrder) {
            const linkedProfile = inMemoryProfiles.find(p => p.id === existingOrder.profile_id);
            const caller = await getAuthUser(req);
            if (!linkedProfile || (caller?.id !== linkedProfile.id && (
              String(body.email || '').trim().toLowerCase() !== linkedProfile.email || body.password !== linkedProfile.password
            ))) {
              return sendJson(res, 409, { error: 'This checkout key is already in use.' });
            }
            const publicProfile = linkedProfile ? (() => { const { aadhaar_enc: _, password: __, ...rest } = linkedProfile; return rest; })() : null;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({
              ok: true,
              idempotent: true,
              order_id: existingOrder.id,
              amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
              currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
              plan: SUPPORTING_MEMBERSHIP_PLAN,
              profile: publicProfile
            }));
          }
        }

        const fullName = sanitizeGlobalSingleLine(body.full_name || '');
        const nameErr = validateGlobalPersonName(fullName, 'Full name');
        if (nameErr) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: nameErr, field: 'full_name' }));
        }

        const email = sanitizeGlobalSingleLine(body.email || '').toLowerCase();
        if (!EMAIL_REGEX.test(email)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Enter a valid email address.', field: 'email' }));
        }

        const phoneNorm = normalizeGlobalPhone(
          body.phone_country_code || body.phone_national
            ? { country_code: body.phone_country_code, national_number: body.phone_national, e164: body.phone }
            : body.phone
        );
        const phoneErr = validateGlobalPhoneNorm(phoneNorm, 'phone number');
        if (phoneErr) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: phoneErr, field: 'phone' }));
        }

        const country = sanitizeGlobalSingleLine(body.country || '') || 'India';
        const residency = ['tamil_nadu', 'india', 'abroad'].includes(body.residency)
          ? body.residency
          : (country !== 'India' ? 'abroad' : (sanitizeGlobalSingleLine(body.state || '') === 'Tamil Nadu' ? 'tamil_nadu' : 'india'));
        const abroad = residency === 'abroad';
        const inTN = residency === 'tamil_nadu';

        const state = sanitizeGlobalSingleLine(body.state || '');
        if (country === 'India' && !state) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Select your state.', field: 'state' }));
        }
        const homeDistrict = sanitizeGlobalSingleLine(body.home_district || '');
        if (residency === 'india' && !homeDistrict) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Enter your district.', field: 'home_district' }));
        }

        const districtId = parseInt(body.district_id, 10);
        const districtObj = DISTRICTS.find(d => d.id === districtId);
        if (!districtObj) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Choose a valid district.', field: 'district_id' }));
        }

        let zone = null;
        let zoneName = null;
        let ward = null;
        if (inTN && districtId === CHENNAI_DISTRICT_ID) {
          const problem = validateZoneWard(body.zone, body.ward);
          if (problem) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: problem.error, field: problem.field }));
          }
          zone = Number(body.zone);
          ward = Number(body.ward);
        }

        const pincode = sanitizeGlobalSingleLine(body.pincode || '');
        if (abroad ? !/^[A-Za-z0-9 -]{3,10}$/.test(pincode) : !/^\d{6}$/.test(pincode)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            error: abroad ? 'Enter a valid postal code.' : 'PIN code must contain exactly 6 digits.',
            field: 'pincode'
          }));
        }

        const cleanSmPanchayat = inTN ? sanitizeGlobalSingleLine(body.panchayat || '') : '';
        if (cleanSmPanchayat && (cleanSmPanchayat.length > 120 || !/[A-Za-z0-9\u0B80-\u0BFF]/.test(cleanSmPanchayat))) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            error: 'Area / Village / Locality must contain letters or numbers (max 120 characters).',
            field: 'panchayat'
          }));
        }

        const td = body.tree_dedication ? validateTreeDedication(body.tree_dedication, fullName) : { ok: true, dedication: null };
        if (!td.ok) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: td.error, field: td.field }));
        }

        if (body.consent !== true) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Please accept the Terms & Conditions and Privacy Policy to continue.', field: 'consent' }));
        }

        const authUser = await getAuthUser(req);
        if (req.headers.authorization && !authUser) return sendJson(res, 401, { error: 'Sign in again to continue.' });
        if (authUser?.role === 'ngo') return sendJson(res, 403, { error: 'Use a member account for Supporting Membership.' });
        if (supabaseBridge.isConfigured()) {
          let profile;
          let session;
          if (authUser && !authUser.id.startsWith('usr_')) {
            if (String(authUser.email || '').toLowerCase() !== email) {
              return sendJson(res, 400, { field: 'email', error: 'Use the email of the account you are signed in to.' });
            }
            profile = await supabaseBridge.linkSupportingMembership(authUser.id, td.dedication || undefined);
          } else {
            if (typeof body.password !== 'string' || body.password.length < 6 || body.password !== body.confirm_password) {
              return sendJson(res, 400, { field: 'password', error: 'Enter a matching password of at least 6 characters.' });
            }
            let result = await supabaseBridge.registerUser({
              username: await generateUsername(email), email, password: body.password,
              full_name: fullName, phone: phoneNorm.e164, address: '', district_id: districtId,
              volunteering_district: districtObj.name, pincode: abroad ? null : pincode,
              panchayat: cleanSmPanchayat || null, assembly_constituency: inTN ? body.assembly_constituency : null,
              participation_type: 'membership', tree_dedication: td.dedication
            });
            if (result.status === 409 && result.field === 'email' && idemKey) {
              const login = await supabaseBridge.loginUser(email, body.password);
              if (login.profile?.participation_type === 'membership' && !login.profile.blocked) {
                result = { profile: login.profile, session: login.session };
              }
            }
            if (result.error) return sendJson(res, result.status || 400, { field: result.field, error: result.status === 500 ? 'Could not create the account. Try again shortly.' : result.error });
            profile = result.profile;
            session = result.session;
            await phase1.saveRegistrationExtras(profile.id, { ...body, participation_type: 'membership', id_consent: true }, districtId);
          }
          return sendJson(res, 201, {
            ok: true, order_id: profile.id, amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
            currency: SUPPORTING_MEMBERSHIP_PLAN.currency, plan: SUPPORTING_MEMBERSHIP_PLAN,
            linked_existing: Boolean(authUser), profile, ...(session && { session })
          });
        }
        let profile = authUser && authUser.role !== 'ngo'
          ? inMemoryProfiles.find(p => p.id === authUser.id)
          : null;
        let sessionToken = null;

        if (!profile) {
          const existingByEmail = inMemoryProfiles.find(p => (p.email || '').toLowerCase() === email);
          if (existingByEmail) {
            if (typeof body.password === 'string' && body.password && existingByEmail.password === body.password) {
              profile = existingByEmail;
            } else {
              res.writeHead(409, { 'Content-Type': 'application/json' });
              return res.end(JSON.stringify({
                error: 'An account already uses this email. Sign in first to link your Supporting Membership to your existing volunteer account.',
                field: 'email'
              }));
            }
          }
        }

        if (profile) {
          // Link Supporting Membership to existing free volunteer account without creating a duplicate; ignore protected client overrides
          profile.full_name = fullName;
          profile.phone = phoneNorm.e164;
          profile.phone_country_code = phoneNorm.country_code;
          profile.phone_national = phoneNorm.national_number;
          profile.participation_type = 'membership';
          if (td.dedication) profile.tree_dedication = td.dedication;
          profile.district_id = districtId;
          profile.district_name = districtObj.name;
          profile.pincode = pincode;
          if (!profile.membership_paid && profile.payment_status !== 'paid') {
            profile.payment_status = 'pending_verification';
          }
          profile.updated_at = new Date().toISOString();
          if (zone) { profile.zone = zone; profile.ward = ward; }
        } else {
          if (typeof body.password !== 'string' || body.password.length < 6) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Password must be at least 6 characters.', field: 'password' }));
          }
          if (body.confirm_password !== undefined && body.password !== body.confirm_password) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Passwords do not match.', field: 'confirm_password' }));
          }

          const username = await generateUsername(email);
          const userId = 'usr_' + crypto.randomUUID().slice(0, 8);
          profile = {
            id: userId,
            username,
            password: body.password,
            full_name: fullName,
            email,
            phone: phoneNorm.e164,
            phone_country_code: phoneNorm.country_code,
            phone_national: phoneNorm.national_number,
            residency,
            country,
            state,
            home_district: homeDistrict || null,
            district_id: districtId,
            district_name: districtObj.name,
            volunteering_district: districtObj.name,
            zone,
            zone_name: zoneName,
            ward,
            assembly_constituency: inTN ? sanitizeGlobalSingleLine(body.assembly_constituency || '') : null,
            panchayat: inTN ? (cleanSmPanchayat || null) : null,
            pincode,
            participation_type: 'membership',
            tree_dedication: td.dedication,
            consent_accepted_at: new Date().toISOString(),
            status: 'pending',
            verification_status: 'unverified',
            role: null,
            membership_paid: false,
            payment_status: 'pending_verification',
            membership_tier: 'volunteer_free',
            registered_at: new Date().toISOString(),
            sla_due_at: new Date(Date.now() + FREE_VERIFICATION_SLA_HOURS * 3600_000).toISOString(),
            version: 1,
            updated_at: new Date().toISOString(),
            receipt_no: null,
            tnv_id: null,
            created_at: new Date().toISOString()
          };
          inMemoryProfiles.push(profile);
          sessionToken = 'tnv_jwt_' + crypto.randomBytes(16).toString('hex');
          inMemorySessions[sessionToken] = userId;
        }

        // Amount & currency are strictly derived server-side; client values are ignored
        const order = {
          id: 'ord_' + crypto.randomUUID().slice(0, 10),
          idempotency_key: idemKey || null,
          profile_id: profile.id,
          plan_id: SUPPORTING_MEMBERSHIP_PLAN.id,
          amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
          currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
          status: profile.membership_paid ? 'paid' : 'pending_verification',
          tree_dedication: td.dedication,
          created_at: new Date().toISOString()
        };
        inMemorySupportingOrders.unshift(order);

        const { aadhaar_enc: _, password: __, ...publicProfile } = profile;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ok: true,
          order_id: order.id,
          amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
          currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
          plan: SUPPORTING_MEMBERSHIP_PLAN,
          linked_existing: !sessionToken,
          profile: publicProfile,
          ...(sessionToken ? { session: { access_token: sessionToken, token_type: 'bearer', expires_in: 3600 } } : {})
        }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Invalid supporting member request: ' + err.message }));
      }
    });
    return;
  }

  // --- POST /api/payments/webhook (Server-Side Gateway Signature Verification) ---
  // Verifies HMAC-SHA256 signature BEFORE marking paid, issuing Member ID/certificate, or queuing tree plantation.
  if (req.method === 'POST' && pathname === '/api/payments/webhook') {
    let bodyStr = '';
    req.on('data', chunk => { bodyStr += chunk; });
    req.on('end', async () => {
      try {
        const sigHeader = String(req.headers['x-tnv-signature'] || req.headers['x-webhook-signature'] || '').trim();
        const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || (!supabaseBridge.isConfigured() && SECRET_KEY);
        if (!webhookSecret) return sendJson(res, 503, { error: 'Gateway payment notifications are not configured.' });
        const expectedSig = crypto.createHmac('sha256', webhookSecret).update(bodyStr).digest('hex');
        const sigBuf = Buffer.from(sigHeader, 'utf8');
        const expBuf = Buffer.from(expectedSig, 'utf8');
        if (!sigHeader || sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Invalid payment webhook signature.' }));
        }

        const payload = bodyStr ? JSON.parse(bodyStr) : {};
        const amountInr = Number(payload.amount_inr);
        const currency = String(payload.currency || 'INR').toUpperCase();
        if (amountInr !== SUPPORTING_MEMBERSHIP_PLAN.amount_inr || currency !== SUPPORTING_MEMBERSHIP_PLAN.currency) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Payment amount or currency does not match ₹365 INR plan.' }));
        }

        const gatewayRef = String(payload.gateway_ref || payload.payment_id || '').trim();
        if (!gatewayRef) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Gateway payment reference is required.' }));
        }
        const outcome = payload.status || ({ 'payment.captured': 'paid', 'payment.failed': 'failed', 'payment.refunded': 'refunded' })[payload.event];
        if (!['paid', 'failed', 'refunded'].includes(outcome)) return sendJson(res, 400, { error: 'Unsupported payment event.' });
        if (supabaseBridge.isConfigured()) {
          const saved = await supabaseBridge.recordSupportingGatewayPayment(payload.profile_id, gatewayRef, outcome);
          if (saved.error) return sendJson(res, saved.status, { error: saved.error });
          if (saved.status !== 'paid') return sendJson(res, 200, saved);
          if (!saved.idempotent) {
            const member = await supabaseBridge.getProfileById(payload.profile_id);
            if (member) await notify({
              to: member.email, toName: member.full_name,
              ...mailTemplates.paymentVerified({ full_name: member.full_name, receipt_no: saved.receipt_no,
                amount: MEMBERSHIP_FEE_INR, tree_dedication: member.tree_dedication }),
              kind: 'payment', meta: { profile_id: member.id, receipt_no: saved.receipt_no }
            });
          }
          return sendJson(res, 200, { ...saved, amount_inr: MEMBERSHIP_FEE_INR, currency,
            signed_url: `/api/receipts/${saved.receipt_no}.pdf` });
        }
        const profile = inMemoryProfiles.find(p => p.id === payload.profile_id);
        if (!profile) return sendJson(res, 404, { error: 'Member profile not found.' });

        if (outcome === 'failed') {
          profile.payment_status = 'failed';
          profile.updated_at = new Date().toISOString();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: true, status: 'failed' }));
        }
        if (outcome === 'refunded') {
          const refunded = inMemoryPayments.find(p => p.profile_id === profile.id && p.gateway_ref === gatewayRef);
          if (refunded) refunded.status = 'failed';
          profile.payment_status = 'refunded';
          profile.membership_paid = false;
          profile.updated_at = new Date().toISOString();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: true, status: 'refunded' }));
        }

        // Idempotent replay handling
        const existingPaid = inMemoryPayments.find(p => p.gateway_ref === gatewayRef && p.status === 'paid');
        if (existingPaid) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            ok: true,
            idempotent: true,
            status: 'paid',
            receipt_no: existingPaid.receipt_no,
            tnv_id: profile.tnv_id,
            certificate_id: profile.membership_certificate_id || null
          }));
        }

        const paidAt = new Date().toISOString();
        const receiptNo = generateReceiptNo();
        if (!profile.tnv_id) {
          profile.tnv_id = generateTnvId(profile.district_name || 'Tamil Nadu');
        }
        profile.membership_paid = true;
        profile.payment_status = 'paid';
        profile.receipt_no = receiptNo;
        profile.membership_paid_at = paidAt;
        profile.gateway_ref = gatewayRef;
        profile.membership_certificate_id = profile.membership_certificate_id || `TNV-MEM-${new Date(paidAt).getFullYear()}-${String(profile.tnv_id).split('-').pop()}`;

        const pending = inMemoryPayments.find(p => p.profile_id === profile.id && p.gateway_ref === gatewayRef && p.status === 'pending_verification');
        const webhookPayment = {
          details: pending?.details,
          id: 'pay_' + Date.now(),
          profile_id: profile.id,
          amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
          currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
          status: 'paid',
          gateway_ref: gatewayRef,
          receipt_no: receiptNo,
          paid_at: paidAt
        };
        if (pending) Object.assign(pending, webhookPayment);
        else inMemoryPayments.push(webhookPayment);
        markPaidConfirmedOnProfile(profile, paidAt, webhookPayment);

        const year = new Date(paidAt).getFullYear();
        let treeRecord = inMemoryTreePlantations.find(t => t.profile_id === profile.id && t.year === year);
        if (!treeRecord && profile.tree_dedication) {
          const td = profile.tree_dedication || {
            dedicate_for: 'self',
            honoree_name: profile.full_name,
            occasion: '',
            custom_occasion: '',
            note: ''
          };
          treeRecord = {
            id: `tree_${crypto.randomUUID().slice(0, 10)}`,
            profile_id: profile.id,
            tnv_id: profile.tnv_id,
            member_name: profile.full_name,
            receipt_no: receiptNo,
            year,
            status: 'queued',
            ...td,
            honoree_name: td.dedicate_for === 'other' ? td.honoree_name : profile.full_name,
            created_at: paidAt
          };
          inMemoryTreePlantations.unshift(treeRecord);
        }

        await notify({
          to: profile.email,
          toName: profile.full_name,
          ...mailTemplates.paymentVerified({
            full_name: profile.full_name,
            receipt_no: receiptNo,
            amount: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
            tree_dedication: profile.tree_dedication || null
          }),
          kind: 'payment',
          meta: { profile_id: profile.id, receipt_no: receiptNo }
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ok: true,
          status: 'paid',
          amount_inr: SUPPORTING_MEMBERSHIP_PLAN.amount_inr,
          currency: SUPPORTING_MEMBERSHIP_PLAN.currency,
          receipt_no: receiptNo,
          tnv_id: profile.tnv_id,
          certificate_id: profile.membership_certificate_id,
          tree_plantation: treeRecord,
          signed_url: `/api/receipts/${receiptNo}.pdf`
        }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Webhook processing failed: ' + err.message }));
      }
    });
    return;
  }

  // --- GET /api/tree-plantations (Admin) & GET /api/my-tree-dedication (Member) ---
  if (req.method === 'GET' && pathname === '/api/tree-plantations') {
    const adminUser = await getAuthUser(req);
    if (!adminUser || !['admin', 'master_admin', 'dept_admin'].includes(adminUser.role)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Admin sign-in required.' }));
    }
    const plantations = supabaseBridge.isConfigured() ? await supabaseBridge.getTreePlantations() : inMemoryTreePlantations;
    return sendJson(res, 200, { ok: true, plantations });
  }

  if (req.method === 'GET' && pathname === '/api/my-tree-dedication') {
    const user = await getAuthUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Sign in required.' }));
    }
    const hostedProfile = supabaseBridge.isConfigured() ? await supabaseBridge.getProfileById(user.id) : null;
    const mine = hostedProfile ? await supabaseBridge.getTreePlantations(user.id)
      : inMemoryTreePlantations.filter(t => t.profile_id === user.id);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, dedication: hostedProfile?.tree_dedication || user.tree_dedication || null, plantations: mine }));
  }

  // --- Production Client Static Files & SPA Fallback ---
  const clientDistDir = path.join(__dirname, '..', 'client', 'dist');
  let filePath;
  try {
    filePath = path.join(clientDistDir, pathname === '/' ? 'index.html' : decodeURIComponent(pathname));
  } catch {
    return sendJson(res, 400, { error: 'Invalid file path' });
  }
  if (path.relative(clientDistDir, filePath).startsWith('..')) return sendJson(res, 404, { error: 'File not found' });

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    const contentTypeMap = {
      '.html': 'text/html',
      '.css': 'text/css',
      '.js': 'text/javascript',
      '.json': 'application/json',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml'
    };
    const contentType = contentTypeMap[ext] || 'application/octet-stream';
    const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cache });
    return fs.createReadStream(filePath).pipe(res);
  }

  if (pathname.startsWith('/assets/')) return sendJson(res, 404, { error: 'Asset not found' });

  // SPA fallback for non-API routes when client build exists
  const spaIndex = path.join(clientDistDir, 'index.html');
  if (!pathname.startsWith('/api') && fs.existsSync(spaIndex)) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return fs.createReadStream(spaIndex).pipe(res);
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Endpoint or resource not found', path: pathname }));
}

const server = http.createServer(handleRequest);

server.on('clientError', (err, socket) => {
  if (err.code === 'ECONNRESET' || !socket.writable) return;
  socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

let currentPort = Number(PORT);

function startServer(port) {
  const onError = (err) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`Port ${port} is currently in use by another application.`);
      const nextPort = port + 1;
      console.log(`Attempting to start on port ${nextPort}...`);
      startServer(nextPort);
    } else {
      console.error('Server error:', err);
    }
  };

  server.once('error', onError);

  server.listen(port, async () => {
    server.removeListener('error', onError);
    server.on('error', (err) => console.error('[HTTP SERVER ERROR]', err));
    currentPort = port;
    await ensureAdminOnce();
    console.log(`TNV Phase 1 Test Server running at http://localhost:${port}`);
  });
}

// `node server.js` starts the local server; when required (Vercel Function), only
// the handler is exported
if (require.main === module) {
  startServer(currentPort);
}

handleRequest.generateIdCardPdfBinary = generateIdCardPdfBinary;
handleRequest.generateAppointmentPdfBinary = generateAppointmentPdfBinary;
module.exports = handleRequest;

const { normalizeIndianMobile } = require('./eventValidation');

function isMasterRole(role) {
  return /^master[\s_-]*admin(?:istrator)?$/i.test(String(role || '').trim());
}

function isEventOrganiser(user, event) {
  if (!user || !event) return false;
  if (isMasterRole(user.role) || user.role === 'admin') return true;
  const id = String(user.id || '').trim();
  if (id && String(event.created_by_user_id) === id) return true;
  const email = String(user.email || '').trim().toLowerCase();
  const phone = normalizeIndianMobile(user.phone).normalized;
  return (event.organisers || []).some(org => org && (
    (id && String(org.user_id || org.profile_id || org.userId || '').trim() === id) ||
    (email && String(org.email || '').trim().toLowerCase() === email) ||
    (phone && normalizeIndianMobile(org.phone).normalized === phone)
  ));
}

function listed(event) {
  return event.isPublished !== false && ['Published', 'Upcoming', 'Ongoing', 'Completed', 'Concluded'].includes(event.status);
}

function plainText(value) {
  return String(value || '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|>|[-+*]|\d+\.)\s+/gm, '')
    .replace(/[*_\x60~#]/g, '').replace(/\s+/g, ' ').trim();
}

function eventSummary(event, includeTitle) {
  const lead = event.organisers?.[0];
  const date = String(event.start_date || '').split('-').reverse().join('/');
  const facts = [includeTitle && plainText(event.title), date,
    [event.start_time, event.end_time].filter(Boolean).join(' - '),
    [event.venue, event.district].filter(Boolean).join(', ').slice(0, 60),
    [lead?.name || event.organizer_name, lead?.phone || event.organizer_contact].filter(Boolean).join(' '),
    plainText(event.description)
  ];
  return facts.filter(Boolean).join(' · ').slice(0, 220);
}

// Read only the uploaded header, never fetch an organiser-supplied URL.
function posterInfo(raw) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,/i.exec(raw);
  if (!match) return {};
  const type = match[1].toLowerCase();
  const b = Buffer.from(raw.slice(match[0].length, match[0].length + 65536), 'base64');
  if (type === 'image/png' && b.length >= 24 && b.toString('ascii', 1, 4) === 'PNG') {
    return { type, width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (type === 'image/jpeg') {
    for (let i = 2; i + 9 <= b.length && b[i] === 255;) {
      if ([192, 193, 194, 195].includes(b[i + 1])) {
        return { type, height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  if (type === 'image/webp' && b.length >= 30) {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { type, width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    if (kind === 'VP8 ') return { type, width: b.readUInt16LE(26) & 16383, height: b.readUInt16LE(28) & 16383 };
    if (kind === 'VP8L') return { type, width: (b.readUInt16LE(21) & 16383) + 1, height: (b.readUIntLE(22, 3) >> 6 & 16383) + 1 };
  }
  return { type };
}

module.exports = { isMasterRole, isEventOrganiser, listed, plainText, eventSummary, posterInfo };

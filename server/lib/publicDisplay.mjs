// Public output must be stable across preview deployments and forwarded hosts.
export const SITE_URL = 'https://volunteer.tamilnaduvolunteers.org';
export const siteUrl = (path = '') => SITE_URL + (path ? '/' + path.replace(/^\/+/, '') : '');
export const eventUrl = id => siteUrl('/events/' + encodeURIComponent(id));

export function formatTime(value) {
  const text = String(value || '').trim();
  const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(text);
  if (!match) return text;
  const hour = Number(match[1]);
  return (hour % 12 || 12) + ':' + match[2] + (hour < 12 ? ' AM' : ' PM');
}

export function formatEventTimeRange(event, separator = ' - ') {
  return [event?.start_time, event?.end_time].map(formatTime).filter(Boolean).join(separator);
}

export function formatVenue(event) {
  const parts = [];
  for (const raw of [event.venue || event.location, event.district]) {
    for (const segment of String(raw || '').split(/[,;\n]+/)) {
      const part = segment.replace(/^[\s.·|–-]+|[\s.·|–-]+$/g, '').replace(/\s+/g, ' ');
      if (!part || parts.some(p => p.toLowerCase() === part.toLowerCase())) continue;
      if (raw === event.district && parts.some(p => p.toLowerCase().endsWith(' ' + part.toLowerCase()))) continue;
      parts.push(part);
    }
  }
  return parts.join(', ');
}

export function preview(value, limit = 180) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  const cut = text.lastIndexOf(' ', limit - 3);
  return (cut > 0 ? text.slice(0, cut).replace(/[.,;:]+$/, '') : '') + '...';
}

export function coordinators(event) {
  const people = event.organisers?.length ? event.organisers : [{}];
  return people.map((person, index) => {
    const name = person?.name || (!index && event.organizer_name);
    const phone = person?.phone || (!index && event.organizer_contact);
    return [name, phone && '(' + phone + ')'].filter(Boolean).join(' ');
  }).filter(Boolean);
}

export function eventInvite(event) {
  const date = event.start_date?.split('-').reverse().join('/');
  const time = formatEventTimeRange(event);
  const venue = formatVenue(event);
  return [
    event.district && '*' + event.district.trim() + '*',
    '*' + event.title + '*',
    'Tamil Nadu Volunteers (TNV)',
    preview(event.excerpt || event.description),
    date && '*Date:* ' + date,
    time && '*Time:* ' + time,
    venue && '*Venue:* ' + venue,
    ...coordinators(event).map(contact => '*Coordinator:* ' + contact),
    'Register & View Details:'
  ].filter(Boolean).join('\n');
}

const assert = require('node:assert/strict');
const { eventInvite, eventUrl, formatTime, formatEventTimeRange, preview, formatVenue } = require('../lib/publicDisplay.mjs');
const { buildEventOgMeta } = require('../lib/eventOg');
const event = {
  id: 'evt-1798262880981-615', district: 'Chennai', title: 'Drive', status: 'Published',
  venue: 'Beach, Chennai, chennai., ', start_date: '2026-12-31', end_date: '2027-01-01',
  start_time: '20:40', end_time: '01:20',
  organisers: [{ name: 'A', phone: '123' }, { name: 'B', phone: '456' }]
};
assert.equal(formatTime('00:00'), '12:00 AM');
assert.equal(formatTime('12:05:00'), '12:05 PM');
assert.equal(formatTime(''), '');
assert.equal(formatEventTimeRange(event), '8:40 PM - 1:20 AM');
assert.equal(formatEventTimeRange({ start_time: '08:40', end_time: '13:20' }), '8:40 AM - 1:20 PM');
assert.equal(formatVenue(event), 'Beach, Chennai');
assert.equal(preview('word followed by a very long word', 13), 'word...');
assert.match(eventInvite(event), /^\*Chennai\*\n\*Drive\*.*A \(123\).*B \(456\)/s);
assert.ok(eventInvite(event).includes('*Date:* 31/12/2026\n*Time:* 8:40 PM - 1:20 AM'));
const meta = buildEventOgMeta(event, { baseUrl: 'https://preview.invalid', preferQueryUrl: true });
assert.ok(meta.ogDescription.includes('8:40 PM – 1:20 AM'));
assert.equal(meta.url, eventUrl(event.id));
assert.equal(meta.url, 'https://volunteer.tamilnaduvolunteers.org/events/evt-1798262880981-615');
assert.equal(new URL(meta.imageUrl).origin, 'https://volunteer.tamilnaduvolunteers.org');

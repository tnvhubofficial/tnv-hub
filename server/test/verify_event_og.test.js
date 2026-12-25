'use strict';

// Verification test suite for Dynamic Event Card OG Meta & 1200x630 JPEG Renderer
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const serverApp = require('../server.js');
const {
  MAX_OG_BYTES,
  stripMarkdownToPlainText,
  formatEventDateDMY,
  formatEventTimeRange,
  isCrawlerUserAgent,
  buildEventOgMeta
} = require('../lib/eventOg');

const OUT_DIR = path.join(__dirname, '..', '..', '.og-test-out');

function mockRequest(method, urlPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = urlPath;
    req.headers = {
      host: 'volunteer.tamilnaduvolunteers.org',
      'x-forwarded-proto': 'https',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers
    };

    let statusCode = 200;
    const resHeaders = {};
    const chunks = [];

    const res = {
      writeHead(code, h) {
        statusCode = code;
        if (h) {
          Object.entries(h).forEach(([k, v]) => {
            resHeaders[String(k).toLowerCase()] = v;
          });
        }
      },
      setHeader(name, val) {
        resHeaders[String(name).toLowerCase()] = val;
      },
      end(chunk) {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        const raw = Buffer.concat(chunks);
        const text = raw.toString('utf8');
        let data = text;
        try {
          if ((resHeaders['content-type'] || '').includes('application/json')) {
            data = JSON.parse(text);
          }
        } catch (_e) {}
        resolve({ status: statusCode, headers: resHeaders, raw, text, data });
      }
    };

    try {
      serverApp(req, res);
      setImmediate(() => {
        if (body !== null) req.emit('data', Buffer.from(JSON.stringify(body)));
        req.emit('end');
      });
    } catch (err) {
      reject(err);
    }
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function isJpeg(buf) {
  return buf && buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

async function runTests() {
  console.log('=== TNV Event OG Preview & Dynamic Image Verification ===');

  // 1. Unit checks: markdown stripping, formatting, crawler UA detection
  const mdInput = '## Bedsheet Drive\n**Join us** for *warm* blankets & [register now](https://tnv.org) — `free` entry!\n- Carry ID\n> Everyone welcome';
  const stripped = stripMarkdownToPlainText(mdInput);
  assert(!stripped.includes('##') && !stripped.includes('**') && !stripped.includes('`') && !stripped.includes(']('), `Markdown tokens leaked: ${stripped}`);
  assert(stripped.includes('Bedsheet Drive') && stripped.includes('Join us') && stripped.includes('register now'), `Expected plain text content preserved: ${stripped}`);
  assert(formatEventDateDMY('2026-12-28') === '28/12/2026', 'Date formatting failed');
  assert(formatEventTimeRange({ start_time: '09:00', end_time: '13:30' }) === '9:00 AM – 1:30 PM', 'Time formatting failed');
  for (const ua of ['WhatsApp/2.23.20.0', 'facebookexternalhit/1.1', 'Twitterbot/1.0', 'TelegramBot', 'LinkedInBot/1.0', 'Slackbot-LinkExpanding', 'Discordbot/2.0']) {
    assert(isCrawlerUserAgent(ua), `Expected crawler UA detected: ${ua}`);
  }
  assert(!isCrawlerUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0'), 'Browser UA falsely flagged as crawler');
  console.log('✓ Markdown stripping, date/time formatting, and crawler UA detection verified.');

  // 2. Log in as masteradmin to seed events
  const os = require('os');
  const tmpEventsFile = path.join(os.tmpdir(), 'tnv_sync_events.json');
  if (fs.existsSync(tmpEventsFile)) {
    try { fs.unlinkSync(tmpEventsFile); } catch (_e) {}
  }

  const loginRes = await mockRequest('POST', '/api/login', {
    username: 'masteradmin',
    password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
  });
  const adminToken = loginRes.data.session?.access_token || loginRes.data.token;
  assert(loginRes.status === 200 && adminToken, `Admin login failed: ${JSON.stringify(loginRes.data)}`);
  const adminHeaders = { authorization: `Bearer ${adminToken}` };

  // Create a crisp synthetic JPEG/PNG poster (vertical 600x800 gradient-like SVG -> PNG via sharp)
  const sharp = require('sharp');
  const posterSvg = `<svg width="600" height="800" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#134e2a"/><stop offset="100%" stop-color="#e8b931"/></linearGradient></defs>
    <rect width="600" height="800" fill="url(#g)"/>
    <circle cx="300" cy="340" r="140" fill="rgba(255,255,255,0.22)"/>
    <text x="300" y="540" font-family="Arial" font-size="44" font-weight="bold" fill="#fff" text-anchor="middle">TNV DRIVE</text>
    <text x="300" y="600" font-family="Arial" font-size="28" fill="#fef3c7" text-anchor="middle">CHENNAI 2026</text>
  </svg>`;
  const posterPng = await sharp(Buffer.from(posterSvg)).png().toBuffer();
  const posterDataUrl = `data:image/png;base64,${posterPng.toString('base64')}`;

  // Create published upcoming event WITH poster & markdown description
  const upcomingRes = await mockRequest('POST', '/api/events', {
    title: 'Bedsheet Donation Drive 2026 – Chennai',
    category: 'Social responsibility',
    department: 'Welfare Wing',
    description: '## Winter Warmth Initiative\nJoin **Tamil Nadu Volunteers** to distribute *warm bedsheets* and essentials across Central Chennai. [More info](https://example.org).',
    district: 'Chennai',
    venue: 'Ripon Building Grounds, Park Town',
    image_url: posterDataUrl,
    start_date: '2026-12-30',
    end_date: '2026-12-30',
    start_time: '09:00',
    end_time: '13:00',
    capacity: 150,
    status: 'Published',
    organisers: [
      { name: 'Balaji Sundar', phone: '9840123456', email: 'balaji@tnv.org', designation: 'District Lead' },
      { name: 'Priya N', phone: '9840111222', email: 'priya@tnv.org', designation: 'Coordinator' }
    ]
  }, adminHeaders);
  assert(upcomingRes.status === 201 && upcomingRes.data.event?.id, `Create upcoming event failed: ${JSON.stringify(upcomingRes.data)}`);
  const upcomingId = upcomingRes.data.event.id;

  // Create published event WITHOUT poster (tests fallback branded panel)
  const noPosterRes = await mockRequest('POST', '/api/events', {
    title: 'Coastal Palm Seed Plantation Drive',
    category: 'Palm seed plantation',
    department: 'Green Wing',
    description: 'Community plantation along the Marina coastline.',
    district: 'Chengalpattu',
    venue: 'Kovalam Beachfront',
    start_date: '2026-12-31',
    end_date: '2026-12-31',
    start_time: '06:30',
    end_time: '10:30',
    capacity: 0,
    status: 'Published',
    organisers: [
      { name: 'Kavitha R', phone: '9840654321', email: 'kavitha@tnv.org', designation: 'Lead Coordinator' },
      { name: 'Suresh K', phone: '9840333444', email: 'suresh@tnv.org', designation: 'Co-Coordinator' }
    ]
  }, adminHeaders);
  assert(noPosterRes.status === 201 && noPosterRes.data.event?.id, 'Create no-poster event failed');
  const noPosterId = noPosterRes.data.event.id;

  // Create DRAFT (unpublished) event — must NEVER leak details in OG HTML or image
  const draftRes = await mockRequest('POST', '/api/events', {
    title: 'SECRET INTERNAL DRAFT EVENT 999',
    category: 'General',
    department: 'Core Ops',
    description: 'Confidential draft notes do not expose.',
    district: 'Madurai',
    venue: 'Private Hall',
    start_date: '2027-01-15',
    end_date: '2027-01-15',
    start_time: '10:00',
    end_time: '12:00',
    status: 'Draft',
    organisers: [
      { name: 'Hidden Lead', phone: '9999988888', email: 'hidden@tnv.org', designation: 'Lead' },
      { name: 'Hidden Co', phone: '9999977777', email: 'hidden2@tnv.org', designation: 'Co-Lead' }
    ]
  }, adminHeaders);
  assert(draftRes.status === 201 && draftRes.data.event?.id, 'Create draft event failed');
  const draftId = draftRes.data.event.id;

  // 3. Verify crawler HTML for /events/:id
  const evtHtmlRes = await mockRequest('GET', `/events/${encodeURIComponent(upcomingId)}`, null, { 'user-agent': 'WhatsApp/2.23.20.0' });
  assert(evtHtmlRes.status === 200, `Expected 200 for /events/:id, got ${evtHtmlRes.status}`);
  assert((evtHtmlRes.headers['content-type'] || '').includes('text/html'), 'Expected text/html');
  assert(evtHtmlRes.text.includes('Bedsheet Donation Drive 2026 – Chennai | Tamil Nadu Volunteers'), 'Missing title');
  assert(evtHtmlRes.text.includes(`/api/og/event/${encodeURIComponent(upcomingId)}.jpg?v=`), 'Missing versioned og:image URL');
  assert(evtHtmlRes.text.includes('property="og:image:secure_url"'), 'Missing og:image:secure_url');
  assert(evtHtmlRes.text.includes('property="og:image:type" content="image/jpeg"'), 'Missing og:image:type');
  assert(evtHtmlRes.text.includes('property="og:image:width" content="1200"'), 'Missing og:image:width');
  assert(evtHtmlRes.text.includes('property="og:image:height" content="630"'), 'Missing og:image:height');
  assert(evtHtmlRes.text.includes('name="twitter:card" content="summary_large_image"'), 'Missing twitter:card');
  assert(!evtHtmlRes.text.includes('## Winter Warmth') && !evtHtmlRes.text.includes('**Tamil Nadu'), 'Markdown leaked in OG description');
  console.log('✓ /events/:id crawler HTML verified (no Markdown, all OG/Twitter tags present).');

  // 4. Verify unpublished & missing event guard on HTML
  const draftHtmlRes = await mockRequest('GET', `/events/${encodeURIComponent(draftId)}`, null, { 'user-agent': 'WhatsApp/2.23.20.0' });
  assert(draftHtmlRes.status === 200, 'Expected 200 fallback HTML for draft event');
  assert(!draftHtmlRes.text.includes('SECRET INTERNAL DRAFT EVENT 999'), 'Draft event title leaked!');
  assert(!draftHtmlRes.text.includes('Hidden Lead'), 'Draft coordinator leaked!');
  assert(draftHtmlRes.text.includes('/api/og/events-overview'), 'Draft fallback should point to events-overview');

  const missingHtmlRes = await mockRequest('GET', '/events/nonexistent-evt-id', null, { 'user-agent': 'WhatsApp/2.23.20.0' });
  assert(missingHtmlRes.status === 200 && missingHtmlRes.text.includes('/api/og/events-overview'), 'Missing event fallback failed');
  console.log('✓ Unpublished & missing event guards verified (zero data leaked).');

  // 5. Verify /events directory crawler HTML (highlights next upcoming event)
  const dirHtmlRes = await mockRequest('GET', '/events', null, { 'user-agent': 'WhatsApp/2.23.20.0' });
  assert(dirHtmlRes.status === 200, 'Expected 200 for /events crawler');
  assert(dirHtmlRes.text.includes('Upcoming Volunteer Drives &amp; Events | Tamil Nadu Volunteers'), 'Missing directory title');
  assert(dirHtmlRes.text.includes(`/api/og/event/${encodeURIComponent(upcomingId)}.jpg?v=`), `Expected /events to highlight upcoming drive ${upcomingId}`);
  console.log('✓ /events directory crawler HTML verified.');

  // 6. Verify rendered 1200x630 JPEG images & < 300 KB size limit
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const checks = [
    { name: 'with-poster', path: `/api/og/event/${encodeURIComponent(upcomingId)}` },
    { name: 'no-poster-fallback', path: `/api/og/event/${encodeURIComponent(noPosterId)}` },
    { name: 'draft-guard', path: `/api/og/event/${encodeURIComponent(draftId)}` },
    { name: 'events-overview', path: '/api/og/events-overview' }
  ];

  for (const c of checks) {
    const t0 = Date.now();
    const imgRes = await mockRequest('GET', c.path);
    const ms = Date.now() - t0;
    assert(imgRes.status === 200, `${c.name}: expected 200, got ${imgRes.status} (${imgRes.text})`);
    assert(imgRes.headers['content-type'] === 'image/jpeg', `${c.name}: expected image/jpeg, got ${imgRes.headers['content-type']}`);
    assert(isJpeg(imgRes.raw), `${c.name}: invalid JPEG signature`);
    assert(imgRes.raw.length > 10000 && imgRes.raw.length <= MAX_OG_BYTES, `${c.name}: size ${imgRes.raw.length} out of range (10KB..${MAX_OG_BYTES})`);
    const imgMeta = await sharp(imgRes.raw).metadata();
    assert(imgMeta.width === 1200 && imgMeta.height === 630, `${c.name}: expected 1200x630, got ${imgMeta.width}x${imgMeta.height}`);
    fs.writeFileSync(path.join(OUT_DIR, `${c.name}.jpg`), imgRes.raw);
    console.log(`✓ ${c.name}: ${(imgRes.raw.length / 1024).toFixed(1)} KB, ${imgMeta.width}x${imgMeta.height} JPEG (${ms} ms)`);
  }

  // 7. Verify cache-buster changes when event is edited
  const metaBefore = buildEventOgMeta(upcomingRes.data.event, { baseUrl: 'https://volunteer.tamilnaduvolunteers.org' });
  const editRes = await mockRequest('PUT', `/api/events/${encodeURIComponent(upcomingId)}`, {
    title: 'Bedsheet Donation Drive 2026 – Central Chennai'
  }, adminHeaders);
  assert(editRes.status === 200, 'Edit event failed');
  const metaAfter = buildEventOgMeta(editRes.data.event, { baseUrl: 'https://volunteer.tamilnaduvolunteers.org' });
  assert(metaBefore.imageUrl !== metaAfter.imageUrl, `Expected ?v= cache buster to change after edit: ${metaBefore.imageUrl}`);
  console.log('✓ Cache-busting ?v= version updates on event edit.');

  console.log('\nALL OG VERIFICATION CHECKS PASSED!');
}

runTests().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

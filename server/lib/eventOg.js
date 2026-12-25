'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const MAX_OG_BYTES = 100 * 1024; // Target <= 100 KB for instant WhatsApp large-card loading (well under 300 KB limit)
const POSTER_TIMEOUT_MS = 3000;
const MAX_POSTER_FETCH_BYTES = 8 * 1024 * 1024;
const RENDER_CACHE_MAX = 20;
const RENDER_CACHE_TTL_MS = 10 * 60 * 1000;

const CRAWLER_UA_RE = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|LinkedInBot|Slackbot|Discordbot|Pinterest|Embedly|Googlebot|bingbot|Applebot|SkypeUriPreview|redditbot|vkShare|W3C_Validator|\bcurl\b|\bwget\b|bot|crawl|spider|preview/i;

const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const FONTS_DIR = path.join(ASSETS_DIR, 'og-fonts');
const LOGO_PATH = path.join(ASSETS_DIR, 'tnv-logo.png');

let _satoriFn = null;
let _ResvgCtor = null;
let _sharpFn = null;
let _fontsPromise = null;
let _logoDataUrlPromise = null;
let _logoLargeDataUrlPromise = null;
const _renderCache = new Map();

function isCrawlerUserAgent(ua) {
  return CRAWLER_UA_RE.test(String(ua || ''));
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function decodeBasicEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/**
 * Strips Markdown syntax, HTML tags, and excessive whitespace so OG descriptions
 * and rendered OG cards always display clean plain text.
 */
function stripMarkdownToPlainText(raw) {
  if (!raw) return '';
  let text = String(raw);
  // Remove fenced code blocks
  text = text.replace(/```[\s\S]*?```/g, ' ');
  // Images ![alt](url) -> alt
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Strip raw HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  // Horizontal rules
  text = text.replace(/^[ \t]*([-*_]){3,}[ \t]*$/gm, ' ');
  // Headings, blockquotes, list markers
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  text = text.replace(/^[ \t]*>[ \t]?/gm, '');
  text = text.replace(/^[ \t]*[-*+][ \t]+/gm, '');
  text = text.replace(/^[ \t]*\d+\.[ \t]+/gm, '');
  // Inline formatting tokens
  text = text.replace(/(\*\*\*|___)(.*?)\1/g, '$2');
  text = text.replace(/(\*\*|__)(.*?)\1/g, '$2');
  text = text.replace(/~~(.*?)~~/g, '$1');
  text = text.replace(/`([^`]*)`/g, '$1');
  // Remaining single * or _ emphasis (avoid stripping underscores inside words/URLs)
  text = text.replace(/(^|[\s([{"'])\*([^*\n]+?)\*(?=[\s)\]}.,!?;:"']|$)/g, '$1$2');
  text = text.replace(/(^|[\s([{"'])_([^_\n]+?)_(?=[\s)\]}.,!?;:"']|$)/g, '$1$2');
  // Stray repeated markdown chars
  text = text.replace(/[#*`~]{2,}/g, '');
  text = decodeBasicEntities(text);
  // Collapse whitespace
  text = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  return text;
}

function clampText(text, maxChars) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, Math.max(1, maxChars - 1));
  const lastSpace = sliced.lastIndexOf(' ');
  const out = lastSpace > maxChars * 0.55 ? sliced.slice(0, lastSpace) : sliced;
  return `${out.replace(/[,;:\-–—.]+$/, '').trim()}…`;
}

function formatEventDateDMY(value) {
  if (!value) return '';
  const str = String(value).trim();
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatTime12h(value) {
  if (!value) return '';
  const str = String(value).trim();
  const m = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return str;
  let hours = parseInt(m[1], 10);
  const mins = m[2];
  if (!Number.isFinite(hours) || hours < 0 || hours > 23) return str;
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${mins} ${ampm}`;
}

function formatEventTimeRange(evt) {
  const start = formatTime12h(evt && evt.start_time);
  const end = formatTime12h(evt && evt.end_time);
  if (start && end) return `${start} – ${end}`;
  return start || end || '';
}

function formatEventVenue(evt) {
  const venue = stripMarkdownToPlainText((evt && (evt.venue || evt.location)) || '');
  const district = stripMarkdownToPlainText((evt && evt.district) || '');
  if (venue && district) {
    if (venue.toLowerCase().includes(district.toLowerCase())) return venue;
    return `${venue}, ${district}`;
  }
  return venue || district || 'Tamil Nadu';
}

function getLeadOrganiser(evt) {
  const list = Array.isArray(evt && evt.organisers) ? evt.organisers : [];
  const primary = list.find(o => o && String(o.name || '').trim()) || null;
  const name = stripMarkdownToPlainText(
    (primary && primary.name) || (evt && evt.organizer_name) || 'TNV Event Team'
  );
  const phone = stripMarkdownToPlainText(
    (primary && primary.phone) || (evt && evt.organizer_contact) || ''
  );
  return { name: name || 'TNV Event Team', phone: phone === 'N/A' ? '' : phone };
}

function getEventCategoryLabel(evt) {
  const firstTag = Array.isArray(evt && evt.tags) ? evt.tags[0] : (evt && evt.tags);
  const cat = stripMarkdownToPlainText(
    (evt && (evt.category || evt.category_name)) || firstTag || 'Volunteer Drive'
  );
  return cat || 'Volunteer Drive';
}

function getEventStatus(evt, resolveStatus) {
  if (!evt) return 'Draft';
  if (typeof resolveStatus === 'function') return resolveStatus(evt);
  return evt.status || 'Draft';
}

function isEventPubliclyVisible(evt, resolveStatus) {
  if (!evt) return false;
  if (evt.isPublished === false || evt.is_published === false) return false;
  const st = getEventStatus(evt, resolveStatus);
  return st === 'Published' || st === 'Upcoming' || st === 'Ongoing' || st === 'Completed' || st === 'Concluded';
}

function eventVersionToken(evt, resolveStatus) {
  if (!evt) return '1';
  const rawUpdated = evt.updated_at || evt.updatedAt || evt.created_at || '';
  const ts = rawUpdated ? Date.parse(rawUpdated) : NaN;
  const rawBanner = String(evt.image_url || evt.banner_url || '');
  const hash = crypto
    .createHash('sha1')
    .update(String(evt.title || ''))
    .update('|')
    .update(String(evt.start_date || ''))
    .update('|')
    .update(String(evt.start_time || ''))
    .update('|')
    .update(String(evt.end_time || ''))
    .update('|')
    .update(String(evt.venue || ''))
    .update('|')
    .update(String(evt.district || ''))
    .update('|')
    .update(String(getEventStatus(evt, resolveStatus)))
    .update('|')
    .update(String(rawBanner.length))
    .update('|')
    .update(rawBanner.slice(-256))
    .digest('hex')
    .slice(0, 8);
  return Number.isFinite(ts) ? `${Math.floor(ts / 1000)}-${hash}` : hash;
}

function pickNextFeaturedEvent(events, resolveStatus) {
  const pub = (Array.isArray(events) ? events : []).filter(e => isEventPubliclyVisible(e, resolveStatus));
  const ongoing = pub
    .filter(e => getEventStatus(e, resolveStatus) === 'Ongoing')
    .sort((a, b) => String(a.start_date || '').localeCompare(String(b.start_date || '')));
  if (ongoing.length > 0) return ongoing[0];

  const upcoming = pub
    .filter(e => getEventStatus(e, resolveStatus) === 'Published')
    .sort((a, b) => String(a.start_date || '').localeCompare(String(b.start_date || '')));
  if (upcoming.length > 0) return upcoming[0];

  return null;
}

function normalizeBaseUrl(baseUrl) {
  const cleaned = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) return 'https://tnv-hub-official.vercel.app';
  return cleaned;
}

function displayHost(baseUrl) {
  try {
    return new URL(normalizeBaseUrl(baseUrl)).host;
  } catch (_e) {
    return 'tnv-hub-official.vercel.app';
  }
}

function buildGenericEventsMeta(baseUrl, featuredEvent, resolveStatus) {
  const origin = normalizeBaseUrl(baseUrl);
  const url = `${origin}/events`;
  const title = 'Upcoming Volunteer Drives & Events | Tamil Nadu Volunteers';

  if (featuredEvent && isEventPubliclyVisible(featuredEvent, resolveStatus)) {
    const ver = eventVersionToken(featuredEvent, resolveStatus);
    const dateDMY = formatEventDateDMY(featuredEvent.start_date);
    const district = stripMarkdownToPlainText(featuredEvent.district || 'Tamil Nadu');
    const featTitle = stripMarkdownToPlainText(featuredEvent.title || 'Volunteer Drive');
    const status = getEventStatus(featuredEvent, resolveStatus);
    const leadPhrase = status === 'Ongoing'
      ? `Live now: ${featTitle}`
      : `Next up: ${featTitle}`;
    const desc = clampText(
      `Join upcoming Tamil Nadu Volunteers drives — ${leadPhrase}${dateDMY ? ` on ${dateDMY}` : ''} in ${district}. View all drives & register.`,
      210
    );
    const imageUrl = `${origin}/api/og/event/${encodeURIComponent(featuredEvent.id)}.jpg?v=${encodeURIComponent(ver)}`;
    return {
      title,
      description: desc,
      ogTitle: title,
      ogDescription: desc,
      url,
      imageUrl,
      imageAlt: `${featTitle} — Tamil Nadu Volunteers`,
      imageType: 'image/jpeg',
      imageWidth: String(OG_WIDTH),
      imageHeight: String(OG_HEIGHT),
      siteName: 'Tamil Nadu Volunteers'
    };
  }

  const desc = 'Join civic initiatives, tree plantation drives, relief camps, and volunteer events across all 38 districts of Tamil Nadu. Explore drives & register.';
  const imageUrl = `${origin}/api/og/events-overview.jpg`;
  return {
    title,
    description: desc,
    ogTitle: title,
    ogDescription: desc,
    url,
    imageUrl,
    imageAlt: 'Tamil Nadu Volunteers — Volunteer Drives & Events',
    imageType: 'image/jpeg',
    imageWidth: String(OG_WIDTH),
    imageHeight: String(OG_HEIGHT),
    siteName: 'Tamil Nadu Volunteers'
  };
}

function buildEventOgMeta(evt, { baseUrl, resolveStatus, isDirectory = false, allEvents = [], preferQueryUrl = false } = {}) {
  const origin = normalizeBaseUrl(baseUrl);
  if (isDirectory) {
    const featured = pickNextFeaturedEvent(allEvents, resolveStatus);
    return buildGenericEventsMeta(origin, featured, resolveStatus);
  }

  // Guard: unpublished or missing event — never leak private details
  if (!evt || !isEventPubliclyVisible(evt, resolveStatus)) {
    const url = `${origin}/events`;
    const title = 'Tamil Nadu Volunteers — Volunteer Drives & Events';
    const desc = 'Explore published Tamil Nadu Volunteers civic drives, community welfare events, and volunteer registrations across Tamil Nadu.';
    return {
      title,
      description: desc,
      ogTitle: title,
      ogDescription: desc,
      url,
      imageUrl: `${origin}/api/og/events-overview.jpg`,
      imageAlt: 'Tamil Nadu Volunteers — Volunteer Drives',
      imageType: 'image/jpeg',
      imageWidth: String(OG_WIDTH),
      imageHeight: String(OG_HEIGHT),
      siteName: 'Tamil Nadu Volunteers'
    };
  }

  const cleanTitle = stripMarkdownToPlainText(evt.title || 'TNV Event');
  const fullTitle = `${cleanTitle} | Tamil Nadu Volunteers`;
  const dateDMY = formatEventDateDMY(evt.start_date);
  const timeRange = formatEventTimeRange(evt);
  const venue = formatEventVenue(evt);
  const org = getLeadOrganiser(evt);
  const plainSummary = stripMarkdownToPlainText(evt.description || '');
  const ver = eventVersionToken(evt, resolveStatus);

  const metaParts = [];
  if (dateDMY) metaParts.push(`📅 ${dateDMY}${timeRange ? ` (${timeRange})` : ''}`);
  if (venue) metaParts.push(`📍 ${venue}`);
  if (org.name) metaParts.push(`👤 ${org.name}${org.phone ? ` ${org.phone}` : ''}`);

  const prefix = metaParts.join(' · ');
  const remaining = Math.max(0, 220 - prefix.length - (prefix && plainSummary ? 3 : 0));
  const summaryPart = plainSummary && remaining >= 24 ? clampText(plainSummary, remaining) : '';
  const ogDescription = [prefix, summaryPart].filter(Boolean).join(' — ') ||
    'Join this Tamil Nadu Volunteers drive. View details & register.';

  const plainDesc = clampText(
    [dateDMY, timeRange, venue, plainSummary].filter(Boolean).join(' · '),
    180
  ) || ogDescription;

  const canonicalUrl = preferQueryUrl
    ? `${origin}/events?event=${encodeURIComponent(evt.id)}`
    : `${origin}/events/${encodeURIComponent(evt.id)}`;
  const imageUrl = `${origin}/api/og/event/${encodeURIComponent(evt.id)}.jpg?v=${encodeURIComponent(ver)}`;

  return {
    title: fullTitle,
    description: plainDesc,
    ogTitle: fullTitle,
    ogDescription,
    url: canonicalUrl,
    imageUrl,
    imageAlt: `${cleanTitle} — Tamil Nadu Volunteers`,
    imageType: 'image/jpeg',
    imageWidth: String(OG_WIDTH),
    imageHeight: String(OG_HEIGHT),
    siteName: 'Tamil Nadu Volunteers'
  };
}

function renderOgMetaTags(meta) {
  const esc = escapeHtmlAttr;
  return [
    `<title>${esc(meta.title)}</title>`,
    `<meta name="description" content="${esc(meta.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(meta.siteName || 'Tamil Nadu Volunteers')}" />`,
    `<meta property="og:url" content="${esc(meta.url)}" />`,
    `<meta property="og:title" content="${esc(meta.ogTitle)}" />`,
    `<meta property="og:description" content="${esc(meta.ogDescription)}" />`,
    `<meta property="og:image" content="${esc(meta.imageUrl)}" />`,
    `<meta property="og:image:secure_url" content="${esc(meta.imageUrl)}" />`,
    `<meta property="og:image:type" content="${esc(meta.imageType || 'image/jpeg')}" />`,
    `<meta property="og:image:width" content="${esc(meta.imageWidth || String(OG_WIDTH))}" />`,
    `<meta property="og:image:height" content="${esc(meta.imageHeight || String(OG_HEIGHT))}" />`,
    `<meta property="og:image:alt" content="${esc(meta.imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(meta.ogTitle)}" />`,
    `<meta name="twitter:description" content="${esc(meta.ogDescription)}" />`,
    `<meta name="twitter:image" content="${esc(meta.imageUrl)}" />`
  ].join('\n    ');
}

function buildMinimalCrawlerHtml(meta) {
  const esc = escapeHtmlAttr;
  const metaTags = renderOgMetaTags(meta);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="canonical" href="${esc(meta.url)}" />
    ${metaTags}
  </head>
  <body>
    <main style="font-family:system-ui,-apple-system,sans-serif;padding:24px;max-width:640px;margin:0 auto;">
      <h1>${esc(meta.ogTitle)}</h1>
      <p>${esc(meta.ogDescription)}</p>
      <p><a href="${esc(meta.url)}">View Event Details &amp; Register</a></p>
    </main>
  </body>
</html>`;
}

// --- Lazy-loaded native image dependencies ---

async function loadSatori() {
  if (_satoriFn) return _satoriFn;
  try {
    const mod = require('satori');
    _satoriFn = mod.default || mod;
  } catch (err) {
    if (err && (err.code === 'ERR_REQUIRE_ESM' || /ES Module/i.test(String(err.message)))) {
      const mod = await import('satori');
      _satoriFn = mod.default || mod;
    } else {
      throw err;
    }
  }
  return _satoriFn;
}

function loadResvg() {
  if (_ResvgCtor) return _ResvgCtor;
  const mod = require('@resvg/resvg-js');
  _ResvgCtor = mod.Resvg;
  return _ResvgCtor;
}

function loadSharp() {
  if (_sharpFn) return _sharpFn;
  _sharpFn = require('sharp');
  return _sharpFn;
}

async function loadFonts() {
  if (_fontsPromise) return _fontsPromise;
  _fontsPromise = (async () => {
    const [regular, medium, bold] = await Promise.all([
      fs.promises.readFile(path.join(FONTS_DIR, 'Poppins-Regular.ttf')),
      fs.promises.readFile(path.join(FONTS_DIR, 'Poppins-Medium.ttf')),
      fs.promises.readFile(path.join(FONTS_DIR, 'Poppins-Bold.ttf'))
    ]);
    return [
      { name: 'Poppins', data: regular, weight: 400, style: 'normal' },
      { name: 'Poppins', data: medium, weight: 500, style: 'normal' },
      { name: 'Poppins', data: bold, weight: 700, style: 'normal' }
    ];
  })();
  return _fontsPromise;
}

async function loadLogoDataUrl(size = 84) {
  const isLarge = size > 100;
  if (isLarge && _logoLargeDataUrlPromise) return _logoLargeDataUrlPromise;
  if (!isLarge && _logoDataUrlPromise) return _logoDataUrlPromise;
  const p = (async () => {
    try {
      const sharp = loadSharp();
      const raw = await fs.promises.readFile(LOGO_PATH);
      const buf = await sharp(raw)
        .resize(size, size, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
        .png({ compressionLevel: 9 })
        .toBuffer();
      return `data:image/png;base64,${buf.toString('base64')}`;
    } catch (_e) {
      return null;
    }
  })();
  if (isLarge) _logoLargeDataUrlPromise = p;
  else _logoDataUrlPromise = p;
  return p;
}

function isSafeRemoteUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^169\.254\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch (_e) {
    return false;
  }
}

async function fetchPosterBuffer(rawUrl, normalizeUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) return null;

  if (/^data:image\//i.test(input)) {
    const match = input.match(/^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/is);
    if (!match) return null;
    const cleanedB64 = match[1].replace(/\s+/g, '');
    const buf = Buffer.from(cleanedB64, 'base64');
    return buf.length > 0 && buf.length <= MAX_POSTER_FETCH_BYTES ? buf : null;
  }

  const normalized = typeof normalizeUrl === 'function' ? normalizeUrl(input) : input;
  if (!isSafeRemoteUrl(normalized)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), POSTER_TIMEOUT_MS);
  try {
    const resp = await fetch(normalized, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'TNV-Hub-OG-Renderer/1.0',
        Accept: 'image/png,image/jpeg,image/webp,image/*;q=0.8'
      }
    });
    if (!resp.ok) return null;
    const ctype = String(resp.headers.get('content-type') || '').toLowerCase();
    if (ctype && !ctype.startsWith('image/') && !ctype.includes('octet-stream')) return null;
    const cl = parseInt(resp.headers.get('content-length') || '0', 10);
    if (cl > MAX_POSTER_FETCH_BYTES) return null;
    const arr = await resp.arrayBuffer();
    if (!arr || arr.byteLength === 0 || arr.byteLength > MAX_POSTER_FETCH_BYTES) return null;
    return Buffer.from(arr);
  } catch (_err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Frames the event poster inside the left panel (492x554) without stretching
 * or distorting: portrait/square posters fill cleanly; wide/tall posters sit
 * uncropped inside a dark blurred ambient backdrop (matching TNV Hub's card UI).
 */
async function prepareFramedPosterDataUrl(rawUrl, panelW, panelH, normalizeUrl) {
  const posterBuf = await fetchPosterBuffer(rawUrl, normalizeUrl);
  if (!posterBuf) return null;
  try {
    const sharp = loadSharp();
    const meta = await sharp(posterBuf, { failOn: 'none' }).metadata();
    if (!meta || !meta.width || !meta.height) return null;

    const aspect = meta.width / meta.height;
    const panelAspect = panelW / panelH;
    let outBuf;

    if (aspect >= panelAspect * 0.72 && aspect <= panelAspect * 1.38) {
      outBuf = await sharp(posterBuf, { failOn: 'none' })
        .rotate()
        .resize(panelW, panelH, { fit: 'cover', position: 'centre' })
        .jpeg({ quality: 84, mozjpeg: true })
        .toBuffer();
    } else {
      const bg = await sharp(posterBuf, { failOn: 'none' })
        .rotate()
        .resize(panelW, panelH, { fit: 'cover', position: 'centre' })
        .blur(24)
        .modulate({ brightness: 0.42, saturation: 1.08 })
        .toBuffer();

      const fg = await sharp(posterBuf, { failOn: 'none' })
        .rotate()
        .resize(panelW - 24, panelH - 24, { fit: 'inside', withoutEnlargement: false })
        .toBuffer();

      outBuf = await sharp(bg)
        .composite([{ input: fg, gravity: 'center' }])
        .jpeg({ quality: 84, mozjpeg: true })
        .toBuffer();
    }

    return `data:image/jpeg;base64,${outBuf.toString('base64')}`;
  } catch (_err) {
    return null;
  }
}

async function svgToCompressedJpeg(svg) {
  const Resvg = loadResvg();
  const sharp = loadSharp();
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: OG_WIDTH },
    font: { loadSystemFonts: false }
  });
  const pngBuffer = resvg.render().asPng();

  const pad = 14;
  const innerW = OG_WIDTH - pad * 2;
  const innerH = OG_HEIGHT - pad * 2;
  const baseCanvas = await sharp(pngBuffer)
    .resize(innerW, innerH, { fit: 'fill' })
    .extend({
      top: pad,
      bottom: pad,
      left: pad,
      right: pad,
      background: { r: 19, g: 78, b: 42, alpha: 1 }
    })
    .toBuffer();

  const qualities = [78, 72, 65, 58, 50, 42];
  let best = null;
  for (const quality of qualities) {
    const buf = await sharp(baseCanvas)
      .jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:2:0', progressive: true })
      .toBuffer();
    best = buf;
    if (buf.length <= MAX_OG_BYTES) {
      return buf;
    }
  }
  return best;
}

// Inline SVG icon builders for Satori (no emoji font dependency)
function svgIcon(paths, color = '#134e2a', size = 18) {
  return {
    type: 'svg',
    props: {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: color,
      strokeWidth: 2.2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      style: { flexShrink: 0 },
      children: paths
    }
  };
}

const iconCalendar = (color = '#134e2a', size = 18) => svgIcon([
  { type: 'rect', props: { x: 3, y: 4, width: 18, height: 18, rx: 2, ry: 2 } },
  { type: 'line', props: { x1: 16, y1: 2, x2: 16, y2: 6 } },
  { type: 'line', props: { x1: 8, y1: 2, x2: 8, y2: 6 } },
  { type: 'line', props: { x1: 3, y1: 10, x2: 21, y2: 10 } }
], color, size);

const iconPin = (color = '#134e2a', size = 18) => svgIcon([
  { type: 'path', props: { d: 'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z' } },
  { type: 'circle', props: { cx: 12, cy: 10, r: 3 } }
], color, size);

const iconUser = (color = '#134e2a', size = 18) => svgIcon([
  { type: 'path', props: { d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' } },
  { type: 'circle', props: { cx: 12, cy: 7, r: 4 } }
], color, size);

const iconArrowRight = (color = '#FFFFFF', size = 16) => svgIcon([
  { type: 'line', props: { x1: 5, y1: 12, x2: 19, y2: 12 } },
  { type: 'polyline', props: { points: '12 5 19 12 12 19' } }
], color, size);

function getStatusPillStyle(status) {
  if (status === 'Ongoing') {
    return { label: 'ONGOING', bg: '#059669', text: '#FFFFFF', dot: '#FDE047', border: 'rgba(255,255,255,0.28)' };
  }
  if (status === 'Completed') {
    return { label: 'CONCLUDED', bg: '#1F2937', text: '#FFFFFF', dot: '#9CA3AF', border: 'rgba(255,255,255,0.22)' };
  }
  return { label: 'UPCOMING', bg: '#FFFFFF', text: '#1D4ED8', dot: '#2563EB', border: 'rgba(29,78,216,0.22)' };
}

function buildPosterFallbackElement(categoryLabel, district, logoLargeDataUrl) {
  return {
    type: 'div',
    props: {
      style: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: '100%',
        padding: '32px',
        background: 'linear-gradient(155deg, #134e2a 0%, #0d3a1f 55%, #092715 100%)',
        position: 'relative',
        textAlign: 'center'
      },
      children: [
        // Subtle decorative gold border ring inside fallback poster
        {
          type: 'div',
          props: {
            style: {
              position: 'absolute',
              top: 16,
              left: 16,
              right: 16,
              bottom: 16,
              borderRadius: 14,
              border: '1.5px solid rgba(232, 185, 49, 0.32)',
              display: 'flex'
            }
          }
        },
        logoLargeDataUrl ? {
          type: 'div',
          props: {
            style: {
              width: 148,
              height: 148,
              borderRadius: 999,
              backgroundColor: '#FFFFFF',
              padding: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '4px solid #E8B931',
              marginBottom: 24
            },
            children: {
              type: 'img',
              props: {
                src: logoLargeDataUrl,
                width: 120,
                height: 120,
                style: { borderRadius: 999, objectFit: 'contain' }
              }
            }
          }
        } : null,
        {
          type: 'div',
          props: {
            style: {
              color: '#FFFFFF',
              fontSize: 23,
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              lineHeight: 1.25
            },
            children: 'Tamil Nadu Volunteers'
          }
        },
        {
          type: 'div',
          props: {
            style: {
              marginTop: 14,
              backgroundColor: 'rgba(232, 185, 49, 0.18)',
              border: '1px solid rgba(232, 185, 49, 0.55)',
              color: '#FDE68A',
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              padding: '7px 16px',
              borderRadius: 999
            },
            children: clampText(categoryLabel || 'Civic Drive', 28)
          }
        },
        district ? {
          type: 'div',
          props: {
            style: {
              marginTop: 12,
              color: 'rgba(255,255,255,0.72)',
              fontSize: 14,
              fontWeight: 500
            },
            children: clampText(district, 26)
          }
        } : null
      ].filter(Boolean)
    }
  };
}

function buildEventCardElement({
  title,
  categoryLabel,
  departmentLabel,
  excerpt,
  dateDisplay,
  venueDisplay,
  organiserDisplay,
  districtLabel,
  status,
  hostLabel,
  posterDataUrl,
  logoSmallDataUrl,
  logoLargeDataUrl
}) {
  const pill = getStatusPillStyle(status);
  const titleFontSize = title.length > 56 ? 27 : title.length > 38 ? 30 : 34;

  const leftPanelContent = posterDataUrl
    ? {
        type: 'img',
        props: {
          src: posterDataUrl,
          width: 492,
          height: 590,
          style: { width: 492, height: 590, objectFit: 'cover' }
        }
      }
    : buildPosterFallbackElement(categoryLabel, districtLabel, logoLargeDataUrl);

  return {
    type: 'div',
    props: {
      style: {
        width: OG_WIDTH,
        height: OG_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#134e2a',
        fontFamily: 'Poppins'
      },
      children: {
        type: 'div',
        props: {
          style: {
            width: OG_WIDTH,
            height: OG_HEIGHT,
            display: 'flex',
            flexDirection: 'row',
            backgroundColor: '#FFFFFF',
            borderRadius: 22,
            overflow: 'hidden',
            padding: 20,
            position: 'relative'
          },
          children: [
            // Subtle top gold accent strip inside card
            {
              type: 'div',
              props: {
                style: {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: 6,
                  background: 'linear-gradient(90deg, #134e2a 0%, #e8b931 50%, #134e2a 100%)',
                  display: 'flex'
                }
              }
            },
            // Left Column (~43% — Event Poster Visual)
            {
              type: 'div',
              props: {
                style: {
                  width: 492,
                  height: 590,
                  borderRadius: 16,
                  overflow: 'hidden',
                  backgroundColor: '#111815',
                  position: 'relative',
                  display: 'flex',
                  flexShrink: 0,
                  border: '1px solid #E5E7EB'
                },
                children: [
                  leftPanelContent,
                  // Top-left status badge
                  {
                    type: 'div',
                    props: {
                      style: {
                        position: 'absolute',
                        top: 14,
                        left: 14,
                        display: 'flex',
                        alignItems: 'center',
                        backgroundColor: pill.bg,
                        color: pill.text,
                        border: `1.5px solid ${pill.border}`,
                        borderRadius: 999,
                        padding: '7px 14px',
                        fontSize: 13,
                        fontWeight: 700,
                        letterSpacing: '0.06em'
                      },
                      children: [
                        {
                          type: 'div',
                          props: {
                            style: {
                              width: 9,
                              height: 9,
                              borderRadius: 999,
                              backgroundColor: pill.dot,
                              marginRight: 8,
                              display: 'flex'
                            }
                          }
                        },
                        pill.label
                      ]
                    }
                  },
                  // Top-right district badge
                  districtLabel ? {
                    type: 'div',
                    props: {
                      style: {
                        position: 'absolute',
                        top: 14,
                        right: 14,
                        display: 'flex',
                        alignItems: 'center',
                        backgroundColor: 'rgba(12, 20, 16, 0.82)',
                        color: '#FFFFFF',
                        borderRadius: 10,
                        padding: '7px 12px',
                        fontSize: 13,
                        fontWeight: 700,
                        maxWidth: 220
                      },
                      children: [
                        iconPin('#FDE68A', 14),
                        {
                          type: 'span',
                          props: {
                            style: { marginLeft: 6, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' },
                            children: clampText(districtLabel, 20)
                          }
                        }
                      ]
                    }
                  } : null
                ].filter(Boolean)
              }
            },
            // Right Column (~57% — Event Information)
            {
              type: 'div',
              props: {
                style: {
                  width: 668,
                  height: 590,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  paddingLeft: 30,
                  paddingRight: 10,
                  paddingTop: 12,
                  paddingBottom: 8,
                  minWidth: 0
                },
                children: [
                  // Top block: Brand strip + Title + Excerpt
                  {
                    type: 'div',
                    props: {
                      style: { display: 'flex', flexDirection: 'column' },
                      children: [
                        // Brand strip
                        {
                          type: 'div',
                          props: {
                            style: {
                              display: 'flex',
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              marginBottom: 14
                            },
                            children: [
                              {
                                type: 'div',
                                props: {
                                  style: { display: 'flex', flexDirection: 'row', alignItems: 'center' },
                                  children: [
                                    logoSmallDataUrl ? {
                                      type: 'img',
                                      props: {
                                        src: logoSmallDataUrl,
                                        width: 40,
                                        height: 40,
                                        style: {
                                          borderRadius: 999,
                                          border: '1.5px solid #D1E7D8',
                                          marginRight: 10,
                                          objectFit: 'contain'
                                        }
                                      }
                                    } : null,
                                    {
                                      type: 'div',
                                      props: {
                                        style: { display: 'flex', flexDirection: 'column' },
                                        children: [
                                          {
                                            type: 'span',
                                            props: {
                                              style: {
                                                fontSize: 13,
                                                fontWeight: 700,
                                                color: '#134e2a',
                                                letterSpacing: '0.07em',
                                                textTransform: 'uppercase'
                                              },
                                              children: 'TAMIL NADU VOLUNTEERS'
                                            }
                                          },
                                          {
                                            type: 'span',
                                            props: {
                                              style: {
                                                fontSize: 11,
                                                fontWeight: 500,
                                                color: '#5B6B62',
                                                letterSpacing: '0.05em',
                                                textTransform: 'uppercase',
                                                marginTop: 1
                                              },
                                              children: clampText(departmentLabel || 'Volunteer Drive', 34)
                                            }
                                          }
                                        ]
                                      }
                                    }
                                  ].filter(Boolean)
                                }
                              },
                              {
                                type: 'div',
                                props: {
                                  style: {
                                    backgroundColor: '#EBF5EE',
                                    color: '#134e2a',
                                    border: '1px solid #CBE4D3',
                                    fontSize: 11,
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.05em',
                                    padding: '5px 11px',
                                    borderRadius: 999
                                  },
                                  children: clampText(categoryLabel, 22)
                                }
                              }
                            ]
                          }
                        },
                        // Event Title (max 2 lines)
                        {
                          type: 'div',
                          props: {
                            style: {
                              fontSize: titleFontSize,
                              fontWeight: 700,
                              color: status === 'Completed' ? '#4B5563' : '#141816',
                              lineHeight: 1.2,
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                              marginBottom: 12
                            },
                            children: clampText(title, 76)
                          }
                        },
                        // Short Excerpt (plain text, max 2 lines)
                        excerpt ? {
                          type: 'div',
                          props: {
                            style: {
                              fontSize: 15,
                              fontWeight: 400,
                              color: '#4B5563',
                              lineHeight: 1.48,
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden'
                            },
                            children: clampText(excerpt, 132)
                          }
                        } : null
                      ].filter(Boolean)
                    }
                  },
                  // Middle block: Structured Metadata Rows
                  {
                    type: 'div',
                    props: {
                      style: {
                        display: 'flex',
                        flexDirection: 'column',
                        backgroundColor: '#F4F8F5',
                        border: '1px solid #DAE9DF',
                        borderRadius: 15,
                        padding: '18px 20px',
                        gap: 13
                      },
                      children: [
                        // Date & Time
                        {
                          type: 'div',
                          props: {
                            style: { display: 'flex', flexDirection: 'row', alignItems: 'center' },
                            children: [
                              {
                                type: 'div',
                                props: {
                                  style: {
                                    width: 34,
                                    height: 34,
                                    borderRadius: 9,
                                    backgroundColor: '#E1F0E6',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    marginRight: 13,
                                    flexShrink: 0
                                  },
                                  children: iconCalendar('#134e2a', 18)
                                }
                              },
                              {
                                type: 'div',
                                props: {
                                  style: { display: 'flex', flexDirection: 'column', minWidth: 0 },
                                  children: [
                                    {
                                      type: 'span',
                                      props: {
                                        style: { fontSize: 11, fontWeight: 700, color: '#134e2a', textTransform: 'uppercase', letterSpacing: '0.06em' },
                                        children: 'Date & Time'
                                      }
                                    },
                                    {
                                      type: 'span',
                                      props: {
                                        style: { fontSize: 15, fontWeight: 700, color: '#18211C', marginTop: 1 },
                                        children: clampText(dateDisplay, 46)
                                      }
                                    }
                                  ]
                                }
                              }
                            ]
                          }
                        },
                        // Venue
                        {
                          type: 'div',
                          props: {
                            style: { display: 'flex', flexDirection: 'row', alignItems: 'flex-start' },
                            children: [
                              {
                                type: 'div',
                                props: {
                                  style: {
                                    width: 34,
                                    height: 34,
                                    borderRadius: 9,
                                    backgroundColor: '#E1F0E6',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    marginRight: 13,
                                    flexShrink: 0,
                                    marginTop: 1
                                  },
                                  children: iconPin('#134e2a', 18)
                                }
                              },
                              {
                                type: 'div',
                                props: {
                                  style: { display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 },
                                  children: [
                                    {
                                      type: 'span',
                                      props: {
                                        style: { fontSize: 11, fontWeight: 700, color: '#134e2a', textTransform: 'uppercase', letterSpacing: '0.06em' },
                                        children: 'Venue'
                                      }
                                    },
                                    {
                                      type: 'span',
                                      props: {
                                        style: {
                                          fontSize: 14,
                                          fontWeight: 500,
                                          color: '#1F2937',
                                          lineHeight: 1.35,
                                          marginTop: 1,
                                          display: '-webkit-box',
                                          WebkitLineClamp: 2,
                                          WebkitBoxOrient: 'vertical',
                                          overflow: 'hidden'
                                        },
                                        children: clampText(venueDisplay, 82)
                                      }
                                    }
                                  ]
                                }
                              }
                            ]
                          }
                        },
                        // Organiser
                        {
                          type: 'div',
                          props: {
                            style: { display: 'flex', flexDirection: 'row', alignItems: 'center' },
                            children: [
                              {
                                type: 'div',
                                props: {
                                  style: {
                                    width: 34,
                                    height: 34,
                                    borderRadius: 9,
                                    backgroundColor: '#E1F0E6',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    marginRight: 13,
                                    flexShrink: 0
                                  },
                                  children: iconUser('#134e2a', 18)
                                }
                              },
                              {
                                type: 'div',
                                props: {
                                  style: { display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 },
                                  children: [
                                    {
                                      type: 'span',
                                      props: {
                                        style: { fontSize: 11, fontWeight: 700, color: '#134e2a', textTransform: 'uppercase', letterSpacing: '0.06em' },
                                        children: 'Organiser'
                                      }
                                    },
                                    {
                                      type: 'span',
                                      props: {
                                        style: { fontSize: 14, fontWeight: 500, color: '#1F2937', marginTop: 1 },
                                        children: clampText(organiserDisplay, 52)
                                      }
                                    }
                                  ]
                                }
                              }
                            ]
                          }
                        }
                      ]
                    }
                  },
                  // Bottom Callout Strip
                  {
                    type: 'div',
                    props: {
                      style: {
                        display: 'flex',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingTop: 14,
                        borderTop: '1px solid #E5EAE6'
                      },
                      children: [
                        {
                          type: 'span',
                          props: {
                            style: {
                              fontSize: 13,
                              fontWeight: 500,
                              color: '#64748B'
                            },
                            children: hostLabel
                          }
                        },
                        {
                          type: 'div',
                          props: {
                            style: {
                              display: 'flex',
                              flexDirection: 'row',
                              alignItems: 'center',
                              backgroundColor: '#134e2a',
                              color: '#FFFFFF',
                              borderRadius: 999,
                              padding: '10px 20px',
                              fontSize: 14,
                              fontWeight: 700
                            },
                            children: [
                              {
                                type: 'span',
                                props: {
                                  style: { marginRight: 8 },
                                  children: status === 'Completed' ? 'View Event Summary' : 'View Details & Register'
                                }
                              },
                              iconArrowRight('#FDE68A', 16)
                            ]
                          }
                        }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      }
    }
  };
}

function buildOverviewCardElement({ hostLabel, logoLargeDataUrl, upcomingCount = 0 }) {
  return {
    type: 'div',
    props: {
      style: {
        width: OG_WIDTH,
        height: OG_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#134e2a',
        fontFamily: 'Poppins'
      },
      children: {
        type: 'div',
        props: {
          style: {
            width: OG_WIDTH,
            height: OG_HEIGHT,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            backgroundColor: '#FFFFFF',
            borderRadius: 22,
            padding: '44px 56px 36px 56px',
            position: 'relative',
            overflow: 'hidden'
          },
          children: [
            {
              type: 'div',
              props: {
                style: {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: 7,
                  background: 'linear-gradient(90deg, #134e2a 0%, #e8b931 50%, #134e2a 100%)',
                  display: 'flex'
                }
              }
            },
            // Decorative corner ring
            {
              type: 'div',
              props: {
                style: {
                  position: 'absolute',
                  right: -110,
                  top: -110,
                  width: 380,
                  height: 380,
                  borderRadius: 999,
                  backgroundColor: '#EBF5EE',
                  border: '2px solid #CBE4D3',
                  display: 'flex'
                }
              }
            },
            // Top Row: Brand
            {
              type: 'div',
              props: {
                style: { display: 'flex', flexDirection: 'row', alignItems: 'center', position: 'relative' },
                children: [
                  logoLargeDataUrl ? {
                    type: 'div',
                    props: {
                      style: {
                        width: 96,
                        height: 96,
                        borderRadius: 999,
                        backgroundColor: '#FFFFFF',
                        border: '3px solid #E8B931',
                        padding: 8,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginRight: 22
                      },
                      children: {
                        type: 'img',
                        props: {
                          src: logoLargeDataUrl,
                          width: 76,
                          height: 76,
                          style: { borderRadius: 999, objectFit: 'contain' }
                        }
                      }
                    }
                  } : null,
                  {
                    type: 'div',
                    props: {
                      style: { display: 'flex', flexDirection: 'column' },
                      children: [
                        {
                          type: 'span',
                          props: {
                            style: { fontSize: 16, fontWeight: 700, color: '#134e2a', letterSpacing: '0.12em', textTransform: 'uppercase' },
                            children: 'Tamil Nadu Volunteers'
                          }
                        },
                        {
                          type: 'span',
                          props: {
                            style: { fontSize: 13, fontWeight: 500, color: '#64748B', marginTop: 4 },
                            children: 'Official Civic Action & Volunteer Hub'
                          }
                        }
                      ]
                    }
                  }
                ].filter(Boolean)
              }
            },
            // Main Heading
            {
              type: 'div',
              props: {
                style: { display: 'flex', flexDirection: 'column', maxWidth: 860, position: 'relative' },
                children: [
                  {
                    type: 'div',
                    props: {
                      style: { fontSize: 52, fontWeight: 700, color: '#141816', lineHeight: 1.15 },
                      children: 'Volunteer Drives & Events'
                    }
                  },
                  {
                    type: 'div',
                    props: {
                      style: { fontSize: 21, fontWeight: 400, color: '#4B5563', lineHeight: 1.45, marginTop: 16 },
                      children: 'Join tree plantation drives, relief camps, education outreach, and community initiatives across all 38 districts of Tamil Nadu.'
                    }
                  },
                  {
                    type: 'div',
                    props: {
                      style: { display: 'flex', flexDirection: 'row', gap: 12, marginTop: 24 },
                      children: [
                        upcomingCount > 0 ? {
                          type: 'div',
                          props: {
                            style: {
                              backgroundColor: '#EBF5EE',
                              color: '#134e2a',
                              border: '1px solid #B7DEC3',
                              borderRadius: 999,
                              padding: '8px 18px',
                              fontSize: 14,
                              fontWeight: 700
                            },
                            children: `${upcomingCount} Active / Upcoming ${upcomingCount === 1 ? 'Drive' : 'Drives'}`
                          }
                        } : null,
                        {
                          type: 'div',
                          props: {
                            style: {
                              backgroundColor: '#FEF9E7',
                              color: '#854D0E',
                              border: '1px solid #F3DC8A',
                              borderRadius: 999,
                              padding: '8px 18px',
                              fontSize: 14,
                              fontWeight: 700
                            },
                            children: '38 Districts · Open Registration'
                          }
                        }
                      ].filter(Boolean)
                    }
                  }
                ]
              }
            },
            // Footer
            {
              type: 'div',
              props: {
                style: {
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingTop: 20,
                  borderTop: '1px solid #E5EAE6',
                  position: 'relative'
                },
                children: [
                  {
                    type: 'span',
                    props: { style: { fontSize: 15, fontWeight: 500, color: '#64748B' }, children: hostLabel }
                  },
                  {
                    type: 'div',
                    props: {
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        backgroundColor: '#134e2a',
                        color: '#FFFFFF',
                        borderRadius: 999,
                        padding: '12px 24px',
                        fontSize: 16,
                        fontWeight: 700
                      },
                      children: [
                        { type: 'span', props: { style: { marginRight: 10 }, children: 'Explore Drives & Register' } },
                        iconArrowRight('#FDE68A', 18)
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      }
    }
  };
}

function getCachedBuffer(key) {
  const entry = _renderCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    _renderCache.delete(key);
    return null;
  }
  return entry.buf;
}

function setCachedBuffer(key, buf) {
  if (_renderCache.size >= RENDER_CACHE_MAX) {
    const oldest = _renderCache.keys().next().value;
    if (oldest) _renderCache.delete(oldest);
  }
  _renderCache.set(key, { buf, expiresAt: Date.now() + RENDER_CACHE_TTL_MS });
}

async function renderEventCardJpeg(evt, { baseUrl, resolveStatus, normalizeImageUrl, cacheKey } = {}) {
  if (!evt || !isEventPubliclyVisible(evt, resolveStatus)) {
    return renderOverviewCardJpeg({ baseUrl, upcomingCount: 0 });
  }

  const hostLabel = displayHost(baseUrl);
  const ver = eventVersionToken(evt, resolveStatus);
  const key = cacheKey || `evt:${evt.id}:${ver}:${hostLabel}`;
  const cached = getCachedBuffer(key);
  if (cached) return cached;

  const [satori, fonts, logoSmallDataUrl, logoLargeDataUrl, posterDataUrl] = await Promise.all([
    loadSatori(),
    loadFonts(),
    loadLogoDataUrl(84),
    loadLogoDataUrl(152),
    prepareFramedPosterDataUrl(evt.image_url || evt.banner_url, 492, 590, normalizeImageUrl)
  ]);

  const status = getEventStatus(evt, resolveStatus);
  const dateDMY = formatEventDateDMY(evt.start_date);
  const timeRange = formatEventTimeRange(evt);
  const dateDisplay = dateDMY
    ? `${dateDMY}${timeRange ? ` (${timeRange})` : ''}`
    : (timeRange || 'Date TBA');
  const org = getLeadOrganiser(evt);
  const organiserDisplay = [org.name, org.phone].filter(Boolean).join(' · ') || 'TNV Event Team';

  const element = buildEventCardElement({
    title: stripMarkdownToPlainText(evt.title || 'TNV Event'),
    categoryLabel: getEventCategoryLabel(evt),
    departmentLabel: stripMarkdownToPlainText(evt.department || evt.wing || 'Operations Wing'),
    excerpt: stripMarkdownToPlainText(evt.description || ''),
    dateDisplay,
    venueDisplay: formatEventVenue(evt),
    organiserDisplay,
    districtLabel: stripMarkdownToPlainText(evt.district || 'Tamil Nadu'),
    status,
    hostLabel,
    posterDataUrl,
    logoSmallDataUrl,
    logoLargeDataUrl
  });

  const svg = await satori(element, { width: OG_WIDTH, height: OG_HEIGHT, fonts });
  const jpegBuf = await svgToCompressedJpeg(svg);
  setCachedBuffer(key, jpegBuf);
  return jpegBuf;
}

async function renderOverviewCardJpeg({ baseUrl, upcomingCount = 0 } = {}) {
  const hostLabel = displayHost(baseUrl);
  const key = `overview:${upcomingCount}:${hostLabel}`;
  const cached = getCachedBuffer(key);
  if (cached) return cached;

  const [satori, fonts, logoLargeDataUrl] = await Promise.all([
    loadSatori(),
    loadFonts(),
    loadLogoDataUrl(152)
  ]);

  const element = buildOverviewCardElement({ hostLabel, logoLargeDataUrl, upcomingCount });
  const svg = await satori(element, { width: OG_WIDTH, height: OG_HEIGHT, fonts });
  const jpegBuf = await svgToCompressedJpeg(svg);
  setCachedBuffer(key, jpegBuf);
  return jpegBuf;
}

module.exports = {
  OG_WIDTH,
  OG_HEIGHT,
  MAX_OG_BYTES,
  isCrawlerUserAgent,
  escapeHtmlAttr,
  stripMarkdownToPlainText,
  clampText,
  formatEventDateDMY,
  formatEventTimeRange,
  isEventPubliclyVisible,
  eventVersionToken,
  pickNextFeaturedEvent,
  buildEventOgMeta,
  renderOgMetaTags,
  buildMinimalCrawlerHtml,
  renderEventCardJpeg,
  renderOverviewCardJpeg
};

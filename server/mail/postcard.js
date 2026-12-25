const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const path = require('node:path');
const fs = require('node:fs');
const { birthdayGreeting } = require('./birthdayCards');
const signature = 'assets/signatures/hari-sir-signature.png';
const publicDir = path.join(__dirname, '../../client/public');
const localAsset = (name) =>
  fs.existsSync(path.join(publicDir, name))
    ? path.join(publicDir, name)
    : path.join(__dirname, '..', name);
const green = '#134e2a',
  gold = '#d4af37';
const fontFiles = [
  [require.resolve('@fontsource/libre-baskerville/files/libre-baskerville-latin-400-normal.woff'), 'BaskervilleTNV'],
  [require.resolve('@fontsource/libre-baskerville/files/libre-baskerville-latin-400-italic.woff'), 'ScriptTNV'],
  [require.resolve('@fontsource/noto-sans-tamil/files/noto-sans-tamil-tamil-400-normal.woff'), 'TamilTNV'],
  [require.resolve('@fontsource/noto-sans-tamil/files/noto-sans-tamil-latin-400-normal.woff'), 'SansTNV'],
];
for (const [file, name] of fontFiles) GlobalFonts.registerFromPath(file, name);
async function renderPostcard(member, date) {
  const canvas = createCanvas(1200, 675),
    ctx = canvas.getContext('2d');
  const name = member.full_name || member.username || 'Volunteer';
  const photo = member.photo_path || member.photo_url || '';
  // Only decode uploaded image bytes. Never resolve a user-provided URL or file path.
  const [logo, portrait, sign] = await Promise.all([
    loadImage(localAsset('assets/tnv-logo.png')),
    /^data:image\/(png|jpe?g|webp);base64,/i.test(photo)
      ? loadImage(Buffer.from(photo.split(',')[1], 'base64')).catch(() => null)
      : null,
    fs.existsSync(localAsset(signature)) ? loadImage(localAsset(signature)).catch(() => null) : null,
  ]);
  function text(value, x, y, size, max, align = 'left', font = 'SansTNV', color = green) {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.font = size + 'px ' + font + ', TamilTNV';
    ctx.fillText(value, x, y, max);
  }
  function frame(x, y, w, h, r, color, width) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(0, 0, 1200, 675);
  frame(11, 11, 1178, 653, 5, green, 10);
  frame(26, 26, 1148, 623, 2, gold, 2);
  ctx.fillStyle = gold;
  ctx.fillRect(481, 68, 1, 506);
  ctx.fillRect(64, 595, 1072, 1);
  frame(75, 66, 358, 390, 23, gold, 2);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(82, 73, 344, 376, 17);
  ctx.clip();
  if (portrait) {
    const scale = Math.max(344 / portrait.width, 376 / portrait.height),
      w = portrait.width * scale,
      h = portrait.height * scale;
    ctx.drawImage(portrait, 254 - w / 2, 261 - h / 2, w, h);
  } else {
    ctx.fillStyle = green;
    ctx.fillRect(82, 73, 344, 376);
    ctx.drawImage(logo, 180, 105, 148, 148);
    frame(179, 265, 150, 150, 75, gold, 2);
    text(
      name
        .split(/\s+/)
        .slice(0, 2)
        .map((n) => n[0])
        .join('')
        .toUpperCase(),
      254,
      361,
      58,
      120,
      'center',
      'BaskervilleTNV',
      '#fffaf0',
    );
  }
  ctx.restore();
  text(name, 254, 509, 29, 386, 'center', 'BaskervilleTNV');
  text([member.district_name, member.tnv_id].filter(Boolean).join('  /  '), 254, 548, 19, 389, 'center');
  ctx.drawImage(logo, 1018, 48, 122, 122);
  text('TAMIL NADU VOLUNTEERS', 533, 95, 19, 450);
  ctx.fillStyle = gold;
  ctx.fillRect(533, 119, 88, 3);
  text('Dear ' + name + ',', 533, 210, 35, 590, 'left', 'BaskervilleTNV');
  const lines = [];
  for (let size = 25; size >= 12; size--) {
    lines.length = 0;
    ctx.font = size + 'px SansTNV, TamilTNV';
    let line = '';
    for (const word of birthdayGreeting.split(/\s+/)) {
      if (line && ctx.measureText(line + ' ' + word).width > 593) {
        lines.push(line);
        line = '';
      }
      line += (line ? ' ' : '') + word;
    }
    lines.push(line);
    if (lines.length <= 6 || size === 12) {
      lines.forEach((l, i) =>
        text(
          l,
          533,
          267 + i * Math.min(37, 178 / (lines.length - 1)),
          size,
          593,
          'left',
          'SansTNV',
          '#263e33',
        ),
      );
      break;
    }
  }
  if (sign) {
    const scale = Math.min(188 / sign.width, 62 / sign.height);
    ctx.drawImage(
      sign,
      1126 - sign.width * scale,
      519 - sign.height * scale,
      sign.width * scale,
      sign.height * scale,
    );
  } else text('Hari', 1126, 512, 44, 180, 'right', 'ScriptTNV');
  text('Hari Krishnan N', 1126, 546, 21, 300, 'right', 'BaskervilleTNV');
  text('Tamil Nadu Volunteers', 1126, 573, 18, 320, 'right');
  text(
    new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' }),
    68,
    630,
    17,
    390,
  );
  text('tamilnaduvolunteers.org', 1132, 630, 17, 360, 'right');
  return canvas.encode('png');
}
module.exports = { renderPostcard };

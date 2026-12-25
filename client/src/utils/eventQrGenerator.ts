import QRCode from 'qrcode';
type EventData = {
  id: string;
  title: string;
  start_date?: string;
  start_time?: string;
  district?: string;
  venue?: string;
};
const green = '#134e2a';
const qrColor = '#000000';
export function eventUrl(id: string) {
  const base =
    import.meta.env.PUBLIC_SITE_URL ||
    import.meta.env.VITE_PUBLIC_SITE_URL ||
    'https://tnv-hub-official.vercel.app';
  return base.replace(/\/+$/, '') + '/events/' + encodeURIComponent(id);
}
function canvas(width: number, height = width) {
  const node = document.createElement('canvas');
  node.width = width;
  node.height = height;
  return node.getContext('2d')!;
}
function png(ctx: CanvasRenderingContext2D) {
  return new Promise<Blob>((resolve, reject) =>
    ctx.canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))),
      'image/png',
    ),
  );
}
export async function eventQrGenerator(event: EventData) {
  const url = eventUrl(event.id);
  const logo = new Image();
  logo.src = '/assets/tnv-logo.png';
  await logo.decode();
  const matrix = QRCode.create(url, { errorCorrectionLevel: 'H' }).modules;
  function render(width: number) {
    const ctx = canvas(width);
    const pitch = Math.floor(width / (matrix.size + 8));
    const size = matrix.size * pitch;
    const offset = Math.floor((width - size) / 2);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, width);
    ctx.fillStyle = qrColor;
    let path = '';
    for (let y = 0; y < matrix.size; y++)
      for (let x = 0; x < matrix.size; x++) {
        if (!matrix.get(y, x)) continue;
        const left = offset + x * pitch,
          top = offset + y * pitch;
        ctx.fillRect(left, top, pitch, pitch);
        path += 'M' + left + ' ' + top + 'h' + pitch + 'v' + pitch + 'h-' + pitch + 'z';
      }
    const center = width / 2,
      r = Math.round(size * 0.1);
    ctx.beginPath();
    ctx.arc(center, center, r + 5, 0, Math.PI * 2);
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.drawImage(logo, center - r, center - r, 2 * r, 2 * r);
    return { ctx, path, r };
  }
  const { ctx, path, r } = render(1024);
  const badge = canvas(512);
  badge.drawImage(logo, 0, 0, 512, 512);
  const svg = new Blob(
    [
      '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="white"/><path fill="' +
        qrColor +
        '" d="' +
        path +
        '"/><circle cx="512" cy="512" r="' +
        (r + 5) +
        '" fill="white"/><image x="' +
        (512 - r) +
        '" y="' +
        (512 - r) +
        '" width="' +
        2 * r +
        '" height="' +
        2 * r +
        '" href="' +
        badge.canvas.toDataURL() +
        '"/></svg>',
    ],
    { type: 'image/svg+xml' },
  );
  const card = canvas(1080, 1350);
  card.fillStyle = green;
  card.fillRect(0, 0, 1080, 1350);
  card.beginPath();
  card.roundRect(48, 48, 984, 1254, 48);
  card.fillStyle = 'white';
  card.fill();
  card.drawImage(logo, 254, 82, 100, 100);
  card.fillStyle = green;
  card.font = 'bold 40px Arial';
  card.fillText('Tamil Nadu Volunteers', 375, 146, 490);
  card.fillStyle = '#eab308';
  card.fillRect(466, 203, 148, 5);
  card.fillStyle = green;
  card.textAlign = 'center';
  const lines: string[] = [];
  for (let font = 56; font >= 36; font -= 2) {
    card.font = 'bold ' + font + 'px Arial';
    lines.length = 0;
    for (const word of event.title.trim().split(/\s+/)) {
      const index = lines.length - 1;
      if (index < 0 || card.measureText(lines[index] + ' ' + word).width > 870) lines.push(word);
      else lines[index] += ' ' + word;
    }
    if (lines.length <= 3) break;
  }
  if (lines.length > 3) lines.splice(2, Infinity, lines.slice(2).join(' '));
  lines.forEach((line, i) => card.fillText(line, 540, 315 + (i - (lines.length - 1) / 2) * 63, 880));
  const date = [event.start_date, event.start_time].filter(Boolean).join(' · ');
  const place = [event.district, event.venue].filter(Boolean).join(' · ');
  card.font = '32px Arial';
  card.fillStyle = '#34473d';
  card.fillText(date, 540, 436, 870);
  card.fillText(place, 540, 478, 870);
  card.drawImage(render(714).ctx.canvas, 183, 493);
  card.fillStyle = green;
  card.font = 'bold 34px Arial';
  card.fillText('Scan this QR code to view details & register', 540, 1250, 900);
  return {
    url,
    svg,
    raw: await png(ctx),
    card: await png(card),
    invite: [event.title, date, place, 'View details & register'].filter(Boolean).join('\n'),
  };
}

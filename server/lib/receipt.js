const fs = require('node:fs');
const path = require('node:path');
const bridge = require('../supabase_bridge');
const config = require('../src/config/receiptConfig.js');
const { qrPngBuffer } = require('./qr');

function receiptDetails(body) {
  const clean = key => String(body[key] ?? '').trim().replace(/\s+/g, ' ');
  const pan_number = (clean('pan_number') || clean('pan')).toUpperCase();
  const bank_name = clean('bank_name'), branch_name = clean('branch_name'), address = clean('address');
  if (pan_number && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan_number))
    return { error: 'PAN should look like ABCDE1234F.', field: 'pan_number' };
  if (pan_number || bank_name || branch_name) {
    for (const [field, value] of Object.entries({ pan_number, bank_name, branch_name }))
      if (!value) return { error: 'Complete PAN, bank and branch or leave all three blank.', field };
  }
  if (address.length > 300 || bank_name.length > 100 || branch_name.length > 100)
    return { error: 'Address or bank details are too long.' };
  return { address, pan_number, bank_name, branch_name, taxDeductionRequested: Boolean(pan_number) };
}

const units = 'Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ');
const tens = 'Zero Ten Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ');
function words(n) {
  if (n < 20) return units[n];
  for (const [scale, label] of [[10000000,'Crore'],[100000,'Lakh'],[1000,'Thousand'],[100,'Hundred']]) {
    if (n >= scale) return words(Math.floor(n / scale)) + ' ' + label + (n % scale ? ' ' + words(n % scale) : '');
  }
  return tens[Math.floor(n / 10)] + (n % 10 ? '-' + units[n % 10] : '');
}
function rupees(amount) {
  const p = Math.round(Number(amount) * 100);
  if (!Number.isSafeInteger(p) || p <= 0) throw new RangeError('Invalid receipt amount');
  return words(Math.floor(p / 100)) + (Math.floor(p / 100) === 1 ? ' Rupee' : ' Rupees') +
    (p % 100 ? ' and ' + words(p % 100) + (p % 100 === 1 ? ' Paisa' : ' Paise') : '') + ' Only';
}

function asset(file) {
  const local = path.join(__dirname, '../../client/public', file);
  return fs.existsSync(local) ? local : path.join(__dirname, '..', file);
}
async function signatureImage(loadImage) {
  if (bridge.isConfigured()) {
    const [row] = await bridge.adminRows('receipt_signature', '?id=eq.1&select=png_base64');
    return row && loadImage(Buffer.from(row.png_base64, 'base64'));
  }
  const file = path.join(__dirname, '..', config.signature);
  return fs.existsSync(file) ? loadImage(file) : null;
}

async function receiptPdf({ receiptNo, paidAt, fullName, gatewayRef, amount, details = {}, donation = false, verifyUrl, note }) {
  const { PDFDocument, loadImage, GlobalFonts } = require('@napi-rs/canvas');
  if (!GlobalFonts.has('Receiptlatin')) {
    GlobalFonts.registerFromPath(require.resolve('@fontsource/noto-sans-tamil/files/noto-sans-tamil-latin-400-normal.woff'), 'Receiptlatin');
    GlobalFonts.registerFromPath(require.resolve('@fontsource/noto-sans-tamil/files/noto-sans-tamil-tamil-400-normal.woff'), 'Receipttamil');
  }
  const pdf = new PDFDocument();
  const c = pdf.beginPage(842, 595);
  const band = (x,y,w,h) => {
    const g = c.createLinearGradient(x,y+h,x+w,y);
    g.addColorStop(0,'#24313b');
    g.addColorStop(1,'#75cc69');
    c.fillStyle = g;
    c.fillRect(x,y,w,h);
  };
  function text(value, x, y, size, width, color = '#151515', weight = '', align = 'center') {
    c.fillStyle = color;
    c.font = weight + ' ' + size + 'px Receiptlatin, Receipttamil, sans-serif';
    c.textAlign = align;
    c.fillText(String(value || '—'), x, y, width);
  }
  const white = '#fff';
  band(103,4,636,87);
  c.fillStyle = white;
  c.beginPath();
  c.arc(148,47,37.5,0,2*Math.PI);
  c.fill();
  c.drawImage(await loadImage(asset(config.logo)),112,11,72,72);
  c.drawImage(await loadImage(qrPngBuffer(verifyUrl,5,4)),657,10,75,75);
  text(config.name,421,30,19,442,white,'bold');
  text(config.tagline,421,52,14,442,white);
  text(config.ngo,421,68,10,442,white);
  text(config.address,421,83,10,452,white);
  c.fillStyle = '#355548';
  c.fillRect(303,93,236,20);
  text(donation ? 'Donation Receipt' : 'Membership Fee Receipt',421,108,14,230,white,'bold');
  band(108,115,626,22);
  c.strokeStyle = '#888';
  c.lineWidth = 0.65;
  const date = new Date(paidAt).toLocaleDateString('en-GB',{ timeZone: 'Asia/Kolkata' }).replaceAll('/','-');
  const values = [receiptNo,'₹' + Number(amount).toLocaleString('en-IN'),gatewayRef,'PAYMENT_SUCCESS',date];
  let x = 108;
  ['Receipt No','Amount','Transaction ID','Status','Date'].forEach((label,i) => {
    const w = [108,84,140,189,105][i];
    c.strokeRect(x,115,w,44);
    text(label,x+w/2,131,11,w-6,white,'bold');
    text(values[i],x+w/2,153,11,w-6);
    x += w;
  });
  const rows = [['Received From',fullName],['Rupees (in words)',rupees(amount)],['Address',details.address]];
  if (details.taxDeductionRequested) rows.push(['PAN Number',details.pan_number],['Bank Name',details.bank_name],['Branch Name',details.branch_name]);
  let y = 164;
  function wrap(value) {
    const lines = [];
    for (const word of (String(value || '').trim() || '—').match(/\S{1,76}/gu)) {
      if (!lines.length || (lines.at(-1) + word).length > 76) lines.push('');
      lines[lines.length-1] += word + ' ';
    }
    return lines;
  }
  for (const [label,value] of rows) {
    const lines = wrap(value);
    const h = 25 + (lines.length-1)*13;
    band(108,y,107,h);
    c.strokeRect(108,y,626,h);
    text(label,111,y+17,11,101,white,'bold','left');
    lines.forEach((line,i) => text(line,223,y+17+i*13,10,504,'#151515','','left'));
    y += h;
  }
  if (details.taxDeductionRequested && note) {
    for (const line of wrap(note)) {
      y += 14;
      text(line,109,y,10,620,'#355548','','left');
    }
  }
  y = Math.min(y, 475);
  text(config.thanks,108,y+58,14,440,'#101010','italic bold','left');
  const signature = await signatureImage(loadImage);
  if (signature) c.drawImage(signature, 624, y+8, 80, 26);
  [config.signatory,'(Coordinator)',config.name,'Authorised Signatory'].forEach((line,i) => text(line,664,y+47+i*12,10,134));
  const footer = Math.min(y+120, 568);
  band(103,footer,636,20);
  text(config.contact,421,footer+14,10,620,white);
  c.strokeRect(103,4,636,footer+16);
  pdf.endPage();
  return pdf.close();
}

function attachment(receiptNo, buffer) {
  return [{ filename: receiptNo.replaceAll('/','-') + '.pdf', contentType: 'application/pdf', size: buffer.length, content: buffer.toString('base64') }];
}
module.exports = { receiptDetails, rupees, receiptPdf, attachment };

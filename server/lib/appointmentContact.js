const districts = require('../data/districts.json');
const zones = require('../data/contactZones.json');

function validateContact(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { zone = '', district = '', area = '', showInPublicDirectory = false } = input;
  const phone = showInPublicDirectory ? input.phone ?? '' : '';
  const email = showInPublicDirectory ? input.email ?? '' : '';
  if (typeof showInPublicDirectory !== 'boolean' ||
      [zone, district, area, phone, email].some(v => typeof v !== 'string' || /[\x00-\x1f]/.test(v)) ||
      area.length > 100 || email.length > 254 || (email && !/^[^\s@?&#]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) ||
      (phone && (!/^\+?[\d ()-]{7,23}$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, ''))))) return null;
  const group = zones.find(([name]) => name === zone);
  const location = districts.find(row => row.name === district);
  if ((zone && !group) || (district && (!location || (group && !group[1].includes(location.id))))) return null;
  return { zone, district, area: area.trim(), showInPublicDirectory, phone, email };
}

function publicContact(profile, settings) {
  if (profile?.status !== 'approved' || profile.blocked || !profile.tnv_id || !profile.appointment_title ||
      settings?.showInPublicDirectory !== true) return [];
  const contact = validateContact(settings);
  if (!contact) return [];
  const { zone, district, area, phone, email } = contact;
  return [{ name: profile.full_name, role: profile.appointment_title, wing: profile.wing_name || '', zone, district, area, phone, email }];
}

module.exports = { validateContact, publicContact };

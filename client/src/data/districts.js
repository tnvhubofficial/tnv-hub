import registration from './registrationOptions.json';

const PLACEHOLDERS = {
  coordinatorName: 'Coordinator',
  coordinatorContact: '1234567890',
  activities: 'Details to be updated',
  description: 'Information coming soon'
};

const EMPTY_FIELDS = {
  name: 'District information coming soon',
  zone: 'Zone information coming soon',
  ...PLACEHOLDERS
};

export const DISTRICT_PLACEHOLDERS = PLACEHOLDERS;

const byId = new Map(registration.districts.map(d => [d.id, d.name]));
/** @type {Array<[string, number[]]>} */
const zoneDistrictIds = [
  ['North Zone', [3, 2, 10, 33, 37, 5, 39, 22, 36, 34, 9, 31, 40]],
  ['Central Zone', [26, 29, 16, 1, 20, 15, 35, 19, 12]],
  ['West Zone', [4, 8, 23, 17, 6, 13, 32, 18]],
  ['South Zone', [30, 28, 11, 38, 14, 7, 25, 27, 21, 24]]
];
export const ZONES = zoneDistrictIds.map(([name, ids]) => ({ name, districts: ids.map(id => byId.get(id)) }));

export const DISTRICTS = ZONES.flatMap(zone =>
  zone.districts.map(name => ({ ...PLACEHOLDERS, name, zone: zone.name }))
);

const aliases = {
  Sivaganga: ['Sivagangai'], Thoothukudi: ['Tuticorin'], Puducherry: ['Pondicherry'], Viluppuram: ['Villupuram'],
  Tiruvallur: ['Thiruvallur'], Tiruppur: ['Tirupur'], 'The Nilgiris': ['Nilagiris', 'Nilgiris'],
  Kancheepuram: ['Kanchipuram'], Tirupattur: ['Tirupathur'], Kanniyakumari: ['Kanyakumari'],
  Thiruvarur: ['Tiruvarur'], Tiruchirappalli: ['Trichy']
};
const namesFor = name => [name, ...(aliases[name] || [])].map(districtSlug);
export const matchesDistrict = (name, query) => namesFor(name).some(s => s.includes(districtSlug(query)));

export function profileDistrict(profile) {
  return getDistrictBySlug(byId.get(Number(profile.district_id))) ||
    getDistrictBySlug(profile.district_name) || getDistrictBySlug(profile.volunteering_district) ||
    getDistrictBySlug(profile.district);
}

export function districtSlug(name) {
  return String(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const districtIndex = new Map(DISTRICTS.flatMap(d => namesFor(d.name).map(key => [key, d])));

export function getDistrictBySlug(slug) {
  return slug ? districtIndex.get(districtSlug(slug)) || null : null;
}

export function getDistrictPlaceholderFields(district) {
  return Object.entries(EMPTY_FIELDS)
    .filter(([field, placeholder]) => district[field] === placeholder)
    .map(([field]) => field);
}

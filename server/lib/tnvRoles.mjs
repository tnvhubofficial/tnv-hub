import bands from '../data/designations.json' with { type: 'json' };

export const WINGS = [
  'Youth Wing',
  'Women Wing',
  'Students Wing',
  'Social Action Wing'
];

// tnv-selection-next bee453a, lib/data/roles.ts. Manual titles never change score bands.
export const recommendedRole = score => bands.find(band => score >= band.min).label;
const grouped = {
  District: ['District Manager', 'Department Manager', ...bands.slice(0, 3).map(b => b.label)],
  'Constituency, taluka and village': bands.slice(3, 6).map(b => b.label),
  Volunteer: [bands[6].label]
};
export const roleGroups = Object.fromEntries(Object.entries(grouped).map(([group, labels]) =>
  [group, [...new Set(labels.flatMap(label => [label, ...label.split(' / ')]))]]));
export const appointmentRoles = Object.values(roleGroups).flat();
export const memberTitle = profile => profile.appointment_title ||
  (appointmentRoles.includes(profile.role) ? profile.role : profile.preferred_designation || profile.role || 'Volunteer');

import { ZONES } from './districts.js';

export interface MandatoryGroup {
  title: string;
  description: string;
  badge: string;
  url: string;
  action: string;
}
export interface InitiativeGroup extends Omit<MandatoryGroup, 'badge' | 'action' | 'url'> {
  badge?: string;
  action?: string;
  url?: string;
}
export interface ZonalCommunity {
  name: string;
  districts: string[];
  url: string;
  qr: string;
}

export const welcome: MandatoryGroup = {
  title: 'Welcome to Tamil Nadu Volunteers', badge: 'MANDATORY',
  description: 'Every registered Tamil Nadu Volunteer must join this central welcome group for onboarding announcements and statewide coordination.',
  url: 'https://chat.whatsapp.com/Ewc1Vm7EjP9JguMKFsIBPR', action: 'Join Mandatory Group'
};
export const broadcasts: MandatoryGroup[] = [welcome, {
  title: 'Tamil Nadu Volunteers — Official WhatsApp Channel', badge: 'OFFICIAL CHANNEL',
  description: 'Follow our official broadcast channel for real-time statewide announcements, relief alerts, and event updates.',
  url: 'https://whatsapp.com/channel/0029Vb6xNqc5a245Pde1zu2T', action: 'Follow Channel'
}];

const invites: Record<string, string> = {
  'North Zone': 'F4uh1S4pHFv5QzuZ0icPqd',
  'Central Zone': 'CYVe64VZDKs0JwOL9OlvZ5',
  'West Zone': 'ByZTrBHO4mgEavIbooFBF2',
  'South Zone': 'CFSDW6Ms8L38iOFE74x4jw'
};
export const communities: ZonalCommunity[] = ZONES.map(zone => ({
  ...zone,
  url: 'https://chat.whatsapp.com/' + invites[zone.name],
  qr: '/assets/qr/' + zone.name.toLowerCase().replace(' ', '-') + '-qr.jpg'
}));

export const initiatives: InitiativeGroup[] = [{
  title: 'Panai Plantation Announcement Group (Udhavi Panai)', badge: 'ACTIVE INITIATIVE',
  description: "Dedicated announcement and coordination group for Tamil Nadu Volunteers' Panai (Palmyra) Plantation Mission.",
  url: 'https://udhavi.app/panai/whatsapp/', action: 'Join Panai Group'
}, {
  title: 'More Initiative & Wing Groups Coming Soon',
  description: 'Additional project-specific WhatsApp groups (including Disaster Relief, Education, Environmental Drives, and Special Wings) will be added here in upcoming days. Check back regularly to join initiatives that match your interest.'
}];

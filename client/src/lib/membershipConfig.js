// Shared settings for TNV 365 and the 80G compliance gate.

export const ENABLE_80G_TAX_BENEFIT =
  String(import.meta.env?.VITE_ENABLE_80G_TAX_BENEFIT || '').toLowerCase() === 'true';

export const ENABLE_TNV_365_BANNER =
  String(import.meta.env?.VITE_ENABLE_TNV_365_BANNER || 'true').toLowerCase() !== 'false';

export const SUPPORTING_MEMBERSHIP_PLAN = {
  id: 'tnv_365',
  title: 'Annual Supporting Membership',
  campaign: 'TNV 365',
  amountInr: 365,
  currency: 'INR',
  label: 'Annual Supporting Membership Contribution'
};

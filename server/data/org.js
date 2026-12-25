// The trust's tax and bank details, printed on receipts and shown on verification
// pages. One place for them, so receipts, emails and pages always agree.
//
// Set them in the environment (Vercel → Settings → Environment Variables) to change
// them without a code change. The defaults are the values the portal used before.
const env = process.env;

module.exports = {
  TRUST_NAME: env.ORG_TRUST_NAME || 'TAMILNADU VOLUNTEERS TRUST',
  TRUST_PAN: env.ORG_TRUST_PAN || 'AAETT5126E',
  UPI_VPA: env.ORG_UPI_VPA || '9791126662.1@hdfc',
  BANK: env.ORG_BANK || 'HDFC Bank, CIT Nagar, Chennai',
  WEBSITE: env.ORG_WEBSITE || 'www.tamilnaduvolunteers.org'
};

import { downloadCsv } from './donations/ui.jsx';

export function exportReceipts(rows) {
  downloadCsv('TNV_receipts.csv',
    ['Name', 'PAN', 'Address', 'Bank Name', 'Branch Name', 'Amount', 'Transaction ID', 'Receipt No', 'Date'],
    rows.filter(d => d.taxDeductionRequested).map(d => [
      d.donor_name, d.pan_number, d.address, d.bank_name, d.branch_name, d.amount, d.utr, d.receipt_no,
      new Date(d.verified_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }).replaceAll('/', '-')
    ].map(value => /^\s*[=+@-]/.test(value) ? "'" + value : value)));
}

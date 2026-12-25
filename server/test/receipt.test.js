const assert = require('node:assert/strict');
const { receiptDetails, rupees } = require('../lib/receipt');
assert.equal(rupees(365), 'Three Hundred Sixty-Five Rupees Only');
assert.equal(rupees(1000), 'One Thousand Rupees Only');
assert.equal(rupees(12345678.05), 'One Crore Twenty-Three Lakh Forty-Five Thousand Six Hundred Seventy-Eight Rupees and Five Paise Only');
assert.equal(receiptDetails({ taxDeductionRequested: true, bank_name: '  ' }).taxDeductionRequested, false);
assert.equal(receiptDetails({ branch_name: 'Chennai' }).field, 'pan_number');
assert.equal(receiptDetails({ pan_number: 'abcde1234f', bank_name: 'Bank', branch_name: 'Chennai' }).taxDeductionRequested, true);

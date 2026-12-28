const assert = require('assert');

const BASE_URL = 'http://localhost:3000';

async function runTests() {
  console.log('=== VERIFYING QUESTION BANK & PAST FIELD WORK ENHANCEMENTS ===\n');

  // Step 1: Login as Master Admin
  console.log('1. Logging in as Master Admin...');
  const loginRes = await fetch(`${BASE_URL}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'masteradmin', password: 'AdminPassword2026!' })
  });
  const loginData = await loginRes.json();
  assert.strictEqual(loginRes.status, 200, 'Admin login must return 200');
  const token = loginData.session?.access_token;
  assert(token, 'Must receive access_token');
  console.log('   ✓ Logged in as masteradmin successfully.');

  // Step 2: Fetch all questions
  console.log('2. Fetching Question Bank...');
  const questRes = await fetch(`${BASE_URL}/api/admin/questions`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const questData = await questRes.json();
  assert.strictEqual(questRes.status, 200);
  const questions = questData.questions;
  assert(Array.isArray(questions) && questions.length > 0, 'Questions must be an array');
  console.log(`   ✓ Loaded ${questions.length} questions from question bank.`);

  assert.strictEqual(questions.filter(q=>q.active).length,16);
  for (const [method,path] of [['PATCH','/toggle-active'],['POST','/set-active'],['DELETE','?id=1']]) {
    const res=await fetch(BASE_URL+'/api/admin/questions'+path,{
      method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({id:1,active:false})
    });
    assert.strictEqual(res.status,409,'The standard rubric must stay intact');
  }

  // Step 8: Test Registration with past_field_work dropdown array
  console.log('8. Testing Volunteer Registration with past_field_work array...');
  const rand = Math.floor(100000 + Math.random() * 900000);
  const regRes = await fetch(`${BASE_URL}/api/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: 'Field Volunteer Test',
      phone: `9876${rand}`,
      email: `field_test_${rand}@example.com`,
      username: `fld_${rand}`,
      password: 'VolunteerPass123!',
      district_id: 3,
      dob: '1998-08-15',
      gender: 'Female',
      emergency_relationship: 'Friend', emergency_phone: '9123405678', blood_group: 'B+',
      id_consent: true, aadhaarNumber: '123456789012',
      aadhaar: '123456789012',
      pincode: '600028',
      past_field_work: [
        'Health, Hygiene & Sanitation',
        'Blood Donation Initiatives',
        'Disaster Response'
      ],
      previous_works: 'Active volunteer in cyclone relief and health camps across Chennai.'
    })
  });
  const regData = await regRes.json();
  assert.strictEqual(regRes.status, 201, 'Registration must return 201');
  assert(regData.profile, 'Profile must be returned');
  assert(Array.isArray(regData.profile.past_field_work), 'past_field_work must be an array');
  assert.strictEqual(regData.profile.past_field_work.length, 3, 'Must have 3 past field work items');
  assert(regData.profile.past_field_work.includes('Blood Donation Initiatives'));
  console.log('   ✓ Registered volunteer with past_field_work correctly persisted.');

  console.log('\n===============================================================');
  console.log('   ALL QUESTION BANK & PAST FIELD WORK TESTS PASSED 100%!');
  console.log('===============================================================\n');
}

runTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});

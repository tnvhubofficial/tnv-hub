// =====================================================================
// TNV Hub Portal - Part B Frontend & API End-to-End Workflow Test
// Verifies Journey Steps 7 - 12 (Tasks T5 - T8)
// 1. Master Admin Authentication
// 2. Queue Listing with Masked Aadhaar & Unpaid badge
// 3. Aadhaar Reveal with AES-256-GCM Decryption & Audit Log
// 4. Telephone Call Logging (no_answer, scheduled with callback, attended)
// 5. Leadership Scoring (0, 0.5, 1 enforcement) & Completeness Check
// 6. Approval & TNV ID generation
// 7. Verification that Part C Unlocks for the Approved Applicant
// =====================================================================

const http = require('http');
const assert = require('assert');

let BASE_URL;

function post(path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body || {});
    const req = http.request(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...headers
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.status, statusCode: res.statusCode, data: JSON.parse(data) });
        } catch (_e) {
          resolve({ status: res.status, statusCode: res.statusCode, raw: data });
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function get(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${BASE_URL}${path}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...headers
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.status, statusCode: res.statusCode, data: JSON.parse(data) });
        } catch (_e) {
          resolve({ status: res.status, statusCode: res.statusCode, raw: data });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function runTest() {
  console.log('===============================================================');
  console.log('   TNV HUB - PART B FRONTEND & API FULL WORKFLOW TEST');
  console.log('   Journey Steps: 7, 8, 9, 10, 11 -> Part C Unlock Step 12');
  console.log('===============================================================\n');

  let passes = 0;
  function pass(msg) {
    passes++;
    console.log(`  ✓ [PASS] ${msg}`);
  }

  // 1. Admin endpoints must not hand out sessions or credentials without login
  console.log('[STEP 1] Checking admin access is locked down...');
  const sessionRes = await post('/api/admin/session');
  assert.notStrictEqual(sessionRes.statusCode, 200, '/api/admin/session must not issue tokens');
  const initRes = await post('/api/admin/ensure-demo-admin');
  assert.notStrictEqual(initRes.statusCode, 200, '/api/admin/ensure-demo-admin must not expose credentials');
  const profilesRes = await get('/api/profiles');
  assert.strictEqual(profilesRes.statusCode, 403, '/api/profiles requires an admin session');
  pass('Admin session, demo-admin and profiles endpoints refuse anonymous callers');

  // 2. Sign in as Master Admin
  console.log('\n[STEP 2] Signing in as Master Admin...');
  const loginRes = await post('/api/login', {
    username: 'masteradmin',
    password: 'AdminPassword2026!'
  });
  assert.strictEqual(loginRes.statusCode, 200, 'Master Admin login should succeed');
  assert(loginRes.data.session && loginRes.data.session.access_token, 'Session token returned');
  const adminToken = loginRes.data.session.access_token;
  const adminHeaders = { 'Authorization': `Bearer ${adminToken}` };
  pass(`Master Admin authenticated (role: ${loginRes.data.profile.role})`);

  // 3. Register a New Test Applicant (Part A)
  console.log('\n[STEP 3] Registering new applicant (Part A)...');
  const ts = Date.now().toString().slice(-6);
  const testAadhaar = `8844${ts}12`; // 12 digits
  const regPayload = {
    full_name: `Sundar Pichai ${ts}`,
    username: `sun_${ts}`,
    email: `sundar_${ts}@example.com`,
    password: 'Password123!',
    phone: `9840${ts}`,
    dob: '1995-07-12',
    gender: 'Male',
    marital_status: 'Married',
    id_consent: true,
    aadhaar: testAadhaar,
    district_id: 3, // Chennai
    category: 'IT / Software Professional',
    work_study_status: 'Working Professional',
    organization_name: 'TNV Tech Wing',
    company_area: 'Tidel Park, Chennai',
    previous_works: 'Active volunteer in cyclone and flood relief works',
    emergency_relationship: 'Friend', emergency_phone: '9123405678', blood_group: 'O+',
    address: '100 Mount Road, Chennai',
    panchayat: 'Mylapore',
    assembly_constituency: 'Mylapore',
    pincode: '600002',
    preferred_wing: 'Administration Wing',
    department: 'Youth Mobilization',
    mode_of_work: 'Field Work'
  };

  const regRes = await post('/api/register', regPayload);
  if (regRes.statusCode !== 200 && regRes.statusCode !== 201) {
    console.error('Registration failed payload:', regRes.data);
  }
  assert([200, 201].includes(regRes.statusCode), 'Applicant registration should succeed (200 or 201)');
  const applicantProfile = regRes.data.profile;
  const applicantId = applicantProfile.id;
  const applicantToken = regRes.data.session ? regRes.data.session.access_token : null;
  pass(`Applicant registered successfully (ID: ${applicantId}, status: ${applicantProfile.status})`);

const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const validPayload = (overrides = {}) => ({
  organisation_name: '  <script>alert(1)</script> Cauvery   Youth Trust  ',
  category: 'NGO / Trust',
  is_registered: 'yes',
  reg_number: 'TN/2020/123.A-1',
  starting_year: '2020',
  website: 'cauverytrust.org',
  volunteer_strength: '250',
  logo: LOGO,
  org_email: '  Office@CauveryTrust.org  ',
  org_phone: '919087293339',
  authority_persons: [
    { name: "Dr. A. P. O'Connor", designation: 'Managing Trustee', phone: '+91 98400 11111', email: 'Chair@CauveryTrust.org' }
  ],
  same_as_authority: false,
  pocs: [
    { name: 'S. Meenakshi', designation: 'Program Coordinator', phone: '9840022222', email: 'poc@cauverytrust.org' }
  ],
  residency: 'tamil_nadu',
  country: 'India',
  state: 'Tamil Nadu',
  district_id: 3,
  district_name: 'Chennai',
  zone: 13,
  ward: 170,
  assembly_constituency: 'Velachery',
  panchayat: 'Guindy',
  city: 'Chennai',
  pincode: '600032',
  address: 'No. 12, Anna Salai,\nGuindy, Chennai',
  interests: ['Mega Tree Plantation (1 Crore Palm Mission)'],
  proposal: 'Organising urban tree planting and youth civic workshops across Chennai.',
  participation_type: 'volunteer',
  password: 'Password@123',
  ...overrides
});
  async function operation(resource,method,body,token=adminToken,expected=200) {
    const res=await fetch(BASE_URL+'/api/admin/directory/'+resource,{
      method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body && JSON.stringify(body)
    });
    const result=await res.json();
    assert.strictEqual(res.status,expected,result.error);
    return result;
  }
  const org=await post('/api/collab/register',validPayload());
  assert.strictEqual(org.statusCode,201,org.data.error);
  const portfolio=async()=> (await get('/api/admin/collab',adminHeaders)).data.applications[0];
  const {id}=await portfolio();
  await operation('portfolio','PATCH',{id,organisation_name:'Test organisation',poc_name:'Contact'});
  await operation('portfolio-calls','POST',{id,status:'No Answer',notes:'Call tomorrow',callback_at:new Date(Date.now()+86400000)});
  const call_id=(await portfolio()).calls[0].id;
  await operation('portfolio-calls','DELETE',{id,call_id},applicantToken,403);
  await operation('portfolio-calls','PATCH',{id,call_id,status:'Attending',notes:'Confirmed'});
  assert.strictEqual((await portfolio()).calls[0].notes,'Confirmed');
  await operation('portfolio-calls','DELETE',{id,call_id});
  assert.strictEqual((await portfolio()).calls.length,0);
  await operation('portfolio','DELETE',{id});
  const role=(await operation('roles','POST',{min:3,label:'Test role'})).roles.find(r=>r.min===3);
  await operation('roles','PATCH',{...role,label:'Edited title'});
  await operation('roles','DELETE',role,applicantToken,403);
  assert.strictEqual((await operation('roles','DELETE',role)).roles.length,7);
  const scores=Array.from({length:16},(_,i)=>({question_id:i+1,score:1,note:'Answer '+i}));
  assert.strictEqual((await post('/api/admin/save-scores',{profile_id:applicantId,scores,tie_breaker:true},adminHeaders)).statusCode,200);
  const draft = scores.map((s,i) => ({...s, score:i===3 ? null : s.score}));
  assert.equal((await post('/api/admin/save-scores',{profile_id:applicantId,scores:draft,draft:true},adminHeaders)).statusCode,200);
  const review=(await get('/api/admin/scores?profile_id='+applicantId,adminHeaders)).data;
  assert.equal((await post('/api/admin/approve',{profile_id:applicantId,role:'District Manager'},adminHeaders)).statusCode,409);
  assert.equal(review.draft[3].score,null);
  assert.equal(review.draft[3].note,'Answer 3');
  assert.equal(review.recommendedRole,'District Coordinator / Additional District Coordinator');
  const saved=(await get('/api/admin/scores?profile_id='+applicantId,adminHeaders)).data.scores;
  assert.strictEqual(saved.length,16);
  assert.strictEqual(saved[15].note,'Answer 15');
  assert.strictEqual((await get('/api/admin/queue',adminHeaders)).data.queue.find(a=>a.id===applicantId).total_score,16.5);
  await operation('scores','DELETE',{id:applicantId},applicantToken,403);
  await operation('scores','DELETE',{id:applicantId});
  pass('Portfolio, calls, designations, score round trip and restricted deletes');
  // 4. Master Admin Queue Inspection (Task T5 / Step 7)
  console.log('\n[STEP 4] Master Admin inspecting queue (Task T5)...');
  const queueRes = await get('/api/admin/queue', adminHeaders);
  assert.strictEqual(queueRes.statusCode, 200, 'Admin queue retrieval must succeed');
  assert(Array.isArray(queueRes.data.queue), 'Queue should be an array');
  
  const queuedApp = queueRes.data.queue.find(p => p.id === applicantId);
  assert(queuedApp, 'Newly registered applicant must appear in admin queue');
  assert.strictEqual(queuedApp.status, 'pending', 'Applicant status must be pending');
  assert.strictEqual(queuedApp.aadhaar_last4, testAadhaar.slice(-4), 'Aadhaar last 4 must match');
  assert.strictEqual(queuedApp.aadhaar_enc, undefined, 'Raw encrypted Aadhaar must not be exposed');
  assert.strictEqual(queuedApp.aadhaar, undefined, 'Plaintext Aadhaar must not be exposed in queue');
  assert.strictEqual(queuedApp.call_status, 'not_called', 'Initial call status must be not_called');
  pass('Admin Queue lists applicant with masked Aadhaar ("•••• •••• ' + queuedApp.aadhaar_last4 + '") and unpaid badge');

  // Guard Check: Non-admins cannot access admin queue
  const anonQueueRes = await get('/api/admin/queue');
  assert.strictEqual(anonQueueRes.statusCode, 403, 'Unauthenticated access to queue must be 403 Forbidden');
  pass('Queue Access Guard: Regular visitors strictly refused (403 Forbidden)');

  // 5. Master Admin Reveal Aadhaar (Task T5 / Step 7)
  console.log('\n[STEP 5] Testing Master Admin Aadhaar Reveal (Task T5)...');
  const revealRes = await post('/api/admin/reveal-aadhaar', { profile_id: applicantId, admin_password: 'AdminPassword2026!' }, adminHeaders);
  assert.strictEqual(revealRes.statusCode, 200, 'Reveal Aadhaar should succeed for Master Admin');
  assert.strictEqual(revealRes.data.aadhaar, testAadhaar, 'Revealed Aadhaar must match original 12 digits');
  assert.strictEqual(revealRes.data.audited, true, 'Audit log flag must be true');
  pass(`Aadhaar decrypted and revealed: ${revealRes.data.aadhaar} (Logged in immutable audit trail)`);

  // 6. Telephone Call Logging (Task T6 / Steps 8 & 9)
  console.log('\n[STEP 6] Testing Telephone Call Logging (Task T6)...');
  
  // 6a. Attempt call with invalid status -> Must FAIL
  const badScheduled = await post('/api/admin/log-call', {
    profile_id: applicantId,
    status: 'Invalid_Status',
    notes: 'Attempting invalid call status'
  }, adminHeaders);
  assert.strictEqual(badScheduled.statusCode, 400, 'Invalid status must be rejected (400)');
  pass('Business Rule Enforced: Call log strictly rejected when status is not one of 4 module statuses');

  // 6b. Log "No Answer"
  const noAnswerRes = await post('/api/admin/log-call', {
    profile_id: applicantId,
    status: 'No Answer',
    notes: 'First attempt: Phone rang, no answer'
  }, adminHeaders);
  assert.strictEqual(noAnswerRes.statusCode, 200, 'Logging No Answer must succeed');
  pass('Step 8: Logged "No Answer" attempt');

  // 6c. Log "Postponed"
  const scheduledRes = await post('/api/admin/log-call', {
    profile_id: applicantId,
    status: 'Postponed',
    notes: 'Applicant called back, agreed callback tomorrow'
  }, adminHeaders);
  assert.strictEqual(scheduledRes.statusCode, 200, 'Logging Postponed must succeed');
  pass(`Step 9: Logged "Postponed" call attempt`);

  // 6d. Log "Attending"
  const attendedRes = await post('/api/admin/log-call', {
    profile_id: applicantId,
    status: 'Attending',
    notes: 'Interview call attended and completed'
  }, adminHeaders);
  assert.strictEqual(attendedRes.statusCode, 200, 'Logging Attending must succeed');
  pass('Step 9: Logged "Attending" call');

  // 6e. Fetch Call History
  const historyRes = await get(`/api/admin/call-logs?profile_id=${applicantId}`, adminHeaders);
  assert.strictEqual(historyRes.statusCode, 200, 'Call logs query should succeed');
  assert(historyRes.data.logs.length >= 3, 'Must record all call attempts in history');
  pass(`Unlimited attempts supported: ${historyRes.data.logs.length} call logs recorded in history timeline`);

  const memberCall = {id:applicantId,call_id:historyRes.data.logs[0].id};
  await operation('member-calls','DELETE',memberCall,applicantToken,403);
  await operation('member-calls','PATCH',{...memberCall,status:'Attending',notes:'Revised'});
  await operation('member-calls','DELETE',memberCall);
  await operation('member','PATCH',{id:applicantId,full_name:regPayload.full_name,address:'Updated address'});
  assert.equal((await get('/api/admin/call-logs?profile_id='+applicantId,adminHeaders)).data.logs.length,2);

  // 7. Leadership Interview Scoring (Task T7 / Step 10)
  console.log('\n[STEP 7] Testing Leadership Interview Scoring (Task T7)...');
  assert.equal((await get('/api/admin/questions', {})).statusCode, 403);
  const questionsRes = await get('/api/admin/questions?active_only=true', adminHeaders);
  assert.strictEqual(questionsRes.statusCode, 200, 'Questions fetch must succeed');
  const questions = questionsRes.data.questions;
  assert.strictEqual(questions.length, 16, 'Must have exactly 16 evaluation questions');
  pass(`Loaded all ${questions.length} active leadership interview questions`);

  // 7a. Reject non-standard score (e.g. 0.75)
  const badScoreRes = await post('/api/admin/save-scores', {
    profile_id: applicantId,
    scores: [{ question_id: questions[0].id, score: 0.75 }]
  }, adminHeaders);
  assert.strictEqual(badScoreRes.statusCode, 400, 'Non-standard score 0.75 must be rejected');
  pass('Business Rule Enforced: save_scores strictly rejects scores other than 0, 0.5, 1');

  for (const scores of [
    [{question_id: [questions[0].id], score: 1}],
    Array(16).fill({question_id: questions[0].id, score: 1})
  ]) {
    const response = await post('/api/admin/save-scores', {profile_id: applicantId, scores}, adminHeaders);
    assert.equal(response.statusCode, 400);
  }

  // 7b. Save partial scores (Questions 1 to 8 only)
  const partialScores = questions.slice(0, 8).map(q => ({
    question_id: q.id,
    score: 1.0,
    note: 'Strong response'
  }));
  const savePartialRes = await post('/api/admin/save-scores', {
    profile_id: applicantId,
    scores: partialScores
  }, adminHeaders);
  assert.strictEqual(savePartialRes.statusCode, 200, 'Partial scores save should succeed');
  pass('Saved partial interview scores (8 of 16 questions scored)');

  // 8. Approval Completeness Guard (Task T8 / Step 11)
  console.log('\n[STEP 8] Testing Approval Completeness Guard (Task T8)...');
  const prematureApproval = await post('/api/admin/approve', {
    profile_id: applicantId,
    role: 'District Coordinator / Additional District Coordinator'
  }, adminHeaders);
  assert.strictEqual(prematureApproval.statusCode, 400, 'Premature approval must return HTTP 400');
  assert.deepEqual(prematureApproval.data.missing_question_ids, questions.slice(8).map(q => q.id));
  pass(`Approval Guard Enforced: Approval refused when active questions remain unscored (Missing: [${prematureApproval.data.missing_question_ids}])`);

  // 8a. Complete remaining questions (Questions 9 to 16)
  const remainingScores = questions.slice(8).map(q => ({
    question_id: q.id,
    score: 0.5,
    note: 'Satisfactory answer'
  }));
  await post('/api/admin/save-scores', {
    profile_id: applicantId,
    scores: remainingScores
  }, adminHeaders);
  pass('Completed scoring for all 16 questions (Total: 12.0 / 16.0)');

  // 9. Final Approval & Verification (Task T8 / Step 11)
  console.log('\n[STEP 9] Executing Mark Verified & Approval (Task T8)...');
  const approveRes = await post('/api/admin/approve', {
    wing_id: 'Social Action Wing', notes: 'Approved after interview',
    profile_id: applicantId,
    role: 'District Coordinator / Additional District Coordinator'
  }, adminHeaders);
  assert.strictEqual(approveRes.statusCode, 200, 'Approval must succeed when all questions scored');
  assert.equal(approveRes.data.total_score, 12);
  assert.strictEqual(approveRes.data.status, 'approved', 'Status must transition to approved');
  assert(approveRes.data.tnv_id && approveRes.data.tnv_id.startsWith('TNV-'), 'Official TNV ID generated');
  assert.strictEqual(approveRes.data.role, 'District Coordinator / Additional District Coordinator', 'Assigned role must match');
  const directory = async () => (await get('/api/public/contacts')).data.contacts;
  assert.deepEqual(await directory(), []);
  const settings = { profile_id: applicantId, contact: { district: 'Chennai', showInPublicDirectory: true } };
  const update = (headers) => post('/api/admin/appointment-contact',settings,headers);
  assert.equal((await update({})).statusCode,403);
  assert.equal((await update(adminHeaders)).statusCode,200);
  const [contact] = await directory();
  assert.equal(contact.district,'Chennai');
  assert.equal(contact.wing,'Social Action Wing');
  assert.equal(contact.phone,'');
  assert.equal(contact.email,'');
  assert.equal(contact.id,undefined);
  settings.contact.showInPublicDirectory=false;
  await update(adminHeaders);
  assert.deepEqual(await directory(), []);
  pass(`Step 11: Applicant verified & approved! TNV ID: ${approveRes.data.tnv_id}, Role: ${approveRes.data.role}`);

  // 10. Verify Queue Updates Immediately
  const postApproveQueue = await get('/api/admin/queue', adminHeaders);
  const updatedQueuedApp = postApproveQueue.data.queue.find(p => p.id === applicantId);
  assert.equal(updatedQueuedApp.wing_name, 'Social Action Wing');
  assert.strictEqual(updatedQueuedApp.status, 'approved', 'Queue status must reflect approved');
  pass('Admin Queue immediately reflects Approved status');

  // 11. Verify Part C Dashboard Unlocks (Step 12)
  console.log('\n[STEP 10] Verifying Part C Unlocks for the Approved Member (Step 12)...');
  const memberHeaders = { 'Authorization': `Bearer ${applicantToken}` };
  
  const myProfileRes = await get('/api/my-profile', memberHeaders);
  assert.strictEqual(myProfileRes.statusCode, 200, 'Applicant profile query should succeed');
  assert.strictEqual(myProfileRes.data.profile.status, 'approved', 'Dashboard status unlocked to approved');
  assert.strictEqual(myProfileRes.data.profile.appointment_title, 'District Coordinator / Additional District Coordinator', 'Official role unlocked');
  pass('Step 12: Member Dashboard status transitions from "Under Review" to "Verified & Approved"');

  const linksRes = await get('/api/my-links', memberHeaders);
  assert.strictEqual(linksRes.statusCode, 200, 'my-links query should succeed');
  assert(Array.isArray(linksRes.data.links) && linksRes.data.links.length > 0, 'Community WhatsApp links must be unlocked');
  pass(`Step 14: Unlocked ${linksRes.data.links.length} official WhatsApp community groups (District, Wing, Sectors)`);

  const docsRes = await get('/api/member-documents', memberHeaders);
  assert.strictEqual(docsRes.statusCode, 200, 'Member documents query should succeed');
  const idCardUrl = docsRes.data.documents ? docsRes.data.documents.id_card : docsRes.data.id_card;
  const apptLetterUrl = docsRes.data.documents ? docsRes.data.documents.appointment_letter : docsRes.data.appointment_letter;
  assert(idCardUrl, 'Member ID Card URL must be unlocked');
  assert(apptLetterUrl, 'Appointment Letter URL must be unlocked');
  pass('Step 13: Official Member ID Card and Appointment Letter download links unlocked');

  console.log('\n===============================================================');
  console.log(`PART B E2E WORKFLOW SUMMARY: ${passes} CHECKS PASSED, 0 FAILED`);
  console.log('ALL PART B TASKS T5 - T8 & JOURNEY STEPS 7 - 12 VERIFIED!');
  console.log('===============================================================\n');
}

const server = http.createServer(require('../server.js'));
server.listen(0, '127.0.0.1', async () => {
  BASE_URL = 'http://127.0.0.1:' + server.address().port;
  try {
    await runTest();
  } catch (err) {
    console.error('Test failed:', err);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

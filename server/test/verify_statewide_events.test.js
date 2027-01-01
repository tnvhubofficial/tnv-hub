const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('events');
const serverApp = require('../server.js');
const { validateEventCreateOrUpdate } = require('../lib/eventValidation.js');

function mockRequest(method, urlPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = urlPath;
    req.headers = {
      host: 'localhost:3000',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers
    };

    let statusCode = 200;
    const resHeaders = {};
    let responseData = '';

    const res = {
      writeHead(code, h) {
        statusCode = code;
        if (h) {
          Object.entries(h).forEach(([k, v]) => {
            resHeaders[String(k).toLowerCase()] = v;
          });
        }
      },
      setHeader(name, val) {
        resHeaders[name.toLowerCase()] = val;
      },
      end(chunk) {
        if (chunk) {
          responseData += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
        }
        let parsed;
        try {
          parsed = JSON.parse(responseData);
        } catch (_e) {
          parsed = responseData;
        }
        resolve({ status: statusCode, data: parsed, headers: resHeaders });
      }
    };

    try {
      serverApp(req, res);
      setImmediate(() => {
        if (body) {
          req.emit('data', Buffer.from(JSON.stringify(body)));
        }
        req.emit('end');
      });
    } catch (err) {
      reject(err);
    }
  });
}

test('validateEventCreateOrUpdate enforces district vs statewide rules', () => {
  // District-wise default requires 2 organisers
  const badDistrict = validateEventCreateOrUpdate({
    event_scope: 'district',
    title: 'Chennai Drive',
    district: 'Chennai',
    venue: 'Marina Beach',
    description: 'Clean up drive across Marina Beach.',
    start_date: '2099-05-01',
    organisers: [{ name: 'Lead One', phone: '9840111111' }]
  });
  assert.equal(badDistrict.ok, false);
  assert.equal(badDistrict.field, 'organisers');

  // Statewide requires >= 1 district_configs
  const emptyState = validateEventCreateOrUpdate({
    event_scope: 'statewide',
    title: 'TN Green Drive',
    description: 'State-wide plantation across districts.',
    start_date: '2099-05-01',
    district_configs: []
  });
  assert.equal(emptyState.ok, false);
  assert.equal(emptyState.field, 'district_configs');

  // Statewide rejects duplicate (district, venue) pair
  const dupState = validateEventCreateOrUpdate({
    event_scope: 'statewide',
    title: 'TN Green Drive',
    description: 'State-wide plantation across districts.',
    start_date: '2099-05-01',
    district_configs: [
      {
        district: 'Chennai',
        venue: 'Marina Beach',
        organisers: [{ name: 'Org One', phone: '9840111111' }]
      },
      {
        district: 'Chennai',
        venue: 'Marina Beach',
        organisers: [{ name: 'Org Two', phone: '9840111112' }]
      }
    ]
  });
  assert.equal(dupState.ok, false);
  assert.equal(dupState.field, 'district_configs.1.venue');

  // Statewide allows same district with DIFFERENT venues and same organiser
  const multiVenueSameDist = validateEventCreateOrUpdate({
    event_scope: 'statewide',
    title: 'TN Green Drive',
    description: 'State-wide plantation across districts.',
    start_date: '2099-05-01',
    district_configs: [
      {
        district: 'Chennai',
        venue: 'Marina Beach',
        organisers: [{ name: 'Org One', phone: '9840111111' }]
      },
      {
        district: 'Chennai',
        venue: 'Besant Nagar',
        organisers: [{ name: 'Org One', phone: '9840111111' }]
      }
    ]
  });
  assert.equal(multiVenueSameDist.ok, true);

  // Statewide succeeds with 1 district and 1 organiser
  const goodState = validateEventCreateOrUpdate({
    event_scope: 'statewide',
    title: 'TN Green Drive',
    description: 'State-wide plantation across districts.',
    start_date: '2099-05-01',
    district_configs: [
      {
        district: 'Chennai',
        venue: 'Marina Beach',
        organisers: [{ name: 'Org One', phone: '9840111111', email: 'org1@example.com' }]
      }
    ]
  });
  assert.equal(goodState.ok, true);
});

test('State-wide event lifecycle, district filtering, registration restriction, and organiser scoping', async () => {
  // 1. Login Master Admin
  const adminLogin = await mockRequest('POST', '/api/login', {
    username: 'masteradmin',
    password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.session?.access_token || adminLogin.data.token;
  assert.ok(adminToken);

  // 2. Register & approve Volunteer A (Chennai Organiser)
  const volUsername = 'chennai_org_' + Math.floor(1000 + Math.random() * 9000);
  const regVolA = await mockRequest('POST', '/api/register', {
    full_name: 'Chennai Organiser',
    username: volUsername,
    email: `${volUsername}@example.com`,
    password: 'Password123!',
    phone: '9840200001',
    id_consent: true,
    aadhaar: '123412341234',
    district_id: 3,
    district_name: 'Chennai',
    company_area: 'Adyar, Chennai',
    wing_name: 'Operations Wing',
    wing_to_join: 'Youth Wing - Environmental & Tree Plantation',
    preferred_designation: 'Active Volunteer',
    previous_experience: 'None',
    emergency_relationship: 'Parent',
    emergency_phone: '9840999999',
    dob: '1998-05-15',
    blood_group: 'O+'
  });
  assert.equal(regVolA.status, 201, JSON.stringify(regVolA.data));
  const volA = regVolA.data.user;

  const scoreRes = await mockRequest(
    'POST',
    '/api/admin/save-scores',
    {
      profile_id: volA.id,
      scores: Array.from({ length: 16 }, (_, i) => ({ question_id: i + 1, score: 1 }))
    },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(scoreRes.status, 200, JSON.stringify(scoreRes.data));

  const approveVolA = await mockRequest(
    'POST',
    '/api/admin/approve',
    { profile_id: volA.id, role: 'volunteer', wing_id: 1 },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(approveVolA.status, 200, JSON.stringify(approveVolA.data));

  const loginVolA = await mockRequest('POST', '/api/login', {
    username: volA.username,
    password: 'Password123!'
  });
  assert.equal(loginVolA.status, 200);
  const volAToken = loginVolA.data.session?.access_token || loginVolA.data.token;
  assert.ok(volAToken);

  // 3. Create State-wide event as Master Admin (Chennai -> Vol A, Madurai -> Org B)
  const createRes = await mockRequest(
    'POST',
    '/api/events',
    {
      event_scope: 'statewide',
      title: 'Statewide Plantation 2099',
      category: 'Palm seed plantation',
      department: 'Field Operations Department',
      description: 'Simultaneous plantation across Chennai and Madurai.',
      start_date: '2099-06-15',
      end_date: '2099-06-15',
      start_time: '08:00',
      end_time: '12:00',
      capacity: 100,
      status: 'Published',
      district_configs: [
        {
          district: 'Chennai',
          venue: 'Anna Nagar Tower Park',
          location_url: 'https://maps.google.com/?q=Chennai',
          organisers: [
            {
              name: volA.full_name || 'Chennai Organiser',
              designation: 'Lead Organiser',
              phone: '9840200001',
              email: volA.email || `${volUsername}@example.com`,
              user_id: volA.id
            }
          ]
        },
        {
          district: 'Chennai',
          venue: 'Adyar Signal',
          location_url: 'https://maps.google.com/?q=Adyar',
          organisers: [
            {
              name: 'Adyar Lead',
              designation: 'Lead Organiser',
              phone: '9840200003',
              email: 'adyar_lead@example.com'
            }
          ]
        },
        {
          district: 'Madurai',
          venue: 'Vaigai Riverbank',
          location_url: 'https://maps.google.com/?q=Madurai',
          organisers: [
            {
              name: 'Madurai Lead',
              designation: 'District Lead',
              phone: '9840200002',
              email: 'madurai_lead@example.com'
            }
          ]
        }
      ]
    },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(createRes.status, 201, JSON.stringify(createRes.data));
  const evtId = createRes.data.event.id;
  assert.equal(createRes.data.event.event_scope, 'statewide');
  assert.equal(createRes.data.event.district, 'Statewide');

  // 4. Volunteer A can also propose a state-wide event (Pending Approval)
  const propRes = await mockRequest(
    'POST',
    '/api/events',
    {
      event_scope: 'statewide',
      title: 'Volunteer Proposed Statewide Drive',
      category: 'Palm seed plantation',
      department: 'Field Operations Department',
      description: 'Proposed state-wide coastal drive.',
      start_date: '2099-07-01',
      end_date: '2099-07-01',
      start_time: '09:00',
      end_time: '13:00',
      district_configs: [
        {
          district: 'Chennai',
          venue: 'Elliot Beach',
          organisers: [{ name: volA.full_name || 'Chennai Organiser', phone: '9840200001', email: volA.email || `${volUsername}@example.com`, user_id: volA.id }]
        }
      ]
    },
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(propRes.status, 201);
  assert.equal(propRes.data.event.status, 'Pending Approval');

  // 5. District filtering: Chennai returns it, Coimbatore does not
  const listChennai = await mockRequest('GET', '/api/events?district=Chennai');
  assert.equal(listChennai.status, 200);
  assert.ok(listChennai.data.events.some(e => e.id === evtId));

  const listCoimbatore = await mockRequest('GET', '/api/events?district=Coimbatore');
  assert.equal(listCoimbatore.status, 200);
  assert.ok(!listCoimbatore.data.events.some(e => e.id === evtId));

  // 6. Registration district restriction
  const badReg = await mockRequest('POST', `/api/events/${evtId}/register-public`, {
    name: 'Coimbatore Citizen',
    email: 'cbe@example.com',
    phone: '9840300001',
    district: 'Coimbatore',
    category: 'Student'
  });
  assert.equal(badReg.status, 400);

  // Missing venue when district has 2 venues should fail
  const missingVenueReg = await mockRequest('POST', `/api/events/${evtId}/register-public`, {
    name: 'Chennai Citizen Missing Venue',
    email: 'chn_missing@example.com',
    phone: '9840300099',
    district: 'Chennai',
    category: 'Student'
  });
  assert.equal(missingVenueReg.status, 400);

  const regChennai = await mockRequest('POST', `/api/events/${evtId}/register-public`, {
    name: 'Chennai Citizen',
    email: 'chn_cit@example.com',
    phone: '9840300002',
    district: 'Chennai',
    venue: 'Adyar Signal',
    category: 'Student'
  });
  assert.equal(regChennai.status, 200);
  assert.equal(regChennai.data.registration.venue, 'Adyar Signal');
  const chennaiTicket = regChennai.data.attendees[0].ticket_id;

  // Madurai has 1 venue so it auto-defaults even without venue in body
  const regMadurai = await mockRequest('POST', `/api/events/${evtId}/register-public`, {
    name: 'Madurai Citizen',
    email: 'mdu_cit@example.com',
    phone: '9840300003',
    district: 'Madurai',
    category: 'Working'
  });
  assert.equal(regMadurai.status, 200);
  assert.equal(regMadurai.data.registration.venue, 'Vaigai Riverbank');
  const maduraiTicket = regMadurai.data.attendees[0].ticket_id;

  // 7. District Organiser A sees ONLY Chennai participants
  const partVolA = await mockRequest('GET', `/api/events/${evtId}/participants`, null, {
    authorization: `Bearer ${volAToken}`
  });
  assert.equal(partVolA.status, 200);
  assert.equal(partVolA.data.participants.length, 1);
  assert.equal(partVolA.data.participants[0].district, 'Chennai');

  // Master Admin sees all 2 participants
  const partAdmin = await mockRequest('GET', `/api/events/${evtId}/participants`, null, {
    authorization: `Bearer ${adminToken}`
  });
  assert.equal(partAdmin.status, 200);
  assert.equal(partAdmin.data.participants.length, 2);

  // 8. District Organiser A can check in Chennai ticket, gets 403 for Madurai ticket
  const checkinChennai = await mockRequest(
    'POST',
    `/api/events/${evtId}/checkin`,
    { ticket_id: chennaiTicket },
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(checkinChennai.status, 200);
  assert.equal(checkinChennai.data.ok, true);

  const checkinMadurai = await mockRequest(
    'POST',
    `/api/events/${evtId}/checkin`,
    { ticket_id: maduraiTicket },
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(checkinMadurai.status, 403);

  // 9. District Organiser A can edit Chennai venue/location_url, gets 403 for Madurai
  const editChennai = await mockRequest(
    'PUT',
    `/api/events/${evtId}`,
    {
      district_updates: [
        { district: 'Chennai', venue: 'Marina Beach Lighthouse', location_url: 'https://maps.google.com/?q=Marina' }
      ]
    },
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(editChennai.status, 200, JSON.stringify(editChennai.data));
  const updatedChennaiCfg = editChennai.data.event.district_configs.find(d => d.district === 'Chennai');
  assert.equal(updatedChennaiCfg.venue, 'Marina Beach Lighthouse');

  const editMadurai = await mockRequest(
    'PUT',
    `/api/events/${evtId}`,
    {
      district_updates: [{ district: 'Madurai', venue: 'Hacked Venue' }]
    },
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(editMadurai.status, 403);

  // 10. District Organiser A submits district report -> stored under district_reports['Chennai']
  const reportRes = await mockRequest(
    'POST',
    `/api/events/${evtId}/report`,
    { district: 'Chennai', overview: 'Chennai drive completed with 100 saplings.' },
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(reportRes.status, 200);

  const getReportRes = await mockRequest('GET', `/api/events/${evtId}/report`);
  assert.equal(getReportRes.status, 200);
  assert.equal(getReportRes.data.report, null);
  assert.equal(getReportRes.data.district_reports.Chennai.overview, 'Chennai drive completed with 100 saplings.');

  // 11. Master Admin Participant CRUD & Check-In/Check-Out Editing (only Master Admin)
  // Non-admin organiser must be denied (403) on all CRUD / attendance-edit endpoints
  const nonAdminAdd = await mockRequest(
    'POST',
    `/api/events/${evtId}/participants`,
    {
      name: 'Blocked User',
      email: 'blocked@example.com',
      phone: '9840400001',
      district: 'Chennai',
      venue: 'Adyar Signal',
      category: 'Student',
      send_email: false
    },
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(nonAdminAdd.status, 403);

  // Master Admin adds participant manually
  const adminAdd = await mockRequest(
    'POST',
    `/api/events/${evtId}/participants`,
    {
      name: 'Admin Added Participant',
      email: 'admin_added@example.com',
      phone: '9840400002',
      district: 'Chennai',
      venue: 'Marina Beach Lighthouse',
      category: 'Working',
      send_email: false
    },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(adminAdd.status, 201, JSON.stringify(adminAdd.data));
  const addedRegId = adminAdd.data.registration.id;
  const addedTicketId = adminAdd.data.registration.attendees[0].ticket_id;

  // Non-admin organiser cannot toggle attendance or edit or delete
  const nonAdminToggle = await mockRequest(
    'PATCH',
    `/api/events/${evtId}/participants/${addedRegId}/attendance`,
    { ticket_id: addedTicketId, checked_in: true },
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(nonAdminToggle.status, 403);

  // Master Admin toggles Check-In ON and Check-Out ON
  const toggleIn = await mockRequest(
    'PATCH',
    `/api/events/${evtId}/participants/${addedRegId}/attendance`,
    { ticket_id: addedTicketId, checked_in: true },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(toggleIn.status, 200);
  assert.equal(toggleIn.data.registration.attendees[0].checked_in, true);

  const toggleOut = await mockRequest(
    'PATCH',
    `/api/events/${evtId}/participants/${addedRegId}/attendance`,
    { ticket_id: addedTicketId, checked_out: true },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(toggleOut.status, 200);
  assert.equal(toggleOut.data.registration.attendees[0].checked_out, true);

  // Master Admin edits participant details & resets check-out
  const adminEdit = await mockRequest(
    'PUT',
    `/api/events/${evtId}/participants/${addedRegId}`,
    {
      name: 'Admin Edited Participant',
      phone: '9840400002',
      email: 'admin_added@example.com',
      district: 'Chennai',
      venue: 'Adyar Signal',
      category: 'Student',
      primary_checked_in: true,
      primary_checked_out: false,
      send_email: false
    },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(adminEdit.status, 200, JSON.stringify(adminEdit.data));
  assert.equal(adminEdit.data.registration.volunteer_name, 'Admin Edited Participant');
  assert.equal(adminEdit.data.registration.venue, 'Adyar Signal');
  assert.equal(adminEdit.data.registration.attendees[0].checked_in, true);
  assert.equal(adminEdit.data.registration.attendees[0].checked_out, false);

  // Non-admin organiser cannot delete participant
  const nonAdminDel = await mockRequest(
    'DELETE',
    `/api/events/${evtId}/participants/${addedRegId}`,
    null,
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(nonAdminDel.status, 403);

  // Master Admin deletes participant
  const adminDel = await mockRequest(
    'DELETE',
    `/api/events/${evtId}/participants/${addedRegId}`,
    null,
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(adminDel.status, 200);

  const afterDelList = await mockRequest('GET', `/api/events/${evtId}/participants`, null, {
    authorization: `Bearer ${adminToken}`
  });
  assert.equal(afterDelList.data.participants.some(p => p.id === addedRegId), false);

  // 12. Registration with separate attending_district vs native TN district
  const crossDistReg = await mockRequest('POST', `/api/events/${evtId}/register-public`, {
    name: 'Kanchipuram Resident',
    email: 'kpm_res@example.com',
    phone: '9840500001',
    district: 'Kanchipuram',
    attending_district: 'Chennai',
    venue: 'Adyar Signal',
    category: 'Student'
  });
  assert.equal(crossDistReg.status, 200, JSON.stringify(crossDistReg.data));
  assert.equal(crossDistReg.data.registration.district, 'Kanchipuram');
  assert.equal(crossDistReg.data.registration.attending_district, 'Chennai');

  // Chennai organiser still sees Kanchipuram resident attending Chennai
  const partVolAAfter = await mockRequest('GET', `/api/events/${evtId}/participants`, null, {
    authorization: `Bearer ${volAToken}`
  });
  assert.equal(partVolAAfter.data.participants.some(p => p.volunteer_email === 'kpm_res@example.com'), true);

  // 13. Past event does NOT auto-transition to Completed; stays Ongoing until Master Admin marks Completed
  const pastEvtRes = await mockRequest(
    'POST',
    '/api/events',
    {
      event_scope: 'district',
      title: 'Past Date Ongoing Check',
      category: 'Palm seed plantation',
      department: 'Field Operations Department',
      description: 'Testing that past end_date stays Ongoing until Master Admin completes it.',
      district: 'Chennai',
      venue: 'Marina Beach',
      start_date: '2020-01-01',
      end_date: '2020-01-01',
      start_time: '08:00',
      end_time: '12:00',
      status: 'Published',
      isEdit: true
    },
    { authorization: `Bearer ${adminToken}` }
  );
  // Note: create validation blocks past start_date unless status === 'Completed', so update an existing event's dates via PUT
  const pastUpd = await mockRequest(
    'PUT',
    `/api/events/${evtId}`,
    { start_date: '2020-01-01', end_date: '2020-01-01', status: 'Published' },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(pastUpd.status, 200);
  const fetchedPast = await mockRequest('GET', `/api/events/${evtId}`);
  assert.equal(fetchedPast.status, 200);
  assert.equal(fetchedPast.data.event.status, 'Ongoing');

  // Master Admin explicitly marks Completed
  const markComp = await mockRequest(
    'PATCH',
    `/api/events/${evtId}/status`,
    { status: 'Completed' },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(markComp.status, 200);
  const fetchedComp = await mockRequest('GET', `/api/events/${evtId}`);
  assert.equal(fetchedComp.data.event.status, 'Completed');

  // 14. Checkout requires Check-In, manual Open Checkout works even past end_date, and Bulk Check-In works
  // Re-open event to Ongoing
  await mockRequest('PATCH', `/api/events/${evtId}/status`, { status: 'Ongoing' }, { authorization: `Bearer ${adminToken}` });
  const toggleOpenRes = await mockRequest(
    'POST',
    `/api/events/${evtId}/checkout-toggle`,
    { open: true },
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(toggleOpenRes.status, 200);
  const afterToggleEvt = await mockRequest('GET', `/api/events/${evtId}`);
  assert.equal(afterToggleEvt.data.event.is_checkout_open, true);

  // Madurai ticket is NOT checked in yet -> checkout must fail with 403
  const unCheckedCheckout = await mockRequest('POST', `/api/events/${evtId}/checkout`, {
    ticket_id: maduraiTicket,
    rating: 5,
    feedback: 'Trying to checkout without check-in'
  });
  assert.equal(unCheckedCheckout.status, 403);

  // Non-admin cannot bulk check-in
  const nonAdminBulk = await mockRequest(
    'POST',
    `/api/events/${evtId}/participants/bulk-checkin`,
    {},
    { authorization: `Bearer ${volAToken}` }
  );
  assert.equal(nonAdminBulk.status, 403);

  // Master Admin bulk check-ins all pending participants
  const adminBulk = await mockRequest(
    'POST',
    `/api/events/${evtId}/participants/bulk-checkin`,
    {},
    { authorization: `Bearer ${adminToken}` }
  );
  assert.equal(adminBulk.status, 200);
  assert.ok(adminBulk.data.updated_count >= 1);

  // Now Madurai ticket IS checked in -> checkout succeeds!
  const checkedCheckout = await mockRequest('POST', `/api/events/${evtId}/checkout`, {
    ticket_id: maduraiTicket,
    rating: 5,
    feedback: 'Great event!'
  });
  assert.equal(checkedCheckout.status, 200, JSON.stringify(checkedCheckout.data));
  assert.equal(checkedCheckout.data.attendee.checked_out, true);
});

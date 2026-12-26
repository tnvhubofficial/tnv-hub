const crypto = require('node:crypto');
const { normalizeIndianMobile } = require('../lib/eventValidation');

const KEY = 'sync_polls';
const clean = value => typeof value === 'string' ? value.trim() : '';
const fail = (status, error) => ({ status, data: { error } });
const success = (data = {}, status = 200) => ({ status, data: { ok: true, ...data } });

function pollFields(input) {
  const title = clean(input.title);
  const description = clean(input.description);
  const options = Array.isArray(input.options) ? input.options.map(clean) : [];
  const feedback = input.feedback === true;
  const labels = options.map(value => value.toLowerCase());
  if (!title || title.length > 160 || description.length > 2000 ||
      options.length < 2 || options.length > 20 || new Set(labels).size !== labels.length ||
      options.some(option => !option || option.length > 120) || (feedback && labels.includes('others'))) return null;
  return { title, description, options, feedback, access: input.access === 'open' ? 'open' : 'registered' };
}

function handle(polls, { eventId, admin, method, id, action, body, user, secret }) {
  const registered = Boolean(user?.id && !user.blocked && !['ngo', 'master_admin', 'admin'].includes(user.role) && (user.tnv_id || user.status === 'approved'));
  const profile = registered ? user.id : null;
  if (method === 'GET' && !id) {
    const eventPolls = polls.filter(p => p.event_id === eventId);
    if (!admin) return success({ registered, polls: eventPolls.map(({ votes, ...poll }) => ({
      ...poll, voted: !!profile && votes.some(v => v.user_id === profile),
      commented: !!profile && votes.some(v => v.user_id === profile && v.comment)
    })) });
    return success({ polls: eventPolls.map(({ votes, ...poll }) => ({
      ...poll, responses: votes.map(({ name, user_id, option, comment, at }) => ({ name, user_id, option, comment, at }))
    })) });
  }
  if (admin && method === 'POST' && !id) {
    const fields = pollFields(body);
    if (!fields) return fail(400, 'Enter a title and 2–20 distinct options. Reserve “Others” for custom feedback.');
    const poll = { ...fields, event_id: eventId, id: crypto.randomUUID(), open: body.open === true, votes: [], revision: 1 };
    polls.unshift(poll);
    return success({ id: poll.id }, 201);
  }
  const poll = polls.find(p => p.event_id === eventId && p.id === id);
  if (!poll) return fail(404, 'Poll not found.');
  if (admin && method === 'PATCH' && !action) {
    if (poll.revision !== body.revision) return fail(409, 'Poll changed. Refresh and try again.');
    const fields = pollFields({ ...poll, ...body });
    if (!fields) return fail(400, 'Check the title and options. Options must be distinct.');
    if (poll.votes.length && (JSON.stringify(fields.options) !== JSON.stringify(poll.options) ||
        fields.feedback !== poll.feedback || fields.access !== poll.access)) {
      return fail(409, 'Options, feedback and access are locked after the first vote.');
    }
    Object.assign(poll, fields, { open: body.open ?? poll.open, revision: poll.revision + 1 });
    return success();
  }
  if (admin || method !== 'POST' || !['vote', 'feedback'].includes(action)) return fail(405, 'Invalid poll action.');
  if (!poll.open) return fail(409, 'This poll is closed.');
  if (poll.access === 'registered' && !profile) return fail(403, 'Sign in with an approved TNV volunteer account.');
  const comment = clean(body.comment);
  if (comment.length > 1500 || (comment && !poll.feedback)) return fail(400, 'Feedback is unavailable or too long.');
  if (action === 'feedback') {
    const vote = poll.votes.find(v => profile ? v.user_id === profile : !v.user_id && v.receipt === body.receipt);
    if (!vote || !comment) return fail(400, 'A valid vote and comment are required.');
    if (vote.comment) return fail(409, 'Feedback already received.');
    vote.comment = comment;
    return success();
  }
  if (poll.revision !== body.revision) return fail(409, 'Poll changed. Refresh to review the current options.');
  const option = body.option;
  if (option === 'Others' && poll.feedback) {
    if (!comment) return fail(400, 'Please describe your opinion.');
  } else if (!poll.options.includes(option)) return fail(400, 'Choose one of the available options.');

  const name = profile ? user.full_name || user.username : clean(body.name);
  const mobile = normalizeIndianMobile(profile ? user.phone : body.phone).normalized;
  if (!profile && (!mobile || !name || name.length > 100)) return fail(400, 'Enter your name and a valid Indian mobile number.');
  // Mobile and browser keys deter repeated guest submissions without exposing contact details.
  const key = value => value && crypto.createHmac('sha256', secret).update(id + ':' + value).digest('hex');
  const phoneKey = key(mobile);
  const browserKey = !profile && key(clean(body.browser).slice(0, 80));
  if (!profile && !browserKey) return fail(400, 'Missing guest session.');
  if (poll.votes.some(v => (profile && v.user_id === profile) || (phoneKey && v.phoneKey === phoneKey) ||
      (browserKey && v.browserKey === browserKey))) return fail(409, 'A vote has already been recorded.');
  const receipt = crypto.randomUUID();
  poll.votes.push({ user_id: profile, name, option, comment, phoneKey, browserKey, receipt, at: new Date().toISOString() });
  return success({ receipt }, 201);
}

module.exports = async function pollsRoute({ req, res, pathname, getEvent, getAuthUser, sendJson, readBody, storage, secret }) {
  const match = /^\/api\/(admin\/)?events\/([\w-]+)\/polls(?:\/([\w-]+)(?:\/(vote|feedback))?)?$/.exec(pathname);
  if (!match) return sendJson(res, 404, { error: 'Poll not found.' });
  const [, admin, eventId, id, action] = match;
  const method = req.method;
  const raw = method === 'GET' ? '' : await readBody(req);
  if (raw.length > 16000) return sendJson(res, 413, { error: 'Poll submission too large.' });
  let body;
  try { body = JSON.parse(raw || '{}'); } catch {}
  if (!body || typeof body !== 'object' || Array.isArray(body) || ('open' in body && typeof body.open !== 'boolean')) {
    return sendJson(res, 400, { error: 'Invalid poll submission.' });
  }
  const user = await getAuthUser(req);
  if (admin && !['master_admin', 'admin'].includes(user?.role)) return sendJson(res, 403, { error: 'Admin access required.' });
  if (!admin && method !== 'GET' && req.headers.authorization && !user) return sendJson(res, 401, { error: 'Session expired.' });
  const event = await getEvent(eventId);
  if (!event || (!admin && !event.visible)) return sendJson(res, 404, { error: 'Event not found.' });
  // Compare-and-swap serializes votes with each other and with closing/editing.
  // Recheck duplicates and the latest poll state on every write conflict.
  for (let attempt = 0; attempt < 4; attempt++) {
    const versions = new Map();
    const snapshot = await storage.getSupabaseSnapshot(KEY, { strict: true, bypassCache: true, versions });
    // Cold Supabase reads unwrap { items }, while a local or warm cache can
    // still return the wrapper. Never replace an unexpected snapshot with [].
    const polls = snapshot == null ? [] : Array.isArray(snapshot) ? snapshot : snapshot.items;
    if (!Array.isArray(polls)) return sendJson(res, 503, { error: 'Poll data unavailable.' });
    const result = handle(polls, { eventId, admin, method, id, action, body, user, secret });
    if (method === 'GET' || !result.data.ok || await storage.saveSupabaseSnapshot(KEY, { items: polls }, versions)) {
      return sendJson(res, result.status, result.data);
    }
  }
  return sendJson(res, 503, { error: 'Poll busy. Please retry.' });
};

const { randomUUID } = require('crypto');
const storage = require('../supabase_bridge');
const zones = {
  'North Zone': [3, 2, 10, 33, 37, 5, 39, 22, 36, 34, 9, 31, 40],
  'Central Zone': [26, 29, 16, 1, 20, 15, 35, 19, 12],
  'West Zone': [4, 8, 23, 17, 6, 13, 32, 18],
  'South Zone': [30, 28, 11, 38, 14, 7, 25, 27, 21, 24]
};

function assigned(task, user) {
  return task.assignees?.find(a => a.id === user.id);
}

function setAssignments(task, members, actor) {
  const previous = new Map(task.assignees?.map(a => [a.id, a]));
  const now = new Date().toISOString();
  task.assignees = members.map(member => {
    const old = previous.get(member.id);
    return { ...member, assigned_at: old?.assigned_at || now, assigned_by: old?.assigned_by || actor.id,
      viewedAt: old?.viewedAt || null, isSeen: Boolean(old?.viewedAt) };
  });
  const first = task.assignees[0];
  task.assignee_id = first?.id || null;
  task.assignee_name = first?.name || first?.full_name || null;
  task.assignee_email = first?.email || '';
  task.assignee_username = first?.username || '';
  task.assignee_district = first?.district || '';
  task.assignee_wing = first?.wing || '';
  if (members.some(a => !previous.has(a.id))) {
    task.seen_status = 'not_seen';
    task.seen_at = null;
    task.seen_by_name = null;
  }
}

function notification(createdBy, fields) {
  return { id: randomUUID(), createdAt: new Date().toISOString(), createdBy,
    sourceEmailId: null, actionUrl: null, audience: 'individual', ...fields };
}

async function publish(messages) {
  if (!messages.length) return true;
  const versions = new Map();
  const key = 'sync_notifications';
  const items = await storage.getSupabaseSnapshot(key, { versions, strict: true, bypassCache: true });
  return storage.saveSupabaseSnapshot(key, [...messages, ...(items || [])], versions);
}

function announcement(user, input) {
  const { type, audience, targetZone, targetDistrict, targetUserIds, actionUrl } = input;
  const title = String(input.title || '').trim();
  const body = String(input.body || '').trim();
  if (!title || title.length > 160 || !body || body.length > 4000 ||
      !['announcement', 'feature_update'].includes(type) ||
      !['all', 'zone', 'district', 'individual'].includes(audience) ||
      (audience === 'zone' && !Object.hasOwn(zones, targetZone)) ||
      (audience === 'district' && !(Number.isInteger(targetDistrict) && targetDistrict > 0 && targetDistrict <= 40)) ||
      (audience === 'individual' && (!Array.isArray(targetUserIds) || !targetUserIds.length ||
        !targetUserIds.every(id => typeof id === 'string' && id.length <= 100))) ||
      (actionUrl && !/^\/[a-z][a-z0-9/-]*$/.test(actionUrl))) return null;
  return notification(user.id, { title, body, type, audience, targetZone, targetDistrict, targetUserIds, actionUrl: actionUrl || null });
}

function inbox(user, messages, tasks, events, reads) {
  const district = Number(user.district_id);
  const items = messages.filter(n => n.audience === 'all' ||
    (n.audience === 'zone' && zones[n.targetZone]?.includes(district)) ||
    (n.audience === 'district' && n.targetDistrict === district) ||
    (n.audience === 'individual' && n.targetUserIds.includes(user.id)));

  // Derive personal updates from committed records so failed edits never send a notification.
  for (const task of tasks) {
    const a = assigned(task, user);
    if (!a?.assigned_at || task.approval_status === 'draft' || task.approvalStatus !== 'approved') continue;
    items.push({ id: 'assignment-' + task.id + '-' + a.assigned_at, createdAt: a.assigned_at,
      type: 'task_assigned', title: 'New task assigned to you', body: task.title,
      createdBy: a.assigned_by, actionUrl: '/tasks', audience: 'individual', sourceEmailId: null });
  }
  for (const [records, kind, actionUrl] of [[tasks, 'Task', '/tasks'], [events, 'Event', '/events']]) {
    for (const record of records) {
      if (!record.reviewedAt || (record.creator_id || record.created_by_user_id) !== user.id) continue;
      items.push({ id: 'review-' + record.id + '-' + record.reviewedAt, createdAt: record.reviewedAt,
        type: 'approval_update', title: kind + ' ' + record.approvalStatus, body: [record.title, record.rejection_reason].filter(Boolean).join(' — '),
        createdBy: record.reviewedBy, actionUrl, audience: 'individual', sourceEmailId: null });
    }
  }
  return items.sort((a,b) => b.createdAt.localeCompare(a.createdAt)).map(({ targetUserIds, ...n }) =>
    ({ ...n, isRead: Boolean(reads[n.id]), readAt: reads[n.id] || null }));
}

module.exports = { assigned, setAssignments, notification, publish, announcement, inbox };

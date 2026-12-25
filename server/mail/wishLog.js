// Reserve before provider I/O. The version check also covers concurrent Vercel workers.
const { randomUUID } = require('node:crypto');
const key = 'birthday_wish_logs';
module.exports = function wishLog(bridge) {
  async function read(versions) {
    const state = await bridge.getSupabaseSnapshot(key, { versions, strict: true, bypassCache: true });
    return state?.items || state || [];
  }
  async function update(change) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const versions = new Map(),
        rows = await read(versions);
      const result = change(rows);
      if (!result) return null;
      if (await bridge.saveSupabaseSnapshot(key, rows, versions)) return result;
    }
    throw new Error('Could not reserve birthday delivery.');
  }
  function claim(userId, year, triggeredBy, resend = false, queueId = null) {
    return update((rows) => {
      const prior = rows.filter((r) => r.userId === userId && r.year === year);
      if (queueId) {
        const queued = prior.find((r) => r.id === queueId && r.status === 'queued');
        if (!queued) return null;
        queued.status = 'sending';
        return queued;
      }
      if (prior.some((r) => ['sending', 'queued'].includes(r.status))) return null;
      if (!resend && prior.some((r) => ['sent', 'logged'].includes(r.status))) return null;
      const row = {
        id: randomUUID(),
        userId,
        year,
        triggeredBy,
        status: 'sending',
        sentAt: null,
        createdAt: new Date().toISOString(),
        resend,
      };
      rows.unshift(row);
      return row;
    });
  }
  function finish(id, record) {
    return update((rows) => {
      const row = rows.find((r) => r.id === id);
      row.status = record.status;
      row.portalSent = Boolean(record.portalSent);
      row.error = record.status === 'failed'
        ? (/535|Sign-in/i.test(record.error) ? 'Email provider rejected the sender sign-in.' : 'Birthday email failed.')
        : null;
      row.sentAt = record.status === 'sent' ? record.sent_at : null;
      return row;
    });
  }
  return { read, claim, finish };
};

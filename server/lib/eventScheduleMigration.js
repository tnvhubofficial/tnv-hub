// One-time correction for the Chennai drive. Only the original revision is
// eligible, so a subsequent organizer edit can never re-trigger this migration.
async function migrateEventSchedule(snapshot, versions, storage) {
  if (!Array.isArray(snapshot?.events) || !versions.get('sync_events')) return snapshot;
  const event = snapshot.events.find(item => item?.id === 'evt-1798262880981-615');
  if (!event || event.updated_at !== '2026-12-26T12:05:25.935Z' ||
      event.start_date !== '2026-12-31' || event.end_date !== '2027-01-01' ||
      event.start_time !== '20:40' || event.end_time !== '01:20' ||
      snapshot.deletedEvents?.includes(event.id)) return snapshot;

  const corrected = {
    ...event, start_time: '08:40', end_time: '13:20', end_date: event.start_date,
    updated_at: new Date().toISOString()
  };
  const next = { ...snapshot, events: snapshot.events.map(row => row === event ? corrected : row) };
  if (await storage.saveSupabaseSnapshot('sync_events', next, versions)) return next;
  // Another registration or edit may have won the version check.
  return storage.getSupabaseSnapshot('sync_events', { strict: true, bypassCache: true, versions });
}

module.exports = migrateEventSchedule;

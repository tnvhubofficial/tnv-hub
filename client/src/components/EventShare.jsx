import SocialIcon from './SocialIcon';
import { todayIST } from '../lib/eventService';

export function eventTabs(events, today = todayIST()) {
  const upcoming = [], ongoing = [], completed = [];
  for (const event of events) {
    if (event.status === 'Completed') {
      completed.push(event);
      continue;
    }
    const start = event.start_date;
    const end = event.end_date || start;
    const active = start === today || (start < today && end >= today && event.status === 'Ongoing');
    if (active) ongoing.push(event);
    if (start >= today || active) upcoming.push(event);
  }
  upcoming.sort((a, b) => (a.start_date + a.start_time).localeCompare(b.start_date + b.start_time));
  return { Upcoming: upcoming, Ongoing: ongoing, Completed: completed, All: events };
}

const warmedOgIds = new Set();
function warmEventOg(eventId) {
  if (!eventId || warmedOgIds.has(eventId)) return;
  warmedOgIds.add(eventId);
  try {
    fetch('/api/og/event/' + encodeURIComponent(eventId) + '.jpg', { mode: 'no-cors' }).catch(() => {});
  } catch (_e) {}
}

export function WhatsAppShare({ event }) {
  const lead = event.organisers?.[0];
  const date = event.start_date?.split('-').reverse().join('/');
  const venue = [event.venue, event.district].filter(Boolean).join(', ');
  const contact = lead?.phone || event.organizer_contact;
  const message = [
    '*' + event.title + '*', 'Tamil Nadu Volunteers (TNV)', '',
    event.excerpt.slice(0, 180), '',
    '*Date:* ' + date,
    '*Time:* ' + [event.start_time, event.end_time].filter(Boolean).join(' - '),
    '*Venue:* ' + venue,
    '*Coordinator:* ' + (lead?.name || event.organizer_name || 'TNV') + (contact ? ' (' + contact + ')' : ''),
    '', 'Register & View Details:',
    'https://tnv-hub-official.vercel.app/events/' + encodeURIComponent(event.id)
  ].join('\n');
  return (
    <a href={'https://wa.me/?text=' + encodeURIComponent(message)} target="_blank" rel="noopener noreferrer"
      onMouseEnter={() => warmEventOg(event.id)}
      onFocus={() => warmEventOg(event.id)}
      onClick={e => { warmEventOg(event.id); e.stopPropagation(); }}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100">
      <SocialIcon name="whatsapp" className="h-5 w-5 shrink-0" /> Share on WhatsApp
    </a>
  );
}

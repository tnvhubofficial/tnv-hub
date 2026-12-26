import { useState } from 'react';
import { Link } from 'react-router-dom';
import { accessLabel, choices, eventPollLink, pollEndpoint, pollRequest, usePolls } from '../lib/polls.js';

const input = 'block mt-1 w-full rounded-xl border border-neutral-300 bg-white p-3 text-sm focus:border-brand-green';
let browser;
function guestSession() {
  if (!browser) {
    browser = crypto.randomUUID();
    try {
      browser = localStorage.getItem('tnv_poll_guest') || browser;
      localStorage.setItem('tnv_poll_guest', browser);
    } catch { /* Private browsing may disable persistence. */ }
  }
  return browser;
}

function Ballot({ poll, registered }) {
  const key = 'tnv_vote_' + poll.id;
  const [receipt, setReceipt] = useState(() => {
    if (!registered) try { return localStorage.getItem(key); } catch { return null; }
    return null;
  });
  const voted = poll.voted || !!receipt;
  const [option, setOption] = useState('');
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(() => {
    if (registered) return poll.commented;
    try { return !!receipt && localStorage.getItem(key + '_feedback') === receipt; }
    catch { return false; }
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const eligible = registered || poll.access === 'open';

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const body = voted ? { receipt, comment } : {
      option, comment, revision: poll.revision,
      ...(!registered && { name: form.get('name'), phone: form.get('phone'), browser: guestSession() })
    };
    setBusy(true);
    setError('');
    const result = await pollRequest(pollEndpoint(poll.event_id) + '/' + poll.id + (voted ? '/feedback' : '/vote'), 'POST', body);
    setBusy(false);
    if (!result.ok) return setError(result.data?.error || 'Could not submit. Please retry.');
    if (!voted) {
      setReceipt(result.data.receipt);
      if (!registered) try { localStorage.setItem(key, result.data.receipt); } catch {}
    }
    if (comment.trim()) {
      setSent(true);
      if (!registered) try { localStorage.setItem(key + '_feedback', receipt || result.data.receipt); } catch {}
    }
    setComment('');
  }

  return (
    <article className="rounded-2xl border border-brand-green-tint bg-white p-5 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
        <span className="rounded-full bg-brand-green-dark px-3 py-1 text-white">{poll.open ? 'Open' : 'Closed'}</span>
        <span className="text-brand-green-dark">{accessLabel(poll)}</span>
      </div>
      <h3 className="mt-4 break-words font-display text-xl font-bold text-neutral-ink">{poll.title}</h3>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-neutral-muted">{poll.description}</p>
      {voted && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-4 font-semibold text-brand-green-dark">
        Thank you. Your vote has been recorded.{sent && ' Feedback received.'}
      </p>}
      {poll.open && !eligible && <p className="mt-5 text-sm">
        <Link className="font-bold text-brand-green-dark underline" to="/login" state={{ from: eventPollLink(poll.event_id) }}>Sign in</Link> with an approved TNV volunteer account to vote.
      </p>}
      {poll.open && eligible && (!voted || (poll.feedback && !sent)) && (
        <form onSubmit={submit} className="mt-5 space-y-4 text-sm">
          {!voted && <>
            <fieldset className="space-y-2">
              <legend className="mb-2 font-bold">Choose one answer</legend>
              {choices(poll).map(label => (
                <label key={label} className={'flex cursor-pointer items-center gap-3 rounded-xl border p-3 font-semibold ' +
                  (label === option ? 'border-brand-green bg-brand-green-tint text-brand-green-dark' : 'border-neutral-200 hover:border-brand-green')}>
                  <input required type="radio" name="option" className="accent-brand-green" value={label}
                    checked={option === label} onChange={() => setOption(label)} />
                  <span className="min-w-0 break-words">{label}</span>
                </label>
              ))}
            </fieldset>
            {!registered && <div className="grid gap-3 sm:grid-cols-2">
              <label>Your name<input className={input} required name="name" maxLength={100} autoComplete="name" /></label>
              <label>Indian mobile number<input className={input} required type="tel" name="phone" autoComplete="tel" maxLength={18} /></label>
              <p className="text-xs text-neutral-muted sm:col-span-2">One guest vote per mobile number and browser. Admins can see your name, answer and feedback.</p>
            </div>}
          </>}
          {poll.feedback && <label className="block font-medium">
            {option === 'Others' && !voted ? 'Describe your opinion' : 'Add feedback (optional)'}
            <textarea className={input} rows={3} maxLength={1500} value={comment}
              required={voted || option === 'Others'} onChange={e => setComment(e.target.value)} />
          </label>}
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <button disabled={busy} className="btn-primary px-5 py-3 disabled:opacity-60">
            {busy ? 'Sending…' : voted ? 'Send feedback' : 'Submit vote'}
          </button>
        </form>
      )}
    </article>
  );
}

export default function EventPolls({ event }) {
  const { data, error, load } = usePolls(pollEndpoint(event.id));
  return (
    <section id="polls" aria-labelledby="event-polls-title" className="space-y-4 rounded-2xl border border-brand-green-tint bg-brand-green-tint/40 p-4 sm:p-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-wide text-brand-green-dark">{event.district} · Event polls</p>
        <h2 id="event-polls-title" className="mt-1 font-display text-xl font-bold text-neutral-ink">{event.title}</h2>
      </header>
      {error ? <p role="alert">{error} <button className="underline" onClick={load}>Retry</button></p>
        : !data ? <p role="status">Loading polls…</p>
        : !data.polls.length ? <p className="text-sm text-neutral-muted">No polls have been added to this event yet.</p>
        : [...data.polls].sort((a, b) => Number(b.open) - Number(a.open)).map(poll => (
          <Ballot key={poll.id} poll={poll} registered={data.registered} />
        ))}
    </section>
  );
}

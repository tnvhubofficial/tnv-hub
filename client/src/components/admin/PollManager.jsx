import { useState } from 'react';
import { Link } from 'react-router-dom';
import { accessLabel, choices, eventPollLink, pollEndpoint, pollRequest, usePolls } from '../../lib/polls.js';
import MemberName from './MemberName.jsx';

const field = 'block mt-1 w-full rounded-xl border border-neutral-300 p-3 text-sm font-normal focus:border-brand-green';
const button = 'rounded-xl bg-brand-green-tint px-4 py-2 text-sm font-bold text-brand-green-dark hover:underline disabled:opacity-50';
const initial = { title: '', description: '', options: ['Yes', 'No'], feedback: false, access: 'registered', open: false };

function Editor({ poll, save, cancel, busy }) {
  const [draft, setDraft] = useState(poll);
  const locked = !!poll.responses?.length;
  const set = (key, value) => setDraft(prev => ({ ...prev, [key]: value }));
  const editOption = (index, label) => set('options', draft.options.map((v, i) => i === index ? label : v));
  const submit = e => {
    e.preventDefault();
    const { title, description, options, access, feedback, open, revision } = draft;
    save(poll.id, { title, description, options, access, feedback, open, revision });
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-brand-green-tint bg-white p-5 text-sm font-semibold shadow-sm">
      <h3 className="font-display text-lg font-bold">{poll.id ? 'Edit poll' : 'New poll'}</h3>
      <label className="block">Title<input required className={field} value={draft.title} maxLength={160} onChange={e => set('title', e.target.value)} /></label>
      <label className="block">Description<textarea className={field} rows={3} maxLength={2000} value={draft.description} onChange={e => set('description', e.target.value)} /></label>
      {locked && <p className="rounded-lg bg-amber-50 p-3 font-normal">Voting has started. Options, access and feedback settings are locked to preserve the results.</p>}
      <fieldset disabled={locked} className="space-y-3 disabled:opacity-75">
        <legend>Options</legend>
        {draft.options.map((label, i) => (
          <div className="flex items-center gap-2" key={i}>
            <input aria-label={'Option ' + (i + 1)} className={field} required maxLength={120} value={label} onChange={e => editOption(i, e.target.value)} />
            {!locked && draft.options.length > 2 && <button type="button" className="text-red-700" onClick={() => set('options', draft.options.filter((_, j) => j !== i))}>Remove</button>}
          </div>
        ))}
        {!locked && draft.options.length < 20 && <button type="button" className={button} onClick={() => set('options', [...draft.options, ''])}>+ Add option</button>}
        <label className="block">Access mode
          <select className={field} value={draft.access} onChange={e => set('access', e.target.value)}>
            <option value="registered">Registered Volunteers Only</option>
            <option value="open">Open to All</option>
          </select>
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={draft.feedback} onChange={e => set('feedback', e.target.checked)} />Allow “Others” and written feedback</label>
      </fieldset>
      <label className="flex items-center gap-2"><input type="checkbox" checked={draft.open} onChange={e => set('open', e.target.checked)} />Open for voting</label>
      <div className="flex items-center gap-3">
        <button disabled={busy} className="btn-primary px-4 py-2.5">{busy ? 'Saving…' : 'Save poll'}</button>
        <button disabled={busy} type="button" onClick={cancel} className={button}>Cancel</button>
      </div>
    </form>
  );
}

function Results({ poll }) {
  const votes = poll.responses;
  return (
    <details className="mt-4 border-t border-neutral-200 pt-4">
      <summary className="cursor-pointer font-bold text-brand-green-dark">Results · {votes.length} {votes.length === 1 ? 'vote' : 'votes'}</summary>
      <div className="my-5 space-y-3">
        {choices(poll).map(label => {
          const count = votes.filter(v => v.option === label).length;
          const percent = votes.length ? Math.round(count * 1000 / votes.length) / 10 : 0;
          return (
            <div key={label}>
              <div className="mb-1 flex justify-between gap-3"><span className="min-w-0 break-words">{label}</span><b className="shrink-0">{count} · {percent}%</b></div>
              <div className="h-2 rounded-full bg-neutral-100"><div className="h-full rounded-full bg-brand-green" style={{ width: percent + '%' }} /></div>
            </div>
          );
        })}
      </div>
      {votes.length > 0 && <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr className="bg-neutral-50"><th className="p-2">Respondent</th><th className="p-2">Answer</th><th className="p-2">Feedback</th></tr></thead>
          <tbody>{votes.map((vote, i) => (
            <tr key={i} className="border-t border-neutral-100 align-top">
              <td className="p-2"><MemberName person={vote} guest /></td>
              <td className="max-w-xs break-words p-2">{vote.option}</td>
              <td className="max-w-sm whitespace-pre-wrap break-words p-2">{vote.comment || '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
    </details>
  );
}

export default function PollManager({ event }) {
  const endpoint = pollEndpoint(event.id, true);
  const visible = event.isPublished !== false && ['Published', 'Upcoming', 'Ongoing', 'Completed', 'Concluded'].includes(event.status);
  const { data, error, load } = usePolls(endpoint);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const edit = poll => { setProblem(''); setEditing(poll); };
  async function save(id, body) {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await pollRequest(id ? endpoint + '/' + id : endpoint, id ? 'PATCH' : 'POST', body);
    if (result.ok) {
      edit(null);
      await load();
    } else setProblem(result.data?.error || 'Unable to save poll. Try again.');
    setBusy(false);
  }

  return (
    <section aria-label="Event polls" className="space-y-4 rounded-2xl border border-brand-green-tint bg-white p-5 shadow-sm sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-extrabold text-neutral-ink">Event polls</h2>
        <div className="flex flex-wrap items-center gap-3">
          {visible && <Link to={eventPollLink(event.id)} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-brand-green-dark underline">Public view</Link>}
          {!editing && <>
            <button className={button} disabled={busy} onClick={load}>Refresh</button>
            <button className="btn-primary px-4 py-2 text-sm" onClick={() => edit(initial)}>New poll</button>
          </>}
        </div>
      </header>
      {!visible && <p className="text-sm text-neutral-muted">Voting is unavailable while this event is hidden from the public.</p>}
      {editing && <Editor poll={editing} save={save} cancel={() => edit(null)} busy={busy} />}
      {(problem || error) && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{problem || error}</p>}
      {!editing && !error && (!data ? <p>Loading polls…</p> : !data.polls.length ? <p className="text-sm text-neutral-muted">Create a poll for this event to collect votes and feedback.</p> :
        data.polls.map(poll => (
          <article key={poll.id} className="rounded-2xl border border-brand-green-tint bg-white p-5 text-sm shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-bold text-brand-green-dark">{poll.open ? 'Open' : 'Closed'} · {accessLabel(poll)}</div>
              <div className="flex gap-2">
                <button className={button} disabled={busy} onClick={() => edit(poll)}>Edit</button>
                <button className={button} disabled={busy} onClick={() => save(poll.id, { open: !poll.open, revision: poll.revision })}>{poll.open ? 'Close poll' : 'Open poll'}</button>
              </div>
            </div>
            <h3 className="mt-3 break-words font-display text-lg font-bold">{poll.title}</h3>
            <p className="mt-1 whitespace-pre-wrap break-words text-neutral-muted">{poll.description}</p>
            <Results poll={poll} />
          </article>
        )))}
    </section>
  );
}

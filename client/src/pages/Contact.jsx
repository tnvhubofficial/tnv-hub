import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DISTRICTS, ZONES } from '../data/districts.js';
import { appointmentRoles, WINGS } from '../../../server/lib/tnvRoles.mjs';
import { api } from '../lib/api.js';
import { submitVisitorQuery } from '../lib/supportService.js';

const phone = '+91 90872 93339';
const email = 'info@tamilnaduvolunteers.org';
const field = 'mt-1.5 w-full min-w-0 rounded-xl border border-neutral-300 bg-white p-3 text-sm font-normal text-neutral-900 focus:ring-2 focus:ring-brand-green';
const heading = 'font-display text-2xl font-bold text-brand-green-dark';
const categories = ['General Enquiry', 'Volunteering', 'Disaster Relief', 'Partnership', 'Grievance'];

function Enquiry() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [toast, setToast] = useState(false);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(false), 5500);
    return () => clearTimeout(timer);
  }, [toast]);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    setResult(null);
    setToast(false);
    try {
      const response = await submitVisitorQuery({ ...data, subject: data.category + ' · ' + data.district });
      if (!response.ok || !response.ticket_number) {
        setResult({ error: response.error || 'Could not confirm your enquiry. Please contact State HQ.' });
        return;
      }
      setResult(response);
      setToast(true);
      form.reset();
    } catch {
      setResult({ error: 'Could not reach the support desk. Please try again.' });
    } finally { setBusy(false); }
  }
  return <section id="enquiry" className="scroll-mt-40 rounded-2xl border bg-white p-5 sm:p-8">
    <h2 className={heading}>Enquiries &amp; grievances</h2>
    <p className="mt-2 text-sm text-neutral-600">Send a message to the TNV support desk. Keep your reference number to track the response.</p>
    <form onSubmit={submit} className="mt-5 grid gap-4 text-sm font-semibold sm:grid-cols-2 lg:grid-cols-3">
      <label>Name<input className={field} required minLength={2} maxLength={100} name="name" autoComplete="name"/></label>
      <label>Phone<input className={field} required name="mobile" type="tel" autoComplete="tel-national" pattern="[6-9][0-9]{9}" placeholder="10-digit mobile number"/></label>
      <label>Email<input className={field} required name="email" type="email" autoComplete="email" maxLength={254}/></label>
      <label>District<select name="district" className={field} required defaultValue=""><option value="">Select district</option>
        {DISTRICTS.map(d => <option key={d.name}>{d.name}</option>)}</select></label>
      <label>Category<select name="category" className={field}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
      <label className="col-span-full">Message<textarea name="message" className={field} rows={4} minLength={5} maxLength={2000} required/></label>
      <button disabled={busy} className="rounded-xl bg-brand-green p-3 text-white disabled:opacity-60">{busy ? 'Sending…' : 'Submit enquiry'}</button>
      {result && <p role={result.error ? 'alert' : 'status'} className={result.error ? 'text-red-700' : 'text-brand-green'}>
        {result.error || 'Enquiry received. Reference ' + result.ticket_number}
      </p>}
      {toast && result && <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[150] rounded-xl bg-brand-green px-5 py-3 text-white shadow-lg">Enquiry received · {result.ticket_number}</div>}
    </form>
  </section>;
}

export default function Contact() {
  const [contacts, setContacts] = useState([]);
  const [unavailable, setUnavailable] = useState(false);
  const [zone, setZone] = useState('');
  const [district, setDistrict] = useState('');
  const [role, setRole] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    let active = true;
    api('/api/public/contacts').then(({ ok, data }) => {
      if (!active) return;
      if (ok && Array.isArray(data?.contacts)) setContacts(data.contacts);
      else setUnavailable(true);
    }).catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, []);
  const districts = DISTRICTS.filter(d => !zone || d.zone === zone);
  const officers = contacts.filter(c => !role || c.role === role || c.wing === role);
  const rows = [
    ...officers.filter(c => !c.district && (!zone || !c.zone || c.zone === zone) && !district),
    ...districts.filter(d => !district || district === d.name).flatMap(d => {
      const matches = officers.filter(c => c.district === d.name);
      return matches.length ? matches.map(c => ({ ...c, zone: d.zone })) :
        role && !district ? [] : [{ district: d.name, zone: d.zone, name: 'State Headquarters', role: 'HQ Helpline' }];
    })
  ].filter(c => [c.name, c.district, c.zone, c.role, c.wing, c.email || email, c.area].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="bg-neutral-50 pb-14 text-neutral-900">
    <header className="bg-[#134e2a] text-white">
      <div className="mx-auto max-w-7xl px-5 py-9 sm:px-8 sm:py-12">
        <h1 className="font-display text-3xl font-bold sm:text-4xl">Contact Tamil Nadu Volunteers <span className="mt-2 block text-base font-medium text-amber-300 sm:text-lg">— Statewide Command &amp; District Directory</span></h1>
      </div>
    </header>
    <div className="mx-auto max-w-7xl space-y-7 px-4 pt-6 sm:px-8">
      <section className="grid gap-5 rounded-2xl border bg-white p-5 sm:p-7 lg:grid-cols-3">
        <div><h2 className={heading}>State Headquarters</h2>
          <address className="mt-3 text-sm not-italic leading-6">14/15, 3rd Floor, Easwar Apartments, Karaneeswarar Koil Street, Saidapet, Chennai - 600015</address></div>
        <div className="flex min-w-0 flex-col justify-center gap-2 break-words text-sm text-brand-green lg:border-l lg:pl-6">
          <span className="text-xs font-bold uppercase tracking-widest text-neutral-600">State helpline</span>
          <a className="text-2xl font-bold" href="tel:+919087293339">{phone}</a>
          <a href={'mailto:' + email}>{email}</a>
          <a href="https://www.tamilnaduvolunteers.org">www.tamilnaduvolunteers.org</a>
        </div>
        <div className="flex flex-col justify-center gap-3 text-center text-sm font-bold">
          <a className="rounded-xl bg-[#eab308] px-3 py-3" href="#enquiry">Raise an Enquiry / Feedback</a>
          <Link className="rounded-xl border border-brand-green px-3 py-3 text-brand-green" to="/social-media/whatsapp">WhatsApp Communities Directory</Link>
        </div>
      </section>
      <section aria-labelledby="directory">
        <h2 id="directory" className={heading}>Official contact directory</h2>
        <p className="mt-2 text-sm text-neutral-600">4 zones · 40 districts. State HQ handles enquiries wherever no matching officer is listed.</p>
        {unavailable && <p role="status" className="mt-2 text-amber-900">Local contacts are temporarily unavailable. Please use the HQ helpline.</p>}
        <div className="my-4 grid gap-3 text-sm font-semibold sm:grid-cols-2 lg:grid-cols-4">
          <label>Zone<select className={field} value={zone} onChange={e => { setZone(e.target.value); setDistrict(''); }}><option value="">All Zones</option>
            {ZONES.map(z => <option key={z.name}>{z.name}</option>)}</select></label>
          <label>District<select className={field} value={district} onChange={e => setDistrict(e.target.value)}><option value="">All Districts</option>
            {districts.map(d => <option key={d.name}>{d.name}</option>)}</select></label>
          <label>Role / Wing<select className={field} value={role} onChange={e => setRole(e.target.value)}><option value="">All Roles</option>
            <optgroup label="Roles">{[...new Set([...appointmentRoles, ...contacts.map(c => c.role)])].map(r => <option key={r}>{r}</option>)}</optgroup>
            <optgroup label="Wings">{[...new Set([...WINGS, ...contacts.map(c => c.wing).filter(Boolean)])].map(w => <option key={w}>{w}</option>)}</optgroup></select></label>
          <label>Search<input className={field} type="search" placeholder="District, name, role or email" value={search} onChange={e => setSearch(e.target.value)}/></label>
        </div>
        <div className="max-h-[65vh] overflow-y-auto rounded-2xl lg:border">
          <table className="block w-full text-left text-sm lg:table lg:bg-white">
            <thead className="sticky top-0 hidden bg-brand-green text-white lg:table-header-group"><tr>
              {['S.No', 'Zone / District', 'Designation / Role', 'Name', 'Official Contact / Helpline', 'Email'].map(h => <th scope="col" className="p-4" key={h}>{h}</th>)}
            </tr></thead>
            <tbody className="block lg:table-row-group">{rows.map((c, i) => <tr key={i} className="mb-3 grid gap-1 rounded-xl border bg-white p-4 lg:table-row lg:border-x-0 lg:even:bg-neutral-50 [&>td]:min-w-0 [&>td]:break-words lg:[&>td]:p-4">
              <td className="hidden text-neutral-500 lg:table-cell">{i + 1}</td>
              <td><strong className="block text-brand-green-dark">{c.district || c.zone || 'Statewide'}</strong><span className="text-xs text-neutral-600">{[c.district && c.zone, c.area].filter(Boolean).join(' · ')}</span></td>
              <td className="text-neutral-600">{c.role}{c.wing && <span className="block text-xs">{c.wing}</span>}</td><td className="font-semibold">{c.name}</td>
              <td><a className="inline-block whitespace-nowrap py-1 font-bold text-brand-green" href={'tel:' + (c.phone || phone).replace(/[^+0-9]/g, '')}>{c.phone || phone}</a></td>
              <td><a className="text-brand-green underline underline-offset-4 [overflow-wrap:anywhere]" href={'mailto:' + (c.email || email)}>{c.email || email}</a></td>
            </tr>)}</tbody>
          </table>
          {!rows.length && <p role="status" className="bg-white p-5">No matching contacts. Call State HQ at <a className="font-bold text-brand-green" href="tel:+919087293339">{phone}</a> or email <a className="text-brand-green break-all" href={'mailto:' + email}>{email}</a>.</p>}
        </div>
      </section>
      <Enquiry/>
    </div>
  </div>;
}

import SocialIcon from './SocialIcon';
import { OFFICIAL_SITE, SOCIAL_LINKS } from '../data/site';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { broadcasts, communities, initiatives, welcome } from '../data/communities';
import { matchesDistrict } from '../data/districts';

const external = { target: '_blank', rel: 'noopener noreferrer' };
const panel = 'rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-sm sm:p-6';
const heading = 'font-display text-xl font-bold text-brand-green-dark';
const grid = 'grid gap-4 lg:grid-cols-2';
const primary = 'inline-flex items-center justify-center rounded-xl bg-brand-yellow px-4 py-3 text-sm font-bold text-neutral-900 hover:bg-amber-400';
const secondary = 'inline-flex items-center justify-center rounded-xl bg-brand-green-dark px-4 py-3 text-sm font-bold text-white hover:bg-brand-green';
const colors = { instagram: 'text-pink-600', facebook: 'text-blue-600', youtube: 'text-red-600', linkedin: 'text-sky-700' };

export function CommunityShortcut({ district }) {
  const zone = communities.find(z => z.name === district?.zone);
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className={heading}>Social Media &amp; Community</h2>
      <Link className="text-sm font-bold text-brand-green hover:underline" to="/social-media">Social Media →</Link>
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <a {...external} className={primary} href={welcome.url}>{welcome.title} · Mandatory</a>
      {zone && <a {...external} className={secondary} href={zone.url}>{district.name} · Join {zone.name}</a>}
      <Link className="py-2 text-sm font-bold text-brand-green hover:underline" to="/social-media/whatsapp">WhatsApp Communities Directory →</Link>
    </div>
  </section>;
}

export function SocialMedia() {
  return <div className="space-y-6">
    <section className="rounded-2xl bg-brand-green-dark p-6 text-white sm:p-9">
      <SocialIcon name="whatsapp" className="mb-5 h-12 w-12 rounded-xl bg-emerald-600 p-2"/>
      <h2 className="font-display text-2xl font-bold sm:text-3xl">WhatsApp Communities &amp; Groups</h2>
      <p className="mb-6 mt-2 max-w-xl text-sm leading-6 text-emerald-50">Join the mandatory Welcome group, follow our official Channel, connect with your Zone &amp; District groups, and explore initiative groups.</p>
      <Link className={primary} to="/social-media/whatsapp">Open WhatsApp Directory →</Link>
    </section>
    <h2 className={heading}>Official TNV platforms</h2>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {[OFFICIAL_SITE, ...SOCIAL_LINKS].map(({name, label, action, url, icon}) => <a {...external} key={name} href={url} className={panel + ' hover:border-brand-green motion-safe:transition-transform motion-safe:hover:-translate-y-0.5'}>
        <SocialIcon name={icon} className={'mb-4 h-8 w-8 ' + (colors[icon] || 'text-neutral-900')}/>
        <h3 className="font-bold">{name}</h3>
        <p className="mt-1 break-words text-sm text-neutral-600">{label}</p>
        <span className="mt-4 block text-sm font-bold text-brand-green">{action} ↗</span>
      </a>)}
    </div>
  </div>;
}

function Groups({ items }) {
  return <div className={grid}>{items.map(item =>
    <article key={item.title} className={panel + ' flex flex-col items-start gap-3 ' + (!item.url ? 'border-dashed border-emerald-800/40' : '')}>
      {item.badge && <span className={'rounded-full px-3 py-1 text-xs font-bold ' + (item === welcome ? 'bg-amber-200 text-amber-950' : 'bg-emerald-50 text-emerald-800')}>{item.badge}</span>}
      <h3 className={heading}>{item.title}</h3>
      <p className="mb-2 flex-1 text-sm leading-6 text-neutral-600">{item.description}</p>
      {item.url && <a {...external} href={item.url} className={item === welcome ? primary : secondary}>{item.action}</a>}
    </article>
  )}</div>;
}

function Zone({ zone, query, district }) {
  const dialog = useRef(null);
  const own = zone.name === district?.zone;
  return <article className={panel + ' flex flex-col gap-4 ' + (query || own ? 'ring-2 ring-emerald-600' : '')}>
    <div>
      <h3 className={heading}>TN Volunteers {zone.name}</h3>
      <p className="mt-1 text-sm font-semibold text-brand-green">{zone.districts.length} Districts{own && ' · Your community'}</p>
    </div>
    <ul className="flex flex-1 flex-wrap content-start gap-1.5">
      {zone.districts.map(name => <li key={name} className={'rounded-lg px-2.5 py-1 text-sm ' + ((query ? matchesDistrict(name, query) : district?.name === name) ? 'bg-amber-200 font-bold text-amber-950' : 'bg-neutral-100 text-neutral-700')}>{name}</li>)}
    </ul>
    <div className="flex flex-wrap items-center gap-4 border-t pt-4">
      <button type="button" onClick={() => dialog.current.showModal()} className="w-36 rounded-xl border border-emerald-200 bg-white p-1 text-xs font-semibold text-brand-green hover:border-brand-green">
        <img src={zone.qr} alt={zone.name + ' WhatsApp QR code'} width="164" height="164"/>Tap/Click to Enlarge QR
      </button>
      <a {...external} href={zone.url} className={secondary + ' flex-1 text-center'}>Join {zone.name} Community</a>
    </div>
    <dialog ref={dialog} aria-label={zone.name + ' QR code'} className="w-[min(92vw,30rem)] rounded-2xl p-5 backdrop:bg-black/60" onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div className="flex items-center justify-between gap-2">
        <strong>TN Volunteers {zone.name}</strong>
        <button type="button" className="p-2 font-bold text-brand-green" onClick={() => dialog.current.close()}>Close ×</button>
      </div>
      <img src={zone.qr} alt={zone.name + ' community invite'} className="mx-auto max-h-[70vh] object-contain"/>
    </dialog>
  </article>;
}

export function WhatsAppDirectory({ district }) {
  const [search, setSearch] = useState('');
  const query = search.trim();
  const zones = communities.filter(z => !query || z.districts.some(name => matchesDistrict(name, query)));
  return <div className="space-y-5">
    <Link to="/social-media" className="text-sm font-bold text-brand-green">← Social Media</Link>
    <Groups items={broadcasts}/>
    <h2 className={heading + ' pt-3'}>Zonal WhatsApp Communities</h2>
    <ol className="grid gap-3 rounded-2xl bg-emerald-50 p-5 text-sm leading-6 text-emerald-950 sm:grid-cols-3">
      {['Find your district in the zones below.', "Join your Zone’s WhatsApp Community using the button or QR code.", 'Once inside the community, request/join your specific District group.'].map((step,i) =>
        <li key={step}><strong className="block text-brand-green">Step {i+1}</strong>{step}</li>)}
    </ol>
    <input type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search your district" placeholder="Search your district (e.g., Madurai, Tiruppur, Chennai)..." className="w-full rounded-xl border border-emerald-900/20 bg-white px-4 py-3 outline-brand-green"/>
    <div className={grid}>
      {zones.map(zone => <Zone key={zone.name} zone={zone} query={query} district={district}/>)}
      {!zones.length && <p role="status">No matching district. Check the spelling or clear the search.</p>}
    </div>
    <h2 className={heading + ' pt-3'}>Special Initiatives &amp; Upcoming Groups</h2>
    <Groups items={initiatives}/>
  </div>;
}

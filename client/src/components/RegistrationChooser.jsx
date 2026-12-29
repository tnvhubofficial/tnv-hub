import { Link } from 'react-router-dom';

const paths = [
  {
    type: 'volunteer',
    title: 'Volunteer',
    badge: 'Individual Registration',
    description: 'Join as an individual volunteer to participate in statewide relief drives, events, and community initiatives.',
    icon: <><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2M12 16v4m-2-2h4"/></>
  },
  {
    type: 'collaboration',
    title: 'Institution / NGO / Organization / Company',
    badge: 'Collaboration & Tie-Up',
    description: 'Collaborate and tie up with Tamil Nadu Volunteers for joint social drives, CSR partnerships, and institutional programs.',
    icon: <path d="M2 9h20L12 3 2 9Zm3 3v6m7-6v6m7-6v6M2 21h20"/>
  },
  {
    type: 'club',
    title: 'TNV Clubs',
    badge: 'Campus & Local Chapters',
    description: 'Start or register an official TNV campus/community club chapter to organize local student and youth-led volunteer activities.',
    icon: <><circle cx="12" cy="8" r="3"/><path d="M6 21v-2a6 5 0 0 1 12 0v2M5 6a3 3 0 1 0 0 6m14-6a3 3 0 1 1 0 6M2 19v-2q0-2 3-2m17 4v-2q0-2-3-2"/></>
  }
];

export function registrationUrl(params, type) {
  const next = new URLSearchParams(params);
  if (type) next.set('type', type);
  else next.delete('type');
  return '/register' + (next.size ? '?' + next.toString() : '');
}

export default function RegistrationChooser({ params }) {
  return <section className="bg-neutral-bg px-4 pt-4 pb-24 sm:pt-14 sm:pb-28">
    <div className="max-w-6xl mx-auto text-[#134e2a]">
      <header className="text-center mb-4 sm:mb-9">
        <h1 className="font-display text-[1.45rem] leading-tight sm:text-4xl font-extrabold">Join Tamil Nadu Volunteers</h1>
        <p className="mt-2 text-sm sm:text-base text-neutral-600">Select how you would like to join or collaborate with us</p>
      </header>
      <div className="grid gap-3 lg:grid-cols-3 lg:gap-5">
        {paths.map(path => <Link key={path.type} to={registrationUrl(params,path.type)}
          className="group rounded-2xl border border-emerald-900/20 bg-white px-4 py-3 lg:p-6 shadow-sm hover:border-brand-green focus-visible:outline-none focus-visible:ring-2 hover:ring-2 active:ring-2 ring-emerald-700/40 transition">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center h-9 w-9 lg:h-12 lg:w-12 rounded-xl bg-[#134e2a] text-white shrink-0">
              <svg aria-hidden="true" className="w-6 h-6" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">{path.icon}</svg>
            </span>
            <span className="text-[11px] lg:text-xs font-bold text-amber-950 bg-amber-50 border border-amber-200 px-2 py-1 rounded-full">{path.badge}</span>
            <span aria-hidden="true" className="ml-auto text-2xl font-bold group-hover:translate-x-1 transition-transform">→</span>
          </div>
          <h2 className="mt-2 text-lg lg:text-xl font-display font-bold leading-tight">{path.title}</h2>
          <p className="mt-1.5 text-sm leading-5 text-neutral-600 lg:leading-6">{path.description}</p>
        </Link>)}
      </div>
    </div>
  </section>;
}

import { createContext, useContext, useMemo } from 'react';

const Directory = createContext(null);
const phoneKey = phone => String(phone || '').replace(/\D/g, '').slice(-10);
const emailKey = email => String(email || '').trim().toLowerCase();

export function MemberDirectory({ members, children, onOpen }) {
  const index = useMemo(() => {
    const contacts = new Map();
    // Legacy coordinator and donation records sometimes carry only contact details.
    // Never resolve ambiguous contacts or match a volunteer by name alone.
    for (const person of members) {
      for (const key of [phoneKey(person.phone), emailKey(person.email)]) {
        if (key) contacts.set(key, contacts.has(key) ? null : person.id);
      }
    }
    return contacts;
  }, [members]);
  return <Directory.Provider value={{index, onOpen}}>{children}</Directory.Provider>;
}

export default function MemberName({ person = {}, memberId, children, guest = false, lookup = false, picker = false }) {
  const directory = useContext(Directory);
  const label = children || person.full_name || person.name || person.username || 'Volunteer';
  if ((picker && !directory) || ['ngo', 'admin'].includes(person.owner_role)) return label;
  let id = memberId || person.profile_id || person.user_id || person.member_id || person.userId;
  if (id === 'adm_masteradmin') return label;
  if (!id && lookup && directory) {
    const phone = directory.index.get(phoneKey(person.phone || person.donor_phone || person.volunteer_phone));
    const email = directory.index.get(emailKey(person.email || person.donor_email || person.volunteer_email));
    if (!phone || !email || phone === email) id = phone || email;
  }
  if (!id) return guest ? <span>{label} <small className="font-medium text-neutral-600">Guest / Unregistered</small></span> : label;
  const href = '/admin/applicants/' + encodeURIComponent(id);
  const style = 'cursor-pointer font-bold text-brand-green-dark underline decoration-brand-green/50 underline-offset-2 hover:decoration-current focus-visible:ring-2';
  const open = e => {
    e.stopPropagation();
    if (!picker && (!directory?.onOpen || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return;
    e.preventDefault();
    if (directory?.onOpen) directory.onOpen({id});
    else window.open(href, '_blank', 'noopener,noreferrer');
  };
  // Pickers already have a button for the separate Select/Remove action.
  if (picker) {
    return <span role="link" tabIndex={0} className={style} onClick={open}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') open(e); }}>{label}</span>;
  }
  return <a href={href} target="_blank" rel="noopener noreferrer" className={style}
    onClick={open}>{label}</a>;
}

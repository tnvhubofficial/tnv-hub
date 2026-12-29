import { DISTRICTS, ZONES } from '../../data/districts.js';

export default function AppointmentContact({ value, onChange, disabled }) {
  const update = fields => onChange({ ...value, ...fields });
  const field = 'mt-1 block w-full rounded-xl border border-neutral-300 bg-white p-2.5 font-normal';
  return <fieldset disabled={disabled} className="space-y-3 text-left text-xs font-semibold text-neutral-800">
    <legend className="font-bold text-brand-green-dark">Jurisdiction (optional)</legend>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>Zone<select className={field} value={value.zone} onChange={e => {
        const zone = e.target.value;
        update({ zone, district: !zone || DISTRICTS.some(d => d.name === value.district && d.zone === zone) ? value.district : '' });
      }}>
        <option value="">No assigned zone</option>
        {ZONES.map(z => <option key={z.name}>{z.name}</option>)}
      </select></label>
      <label>District<select className={field} value={value.district} onChange={e => update({ district: e.target.value })}>
        <option value="">No assigned district</option>
        {DISTRICTS.filter(d => !value.zone || d.zone === value.zone).map(d => <option key={d.name}>{d.name}</option>)}
      </select></label>
    </div>
    <label className="block">Taluk / Area<input className={field} maxLength={100} value={value.area} onChange={e => update({ area: e.target.value })}/></label>
    <label className="flex items-center gap-2"><input type="checkbox" checked={value.showInPublicDirectory}
      onChange={e => update({ showInPublicDirectory: e.target.checked })}/>Display contact in Public Directory</label>
    {value.showInPublicDirectory && <>
      <p className="text-neutral-600">Publishes the name, appointment, jurisdiction and official contacts below. Blank contacts use State HQ.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Official Contact Phone<input type="tel" className={field} maxLength={24} value={value.phone} onChange={e => update({ phone: e.target.value })}/></label>
        <label>Official Contact Email<input type="email" className={field} maxLength={254} value={value.email} onChange={e => update({ email: e.target.value })}/></label>
      </div>
    </>}
  </fieldset>;
}

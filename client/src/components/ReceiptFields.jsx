import { DISTRICTS } from '../data/districts.js';
const fields = [
  ['pan_number', 'PAN Number', 'Enter PAN Number'],
  ['bank_name', 'Bank Name', 'Enter Bank Name'],
  ['branch_name', 'Branch Name', 'Enter Bank Branch Name']
];

export function receiptErrors(value) {
  const errors = {};
  if (fields.some(([key]) => value[key]?.trim())) {
    for (const [key, label] of fields) {
      if (!value[key]?.trim()) errors[key] = 'Enter ' + label + ' or clear all three fields.';
    }
    if (value.pan_number?.trim() && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value.pan_number.trim()))
      errors.pan_number = 'Enter a valid PAN, for example ABCDE1234F.';
  }
  return errors;
}

export default function ReceiptFields({ value, onChange, profile, amount, desk }) {
  const errors = receiptErrors(value);
  const input = 'mt-1 block w-full rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm font-normal';
  function set(key, text) {
    onChange({ ...value, [key]: key === 'pan_number' ? text.toUpperCase() : text });
  }
  return <div className="space-y-3 text-xs font-semibold text-neutral-800 sm:col-span-2">
    {profile && <div className="grid gap-3 sm:grid-cols-2">
      {Object.entries({ Name: profile.full_name, 'Email Id': profile.email, 'Mobile Number': profile.phone, Amount: '₹' + amount }).map(([label, text]) =>
        <label key={label}>{label}<input className={input} value={text || ''} readOnly /></label>)}
    </div>}
    {!profile && <label className="block">District (optional)
      <select className={input} value={value.district || ''} onChange={e => set('district', e.target.value)}>
        <option value="">Choose a district</option>
        {DISTRICTS.map(d => d.name).sort().map(name => <option key={name}>{name}</option>)}
      </select>
    </label>}
    <label className="block">Address
      <textarea className={input} maxLength={300} rows={2} autoComplete="street-address"
        value={value.address ?? profile?.address ?? ''} onChange={e => set('address', e.target.value)} />
    </label>
    <fieldset className="space-y-3 border-t border-neutral-200 pt-2">
      <legend className="pt-3">{desk ? 'Optional receipt details' : 'If You Want to Claim Tax Deduction, Fill the Fields Below (Optional — Leave Blank Otherwise)'}</legend>
      {!desk && <p className="font-normal text-neutral-600">Leave these fields blank if you do not require tax-deduction details on your receipt.</p>}
      {fields.map(([key, label, placeholder]) => <label className="block" key={key}>{label}
        <input className={input} placeholder={placeholder} autoComplete="off" maxLength={key === 'pan_number' ? 10 : 100}
          value={value[key] || ''} onChange={e => set(key, e.target.value)} aria-invalid={Boolean(errors[key])} />
        {errors[key] && <span className="mt-1 block text-red-700" role="alert">{errors[key]}</span>}
      </label>)}
    </fieldset>
  </div>;
}

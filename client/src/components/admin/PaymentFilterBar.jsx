import { columns, exportRows, types, statuses, preset } from './paymentLedger.mjs';
import { downloadCsv, btn } from './donations/ui.jsx';

const field =
  'block mt-1 border rounded-lg bg-white px-3 py-2 w-full min-w-0 text-sm font-normal text-neutral-900';
const pill = (selected) =>
  'rounded-full border px-3 py-1.5 text-xs font-semibold ' +
  (selected ? 'bg-brand-green text-white border-brand-green' : 'bg-white hover:bg-emerald-50 border-neutral-200');

export default function PaymentFilterBar({ rows, shown, filters: f, setFilters, districts, sources, title }) {
  const set = (patch) => setFilters({ ...f, ...patch });
  async function save(kind) {
    const data = exportRows(kind === 'all' ? rows : shown);
    const filename = 'TNV ' + title + (kind === 'all' ? ' all' : ' filtered');
    if (kind !== 'xlsx') return downloadCsv(filename + '.csv', columns, data);
    const { utils, writeFile } = await import('xlsx');
    const book = utils.book_new();
    utils.book_append_sheet(book, utils.aoa_to_sheet([columns, ...data]), 'Payments');
    writeFile(book, filename + '.xlsx');
  }
  const taxCount = rows.filter((r) => r.tax).length;
  return (
    <div className="space-y-3 p-4 text-xs text-neutral-700 font-semibold">
      <div className="grid grid-cols-2 xl:grid-cols-6 gap-3">
        <label className="col-span-2">
          Search payments
          <input
            type="search"
            value={f.query || ''}
            onChange={(e) => set({ query: e.target.value })}
            className={field}
            placeholder="Name, phone, email, district, PAN, receipt or UTR"
          />
        </label>
        {sources.length > 1 && (
          <label>
            Payment type
            <select
              aria-label="Payment type"
              className={field}
              value={f.type || ''}
              onChange={(e) => set({ type: e.target.value })}
            >
              <option value="">All types</option>
              {sources.map((k) => (
                <option key={k} value={k}>
                  {types[k]}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          District
          <select
            aria-label="District"
            className={field}
            value={f.district || ''}
            onChange={(e) => set({ district: e.target.value })}
          >
            <option value="">All Districts</option>
            {districts.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        {['from', 'to'].map((key) => (
          <label key={key}>
            {key === 'from' ? 'From date' : 'To date'}
            <input
              className={field}
              type="date"
              value={f[key] || ''}
              onChange={(e) => set({ [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {f.from && f.to && f.from > f.to && (
        <p role="alert" className="text-red-700">
          Choose an end date on or after the start date.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {Object.entries({ all: 'All Time', today: 'Today', month: 'This Month', fy: 'Financial Year' }).map(
          ([key, label]) => (
            <button
              key={key}
              className="text-brand-green underline underline-offset-4 px-1 py-1"
              onClick={() => set(preset(key))}
            >
              {label}
            </button>
          )
        )}
        <button className="ml-auto px-2 py-1" onClick={() => setFilters({})}>
          Clear filters
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries({ '': 'All', ...statuses })
          .filter(([k]) => k !== 'held' || sources.includes('coordinatorDonations'))
          .map(([key, label]) => (
            <button
              key={key}
              aria-pressed={(f.status || '') === key}
              className={pill((f.status || '') === key)}
              onClick={() => set({ status: key })}
            >
              {label}
            </button>
          ))}
        {Object.entries({
          tax: 'Tax Details Provided (' + taxCount + ')',
          standard: 'Standard (' + (rows.length - taxCount) + ')'
        }).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={f.tax === key}
            className={pill(f.tax === key)}
            onClick={() => set({ tax: f.tax === key ? '' : key })}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <span aria-live="polite">
          Showing {shown.length} of {rows.length} records
        </span>
        <details className="relative">
          <summary className={btn.primary + ' cursor-pointer'}>Download / Export ▾</summary>
          <div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border bg-white shadow-lg p-1">
            {Object.entries({
              csv: 'Export Filtered CSV',
              xlsx: 'Export Filtered Excel (.xlsx)',
              all: 'Export All CSV'
            }).map(([key, label]) => (
              <button
                key={key}
                className="block w-full text-left p-3 hover:bg-emerald-50 rounded-lg"
                onClick={(e) => {
                  e.currentTarget.closest('details').open = false;
                  save(key);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </details>
      </div>
    </div>
  );
}

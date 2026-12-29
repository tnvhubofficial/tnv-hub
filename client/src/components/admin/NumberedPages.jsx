export default function NumberedPages({ page, total, size, onPage }) {
  const last = Math.max(1, Math.ceil(total / size));
  const links = [];
  for (let n = 1; n <= last; n++) {
    if (last > 7 && n > 1 && n < last && Math.abs(n - page) > 1 &&
        !(page <= 4 && n <= 5) && !(page >= last - 3 && n >= last - 4)) continue;
    if (n - links.at(-1) > 1) links.push('gap-' + n);
    links.push(n);
  }
  const button = 'min-w-9 min-h-9 rounded-lg border px-2 text-xs font-bold disabled:opacity-40 ';
  const normal = button + 'border-neutral-200 bg-white text-brand-green-dark hover:bg-emerald-50';
  return <nav aria-label="Member pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 px-4 py-3">
    <span aria-live="polite" className="text-xs text-neutral-600">
      {total ? (page-1)*size+1 : 0}–{Math.min(page*size,total)} of {total}
    </span>
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" aria-label="Previous page" className={normal} disabled={page<=1} onClick={()=>onPage(page-1)}>‹</button>
      {links.map(n => typeof n === 'string' ? <span aria-hidden="true" key={n}>…</span> :
        <button key={n} type="button" aria-label={'Page '+n} aria-current={page===n?'page':undefined}
          className={page===n ? button+'border-brand-green bg-brand-green text-white' : normal}
          onClick={()=>onPage(n)}>{n}</button>)}
      <button type="button" aria-label="Next page" className={normal} disabled={page>=last} onClick={()=>onPage(page+1)}>›</button>
    </div>
  </nav>;
}

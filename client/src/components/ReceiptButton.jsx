import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../lib/api.js';
import { getToken } from '../lib/session.js';

function download(url, name) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

// Render the issued PDF itself so signatures, QR codes and the exported image match.
async function renderPages(blob) {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdf.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise;
  const pages = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: 3 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      pages.push(canvas);
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}

function savePng(pages, name) {
  const output = document.createElement('canvas');
  output.width = Math.max(...pages.map((p) => p.width));
  output.height = pages.reduce((sum, p) => sum + p.height, 0);
  let top = 0;
  for (const page of pages) {
    output.getContext('2d').drawImage(page, 0, top);
    top += page.height;
  }
  download(output.toDataURL('image/png'), name + '.png');
}

function Preview({ path, number, card, close }) {
  const dialog = useRef(null);
  const [file, setFile] = useState(null);
  const [message, setMessage] = useState('Preparing preview…');
  const page = file?.pages[0];
  const title = card ? 'Volunteer ID card' : number;
  const name = card ? 'TNV-ID' : number.replaceAll('/', '-');
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    const controller = new AbortController();
    let url;
    async function load() {
      const res = await api(path, { token: getToken(), signal: controller.signal });
      if (!res.ok || !(res.data instanceof Blob)) throw new Error();
      const pages = await renderPages(res.data);
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(res.data);
      const verify = card ? res.verificationPath : '/verify/donation/' + encodeURIComponent(number);
      setFile({ url, pages, verify: verify && new URL(verify, location.origin).href });
      setMessage('');
    }
    load().catch(() => {
      if (!controller.signal.aborted) setMessage('Unable to preview this document. Close and try again.');
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
      el.close();
    };
  }, [path, number, card]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(file.verify);
      setMessage('Verification link copied.');
    } catch {
      setMessage(file.verify);
    }
  }

  return createPortal(
    <>
      <dialog
        ref={dialog}
        aria-label={title}
        onCancel={close}
        className="rounded-2xl w-[min(94vw,800px)] p-0 backdrop:bg-black/60 text-neutral-800"
      >
        <div className="flex flex-col max-h-[88dvh]">
          <header className="flex justify-between items-center p-4 text-brand-green-dark font-bold">
            {title}
            <button type="button" onClick={close} aria-label="Close preview" className="px-3 text-xl">
              ×
            </button>
          </header>
          <div className="overflow-auto bg-neutral-100 p-3 space-y-3">
            {file?.pages.map((page, i) => (
              <canvas
                key={i}
                width={page.width}
                height={page.height}
                aria-label={title + ' page ' + (i + 1)}
                ref={(el) => el?.getContext('2d').drawImage(page, 0, 0)}
                className={'w-full mx-auto shadow-sm ' + (card ? 'max-w-sm' : '')}
              />
            ))}
          </div>
          {message && (
            <p role="status" className="break-all p-3 text-sm">
              {message}
            </p>
          )}
          {file && (
            <footer className="flex flex-wrap gap-2 p-4 text-xs font-bold [&>button]:rounded-lg [&>button]:border [&>button]:px-3 [&>button]:py-2">
              <button
                type="button"
                className="bg-brand-green text-white"
                onClick={() => download(file.url, name + '.pdf')}
              >
                Download PDF
              </button>
              <button type="button" onClick={() => savePng(file.pages, name)}>
                Download PNG
              </button>
              <button
                type="button"
                disabled={!file.verify}
                title={file.verify ? undefined : 'No verification link was issued for this ID'}
                className="disabled:opacity-50"
                onClick={copy}
              >
                Copy Verification Link
              </button>
              <button type="button" onClick={() => window.print()}>
                Print
              </button>
            </footer>
          )}
        </div>
      </dialog>
      <style>{`@media print {
      ${page && !card ? `@page { size: ${page.width / 3}pt ${page.height / 3}pt; margin:0 }` : ''}
      body:has(> .tnv-print) > :not(.tnv-print) { display:none!important }
      body:has(> .tnv-print), html:has(.tnv-print) { overflow:visible!important; height:auto!important; margin:0 }
      .tnv-print { display:block!important }
      .tnv-print canvas { display:block; width:100%; height:auto; max-height:${card ? '95vh' : '100vh'}; object-fit:contain; break-inside:avoid }
      .tnv-print canvas + canvas { break-before:page }
    }`}</style>
      <div className="tnv-print hidden">
        {file?.pages.map((page, i) => (
          <canvas
            key={i}
            width={page.width}
            height={page.height}
            ref={(el) => el?.getContext('2d').drawImage(page, 0, 0)}
          />
        ))}
      </div>
    </>,
    document.body
  );
}

export default function ReceiptButton({ number, cardId, pdfUrl, children, onClick, ...props }) {
  const [open, setOpen] = useState(false);
  const path =
    pdfUrl ||
    (cardId
      ? '/api/id-card/' + encodeURIComponent(cardId) + '.pdf'
      : '/api/receipts/' + encodeURIComponent(number) + '.pdf');
  return (
    <>
      <button
        {...props}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (!number && !cardId) return onClick?.(e);
          setOpen(true);
        }}
      >
        {children}
      </button>
      {open && <Preview path={path} number={number} card={Boolean(cardId)} close={() => setOpen(false)} />}
    </>
  );
}

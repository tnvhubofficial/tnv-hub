import { useEffect, useRef, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { eventQrGenerator } from '../utils/eventQrGenerator';

function download(file, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export function EventQRButton({ event, compact = false }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        title="Share / Download QR"
        aria-label={'Share / Download QR for ' + event.title}
        className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-brand-green-dark shadow-sm hover:bg-amber-300"
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 13v4h4v4m-5 0h2m3-7h3v4" />
        </svg>
        {!compact && 'Share / Download QR'}
      </button>
      {open && createPortal(<EventQRModal event={event} close={() => setOpen(false)} />, document.body)}
    </>
  );
}
export default function EventQRModal({ event, close }) {
  const ref = useRef(null);
  const [files, setFiles] = useState(null);
  const [notice, setNotice] = useState('');
  const { id, title, start_date, start_time, district, venue } = event;
  const details = useMemo(
    () => ({ id, title, start_date, start_time, district, venue }),
    [id, title, start_date, start_time, district, venue],
  );
  const blocked =
    event.isPublished === false ||
    ['Draft', 'Pending Approval', 'Rejected', 'Cancelled'].includes(event.status);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let active = true,
      preview;
    setFiles(null);
    if (!blocked)
      eventQrGenerator(details)
        .then((data) => {
          if (active) {
            preview = URL.createObjectURL(data.card);
            setFiles({ ...data, preview });
          }
        })
        .catch(() => setNotice('Could not prepare this QR code. Please reopen to try again.'));
    return () => {
      active = false;
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [details, blocked]);
  const filename = 'TNV-' + event.id;
  async function share() {
    const file = new File([files.card], filename + '-Card.png', { type: 'image/png' });
    const payload = { files: [file], text: files.invite, url: files.url };
    try {
      if (navigator.canShare?.(payload)) return await navigator.share(payload);
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
    window.open(
      'https://wa.me/?text=' + encodeURIComponent(files.invite + '\n' + files.url),
      '_blank',
      'noopener,noreferrer',
    );
  }
  return (
    <dialog
      ref={ref}
      aria-label="Share event QR"
      className="m-auto max-h-[94dvh] w-[94vw] max-w-lg overflow-y-auto rounded-3xl bg-white p-4 text-brand-green-dark backdrop:bg-black/60"
      onCancel={close}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="flex items-center justify-between gap-3 mb-3">
        <h2 className="font-bold break-words min-w-0">{event.title}</h2>
        <button className="px-3 py-2 text-sm font-bold" onClick={close}>
          Close
        </button>
      </header>
      {blocked ? (
        <p className="bg-amber-50 text-amber-900 rounded-xl p-4 font-bold">
          Event is Unpublished — Public QR link is currently inactive
        </p>
      ) : files ? (
        <>
          <img className="mx-auto max-h-[52dvh] rounded-xl" alt="Event QR card" src={files.preview} />
          <div className="grid grid-cols-2 mt-3 gap-2 text-xs font-bold [&>button]:border [&>button]:rounded-xl [&>button]:p-3">
            <button
              className="bg-amber-400"
              onClick={() => download(files.card, filename + '-Card.png')}
            >
              Download QR Card
            </button>
            <button onClick={() => download(files.raw, filename + '-QR.png')}>
              Download QR Only (Print)
            </button>
            <button onClick={() => download(files.svg, filename + '-QR.svg')}>Download QR SVG</button>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(files.url);
                  setNotice('Event link copied.');
                } catch {
                  window.prompt('Copy event link', files.url);
                }
              }}
            >
              Copy Event Link
            </button>
            <button className="col-span-2 bg-brand-green text-white" onClick={share}>
              Share on WhatsApp
            </button>
          </div>
        </>
      ) : (
        !notice && 'Preparing QR…'
      )}
      <p role="status" className="text-center text-xs">
        {notice}
      </p>
    </dialog>
  );
}

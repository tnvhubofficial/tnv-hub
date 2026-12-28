import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getToken } from '../lib/session.js';

const chapters = {
  volunteer: [['Event', 0], ['Registration', 8.94], ['QR pass', 28.18], ['Polls', 38.26], ['Checkout', 74.09], ['Certificate', 99.09]],
  admin: [['Events', 0], ['Polls', 23.18], ['Scanner', 75.61], ['Checkout', 98.94], ['Certificates', 116.97]]
};
const titles = { volunteer: 'Volunteer guide', admin: 'Admin guide' };

function GuideDialog({ audience, close }) {
  const dialog = useRef(null);
  const video = useRef(null);
  const [media, setMedia] = useState(null);
  const [error, setError] = useState('');
  const title = titles[audience];
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    const controller = new AbortController();
    const urls = [];
    async function load() {
      const files = {};
      await Promise.all(['mp4', 'vtt', 'pptx'].map(async ext => {
        if (audience !== 'admin') {
          files[ext] = '/guides/' + audience + '.' + ext;
          return;
        }
        const res = await fetch('/api/admin/guides/admin.' + ext, {
          headers: { Authorization: 'Bearer ' + getToken() }, signal: controller.signal
        });
        if (!res.ok) throw new Error('Unable to load the admin guide. Check your admin session and try again.');
        const blob = await res.blob();
        if (controller.signal.aborted) return;
        files[ext] = URL.createObjectURL(blob);
        urls.push(files[ext]);
      }));
      if (!controller.signal.aborted) setMedia(files);
    }
    load().catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => {
      controller.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
      el.close();
    };
  }, [audience]);
  return createPortal(
    <dialog ref={dialog} aria-label={title} onCancel={close}
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}
      className="m-auto max-h-[92dvh] w-[min(94vw,30rem)] overflow-y-auto rounded-2xl bg-white p-4 text-left text-neutral-ink shadow-xl backdrop:bg-black/60 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">{title}</h2>
          <p className="text-xs text-neutral-muted">Tamil narration · English captions</p>
        </div>
        <button type="button" onClick={close} className="rounded-xl bg-neutral-100 px-4 py-2 text-sm font-bold">Close</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!media && !error && <p role="status">Loading guide…</p>}
      {media && <>
        <video ref={video} controls playsInline preload="metadata" aria-label={title}
          className="mx-auto aspect-[9/16] w-full max-h-[55dvh] object-contain rounded-lg bg-black" src={media.mp4}
          onError={() => setError('Unable to play the video. Download it to watch offline.')}>
          <track kind="captions" src={media.vtt} label="English" srcLang="en" />
        </video>
        <div className="mt-3 flex flex-wrap gap-2">
          {chapters[audience].map(([name, time]) => (
            <button key={name} type="button" className="rounded-lg bg-brand-green-tint px-3 py-2 text-xs font-semibold text-brand-green-dark"
              onClick={() => { video.current.currentTime = time; video.current.play().catch(() => {}); }}>{name}</button>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-4 text-sm font-bold text-brand-green-dark underline">
          {media.pptx && <a href={media.pptx} download={'TNV-' + audience + '.pptx'}>Download PowerPoint</a>}
          <a href={media.mp4} download={'TNV-' + audience + '-Tamil.mp4'}>Download Tamil video</a>
        </div>
      </>}
    </dialog>, document.body
  );
}

export default function EventGuide({ audience = 'volunteer' }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
      className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100">
      <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <circle cx="10" cy="10" r="8.25" />
        <path d="M10 9v5M10 6v.25" strokeLinecap="round" />
      </svg>
      {titles[audience]} · தமிழ்
      <span aria-hidden="true">←</span>
    </button>
    {open && <GuideDialog audience={audience} close={() => setOpen(false)} />}
  </>;
}

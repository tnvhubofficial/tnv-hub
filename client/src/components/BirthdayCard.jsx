import { useState, useEffect } from 'react';
import { api } from '../lib/api';
import { getToken } from '../lib/session';

export default function BirthdayCard({ image, member }) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!member) return;
    let active = true;
    api('/api/admin/mail/birthday/preview', {
      method: 'POST',
      token: getToken(),
      body: { profile_id: member.id, year: member.date.getFullYear() },
    }).then((res) => {
      if (active) setPreview(res.data?.image || false);
    });
    return () => {
      active = false;
    };
  }, [member]);
  const file = image || preview;
  if (!file)
    return (
      <p className="bg-white rounded-xl p-6">
        {preview === false ? 'Unable to load birthday card.' : 'Preparing birthday card…'}
      </p>
    );
  const src = 'data:image/png;base64,' + file.content;
  function download() {
    const link = document.createElement('a');
    link.download = file.filename;
    link.href = src;
    link.click();
  }
  async function share() {
    try {
      const files = [
        new File([Uint8Array.from(atob(file.content), (x) => x.charCodeAt(0))], file.filename, {
          type: 'image/png',
        }),
      ];
      if (navigator.canShare?.({ files }))
        return await navigator.share({ files, title: 'Happy Birthday from Tamil Nadu Volunteers' });
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
    download();
  }
  return (
    <div className="mx-auto max-w-3xl">
      <img
        className="w-full rounded-xl shadow-sm"
        width="1200"
        height="675"
        alt="Personalized birthday wishes from Tamil Nadu Volunteers"
        src={src}
      />
      {image && (
        <div className="flex flex-wrap gap-2 mt-3 text-xs font-bold">
          <button className="rounded-xl bg-brand-yellow text-brand-green-dark p-3" onClick={download}>
            Download Birthday Card (PNG)
          </button>
          <button className="rounded-xl bg-brand-green text-white p-3" onClick={share}>
            Share Card
          </button>
        </div>
      )}
    </div>
  );
}

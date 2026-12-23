import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export function notify(message, error = false) {
  window.dispatchEvent(new CustomEvent('tnv:feedback', { detail: { message, error } }));
}

export function Toast() {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    const show = e => setNotice(e.detail);
    window.addEventListener('tnv:feedback', show);
    return () => window.removeEventListener('tnv:feedback', show);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return createPortal(
    <div role={notice.error ? 'alert' : 'status'} data-toast=""
      className={'fixed top-4 right-[4vw] sm:right-5 z-[100000] flex w-max max-w-[92vw] items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-lg sm:max-w-md ' + (notice.error ? 'bg-red-800' : 'bg-emerald-800')}>
      <span aria-hidden="true">{notice.error ? '!' : '✓'}</span>
      <span className="min-w-0 break-words">{notice.message}</span>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notification" className="px-2 text-xl">×</button>
    </div>, document.body);
}

export function revealInvalid(form) {
  const field = form?.querySelector('[aria-invalid="true"], [data-invalid] :is(input,select,textarea), :is(input,select,textarea).border-red-400');
  const target = field || form?.querySelector('[role="alert"]');
  const details = target?.closest('details');
  if (details) details.open = true;
  if (target?.getAttribute('role') === 'alert') target.tabIndex = -1;
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  return target;
}

// Success must be explicit. A submit handler can also return early for a wizard step or cancellation.
export default function FeedbackForm({ onSubmit, children, successMessage = 'Saved successfully.', ...props }) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [fieldError, setFieldError] = useState(null);
  const highlight = (field, message) => {
    if (fieldError && fieldError.field !== field) fieldError.field.removeAttribute('aria-invalid');
    field.setAttribute('aria-invalid', 'true');
    setFieldError({ field, message });
  };
  const invalid = e => {
    e.preventDefault();
    const field = e.target;
    if (field !== field.form.querySelector(':invalid')) return;
    highlight(field, field.validationMessage);
    notify(field.validationMessage, true);
    revealInvalid(field.form);
  };
  const clear = e => {
    setResult(null);
    if (fieldError?.field === e.target && e.target.validity.valid) {
      e.target.removeAttribute('aria-invalid');
      setFieldError(null);
    }
  };
  const submit = async e => {
    e.preventDefault();
    if (pending.current) return;
    const form = e.currentTarget;
    const button = e.nativeEvent.submitter;
    if (button) button.disabled = true;
    pending.current = true;
    setBusy(true);
    setResult(null);
    let response;
    try {
      response = await onSubmit(e);
    } catch {
      response = { ok: false, error: 'Unable to save. Please try again.' };
    } finally {
      if (button) button.disabled = false;
      pending.current = false;
      setBusy(false);
    }
    requestAnimationFrame(() => {
      if (response?.ok === true) {
        notify(successMessage);
        setResult({ message: successMessage });
        return;
      }
      const data = response?.data;
      const key = data?.field || Object.keys(data?.fieldErrors || {})[0];
      const input = key && form.elements.namedItem(key);
      const reason = data?.fieldErrors?.[key] || data?.error;
      if (input?.tagName && input.type !== 'hidden' && reason && input.getAttribute('aria-invalid') !== 'true') {
        highlight(input, reason);
      }
      const target = revealInvalid(form);
      const alert = form.querySelector('[role="alert"]');
      const message = reason || response?.error || alert?.textContent ||
        (target ? 'Please correct the highlighted fields.' : response?.ok === false ? 'Unable to save. Please try again.' : '');
      if (message) {
        notify(message, true);
        setResult({ message, error: true });
      }
    });
  };
  return (
    <form {...props} onSubmit={submit} aria-busy={busy} onInvalid={invalid} onInputCapture={clear}>
      {children}
      {fieldError?.field.parentElement && createPortal(<p role="alert" className="text-sm text-red-700">{fieldError.message}</p>, fieldError.field.parentElement)}
      {result && <output className={'col-span-full block px-2 py-1 text-sm font-semibold ' + (result.error ? 'text-red-700' : 'text-emerald-800')}>{result.message}</output>}
    </form>
  );
}

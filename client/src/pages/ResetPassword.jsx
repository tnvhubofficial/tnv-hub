import FeedbackForm from '../components/form/Feedback.jsx';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';

export default function ResetPassword({activation=false}) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = activation ? window.location.hash.slice(1) : searchParams.get('token') || '';
  const [language,setLanguage]=useState(searchParams.get('lang')==='ta'?'ta':'en');
  const [invitation,setInvitation]=useState(null);
  const ta=activation&&language==='ta';
  const message=invitation?.[language];
  useEffect(()=>{
    if(!activation||!token||!searchParams.has('lang'))return;
    let active=true;
    api('/api/migration/invitation-view',{method:'POST',body:{token}}).then(res=>{
      if(active&&res.ok)setInvitation(res.data);
    });
    return ()=>{active=false};
  },[activation,token,searchParams]);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [success, setSuccess] = useState(false);

  const validateField = (name, p = password, cp = confirmPassword) => {
    if (name === 'password') return p.length < 8 ? 'Password must be at least 8 characters long.' : '';
    if (name === 'confirmPassword') return cp !== p ? 'New password and confirm password do not match.' : '';
    return '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!token) {
      setError('Reset link is missing or invalid. Please request a new password reset.');
      return;
    }

    const pErr = validateField('password', password, confirmPassword);
    const cpErr = validateField('confirmPassword', password, confirmPassword);
    setFieldErrors({ password: pErr, confirmPassword: cpErr });
    if (pErr || cpErr) {
      document.getElementById(pErr ? 'reset-password' : 'reset-confirm-password')?.focus();
      return;
    }

    setLoading(true);
    const res = await api(activation ? '/api/migration/activate' : '/api/auth/reset-password', {
      method: 'POST',
      body: { token, password }
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.data?.error || 'Failed to update password. Please request a new reset link.');
      return;
    }
    setSuccess(true);
    setTimeout(() => navigate('/login'), 2000);
    return res;
  };

  return (
    <div className="min-h-screen bg-neutral-light flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link to="/" className="inline-block">
          <img src="/tnv-logo.png" alt="TNV Logo" className="h-16 w-16 mx-auto rounded-full bg-white shadow-sm p-1" />
        </Link>
        {activation&&!success&&<div className="my-4">
          <div className="inline-flex gap-1 bg-white p-1 border rounded-xl" role="group" aria-label="Language">
            {Object.entries({ta:'தமிழ்',en:'English'}).map(([code,label])=>
              <button type="button" key={code} lang={code} aria-pressed={language===code} onClick={()=>setLanguage(code)}
                className={'px-4 py-2 rounded-lg font-semibold '+(language===code?'bg-brand-green-dark text-white':'text-neutral-700')}>{label}</button>)}
          </div>
          {message&&<article lang={language} className="text-left bg-white p-5 rounded-xl shadow-sm mt-4 text-sm leading-relaxed break-words space-y-4">
            <h2 className="text-lg font-bold">{message.heading}</h2>
            <p className="whitespace-pre-line">{message.message}</p>
            <a className="inline-block bg-brand-green-dark text-white rounded-lg px-4 py-2" href={window.location.hash}
              onClick={e=>{e.preventDefault();document.getElementById('reset-password')?.focus()}}>{message.button}</a>
            <p className="whitespace-pre-line">{message.closing}</p><p>{message.footer}</p>
          </article>}
        </div>}
        <h1 className="mt-4 text-2xl sm:text-3xl font-extrabold text-neutral-ink font-display">
          {ta ? 'கணக்கைச் செயல்படுத்தவும்' : activation ? 'Activate your account' : 'Set New Password'}
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          {ta?'உங்கள் கணக்கிற்கு வலுவான கடவுச்சொல்லை அமைக்கவும்.':'Create a strong password for your Tamil Nadu Volunteers account.'}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-sm border border-neutral-200 rounded-2xl sm:px-10">
          {success ? (
            <div className="text-center">
              <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                </svg>
              </div>
        <h2 className="text-lg font-bold text-neutral-ink">{ta?'கணக்கு செயல்படுத்தப்பட்டது':activation ? 'Account activated' : 'Password Reset Successfully!'}</h2>
              <p className="mt-2 text-xs text-neutral-600">
                Redirecting you to the sign in portal...
              </p>
            </div>
          ) : (
            <FeedbackForm successMessage="Password updated." onSubmit={handleSubmit} noValidate className="space-y-4">
              {error && (
                <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="reset-password" className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                  {ta?'புதிய கடவுச்சொல் (குறைந்தது 8 எழுத்துகள்)':'New Password (min 8 chars)'}
                </label>
                <input
                  id="reset-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) setFieldErrors(p => ({ ...p, password: '' }));
                  }}
                  onBlur={() => setFieldErrors(p => ({ ...p, password: validateField('password') }))}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'reset-password-error' : undefined}
                  className={`w-full px-3.5 py-2.5 rounded-xl border focus:ring-2 text-sm ${fieldErrors.password ? 'border-status-no-answer focus:ring-status-no-answer/40' : 'border-neutral-300 focus:ring-brand-green'}`}
                />
                {fieldErrors.password && <p id="reset-password-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{fieldErrors.password}</p>}
              </div>

              <div>
                <label htmlFor="reset-confirm-password" className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                  {ta?'புதிய கடவுச்சொல்லை மீண்டும் உள்ளிடவும்':'Confirm New Password'}
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (fieldErrors.confirmPassword) setFieldErrors(p => ({ ...p, confirmPassword: '' }));
                  }}
                  onBlur={() => setFieldErrors(p => ({ ...p, confirmPassword: validateField('confirmPassword') }))}
                  aria-invalid={Boolean(fieldErrors.confirmPassword)}
                  aria-describedby={fieldErrors.confirmPassword ? 'reset-confirm-error' : undefined}
                  className={`w-full px-3.5 py-2.5 rounded-xl border focus:ring-2 text-sm ${fieldErrors.confirmPassword ? 'border-status-no-answer focus:ring-status-no-answer/40' : 'border-neutral-300 focus:ring-brand-green'}`}
                />
                {fieldErrors.confirmPassword && <p id="reset-confirm-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{fieldErrors.confirmPassword}</p>}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full btn bg-brand-green text-white hover:bg-brand-green-dark rounded-xl py-2.5 text-sm font-bold shadow-sm transition-all"
              >
                {loading ? 'Updating Password...' : ta ? 'கடவுச்சொல்லை அமைத்து செயல்படுத்தவும்' : activation ? 'Set password and activate' : 'Save New Password'}
              </button>
            </FeedbackForm>
          )}
        </div>
      </div>
    </div>
  );
}

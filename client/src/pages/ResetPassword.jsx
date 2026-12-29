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
    if(!activation||!token)return;
    let active=true;
    api('/api/migration/invitation-view',{method:'POST',body:{token}}).then(res=>{
      if(!active)return;
      if(res.ok)setInvitation(res.data);
      else if(res.status===400||res.status===403)setInvitation({invalid:true});
    });
    return ()=>{active=false};
  },[activation,token,searchParams]);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [success, setSuccess] = useState(false);

  const [renewed,setRenewed]=useState(false);
  async function renew(){
    setLoading(true);setError('');
    try{
      const res=await api('/api/migration/renew-invitation',{method:'POST',body:{token,language},timeoutMs:30000});
      if(res.ok)setRenewed(true);
      else setError(ta?'இப்போது அனுப்ப முடியவில்லை. 10 நிமிட இடைவெளியில், 24 மணி நேரத்தில் 3 முறை வரை முயற்சிக்கலாம்.':res.data?.error||'Please try again later.');
    }finally{setLoading(false)}
  }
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
      if(activation&&res.status===410){setInvitation({expired:true});return}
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
          {invitation?.invalid?(ta?'இந்த இணைப்பு செல்லாது அல்லது ஏற்கனவே பயன்படுத்தப்பட்டது.':'This link is invalid or has already been used.'):invitation?.expired?(ta?'இந்த இணைப்பு காலாவதியாகிவிட்டது.':'Your activation link has expired.'):ta?'உங்கள் கணக்கிற்கு வலுவான கடவுச்சொல்லை அமைக்கவும்.':'Create a strong password for your Tamil Nadu Volunteers account.'}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-sm border border-neutral-200 rounded-2xl sm:px-10">
          {invitation?.invalid ? <p className="text-sm" lang={language}>
            {ta?'சமீபத்திய மின்னஞ்சலில் உள்ள இணைப்பைப் பயன்படுத்தவும். கணக்கு ஏற்கனவே செயல்படுத்தப்பட்டிருந்தால் ':'Open the link in your latest invitation. If you already activated your account, '}
            <Link className="underline font-semibold" to="/login">{ta?'உள்நுழையவும்':'sign in'}</Link>.
          </p> : invitation?.expired ? <div className="space-y-4 text-sm" lang={language}>
            {renewed?<p role="status">{ta?'புதிய இணைப்பு அனுப்பப்பட்டது. உங்கள் மின்னஞ்சலைச் சரிபார்க்கவும்.':'New link sent. Check your inbox and spam folder. Use the latest email to activate your account.'}</p>:<>
              <p>{ta?'புதிய இணைப்பு உங்கள் பதிவு செய்யப்பட்ட மின்னஞ்சல் முகவரிக்கு அனுப்பப்படும். அது 30 நாட்களுக்குச் செல்லுபடியாகும்.':'We’ll email a new 30-day link to your registered address. You don’t need admin approval to request it.'}</p>
              <p>{ta?'10 நிமிடங்களுக்கு ஒரு முறை, 24 மணி நேரத்தில் 3 முறை வரை கோரலாம்.':'One request every 10 minutes, up to 3 in 24 hours.'}</p>
              <button className="w-full rounded-xl bg-brand-green-dark text-white p-3 disabled:opacity-50" disabled={loading} onClick={renew}>{ta?'புதிய இணைப்பை அனுப்பவும்':'Send new activation link'}</button>
              {error&&<p role="alert">{error}</p>}
            </>}
          </div> : success ? (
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

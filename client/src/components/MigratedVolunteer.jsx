import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { getToken } from '../lib/session.js';

const labels = {
  full_name:'Full name',phone:'Mobile number',dob:'Date of birth',gender:'Gender',marital_status:'Marital status',
  blood_group:'Blood group',father_or_husband_name:'Father or husband name',emergency_relationship:'Emergency contact relationship',
  emergency_phone:'Emergency contact number',address:'Address',district_id:'District',pincode:'Pincode',occupation:'Occupation',
  employer_name:'Employer',qualification:'Qualification',previous_experience:'Previous experience',motivation:'Why I volunteer',
  skills:'Skills (separate with commas)',mode_of_work:'Mode of volunteering',availability_days:'Available days',availability_hours:'Available hours'
};
const card='bg-white border border-brand-green-tint rounded-2xl p-5 sm:p-6 space-y-4 text-sm text-neutral-ink shadow-sm';
const btn='px-4 py-2 rounded-xl bg-brand-green-dark text-white font-bold disabled:opacity-40 hover:brightness-110';
const secondary='px-3 py-2 rounded-xl border border-brand-green-tint font-semibold text-brand-green-dark';
const field='block w-full bg-white rounded-lg mt-1 px-3 py-2 border border-neutral-300 focus:ring-2 focus:ring-brand-green/30';
const heading='font-display text-lg font-bold text-brand-green-dark';
function usePortal(section) {
  const [data,setData]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  async function load(body) {
    setBusy(true);
    const res=await api('/api/migration/'+section,{token:getToken(),method:body?'POST':'GET',body,timeoutMs:body?120000:30000});
    setBusy(false);
    if(!res.ok){setMessage(res.data?.error||'Could not load the latest status. Refresh before retrying.');return null}
    if(!body||section==='profile')setData(res.data);
    return res.data;
  }
  useEffect(()=>{load()},[section]);
  return {data,busy,message,setMessage,load};
}
export function PreviousSiteBadge(){
  return <span className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-950"><span className="h-2 w-2 rounded-full bg-amber-600"/>Registered on the previous website</span>
}
const display=(k,v,ds)=> (k==='district_id'?ds.find(d=>String(d.id)===v)?.name:v)||'Not filled';
function Diff({item,districts}){
  return <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="text-neutral-600"><th>Field</th><th>Current</th><th>Requested</th></tr></thead>
    <tbody>{Object.entries(item.changes).map(([k,v])=><tr className="border-t align-top break-words" key={k}><th className="pr-3 py-2">{labels[k]}</th><td className="py-2 pr-3">{display(k,item.before[k],districts)}</td><td className="py-2 font-semibold text-brand-green-dark">{display(k,v,districts)}</td></tr>)}</tbody></table></div>
}
export function VolunteerEdits(){
  const {data,busy,message,setMessage,load}=usePortal('profile');
  const [draft,setDraft]=useState(null);
  if(!data?.legacy)return message?<p role="alert">{message}</p>:null;
  const {current,request,districts,expiry}=data;
  const pending=['pending','applying'].includes(request?.state);
  const due=expiry&&expiry<=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  async function submit(e){
    e.preventDefault();setMessage('');
    const changes=Object.fromEntries(Object.entries(draft).filter(([k,v])=>v!==current[k]));
    if(await load({changes}))setDraft(null);
  }
  return <section className={card}>
    <div className="flex flex-wrap gap-3 justify-between items-center"><PreviousSiteBadge/>
      {!pending&&!draft&&<button className={btn} onClick={()=>{setMessage('');setDraft({...current})}}>Edit portfolio</button>}</div>
    {expiry&&<p className="font-medium">Previous membership {due?'expired':'valid until'} {expiry}. {due&&'Check Membership & Renewal for your current status.'}</p>}
    {pending?<><p role="status" className="font-bold text-amber-800">Pending admin approval</p><Diff item={request} districts={districts}/></>:request&&<p role="status">Last request {request.state}. {request.note}</p>}
    {message&&<p role="alert" className="text-red-800">{message}</p>}
    {draft?<form className="space-y-4" onSubmit={submit}>
      <p>Only changed fields are sent for review. Your current details stay in place until approval.</p>
      <div className="grid gap-3 sm:grid-cols-2">{Object.entries(labels).map(([k,label])=>{
        const props={className:field,value:draft[k]||'',onChange:e=>setDraft({...draft,[k]:e.target.value}),required:!!current[k]};
        return <label key={k} className="font-medium">{label}
          {k==='district_id'?<select {...props}><option value="">Choose a district</option>{districts.map(d=><option value={d.id} key={d.id}>{d.name}</option>)}</select>:
          ['address','motivation','previous_experience'].includes(k)?<textarea {...props}/>:
          <input {...props} placeholder="Not filled" type={k==='dob'?'date':k.includes('phone')?'tel':'text'}/>}</label>
      })}</div>
      <div className="flex gap-2"><button disabled={busy} className={btn}>Submit for approval</button><button type="button" className={secondary} disabled={busy} onClick={()=>{setDraft(null);setMessage('')}}>Cancel</button></div>
    </form>:<details><summary className="cursor-pointer font-semibold text-brand-green-dark">Review my registration details</summary>
      <dl className="mt-4 grid sm:grid-cols-2 gap-3">{Object.entries(labels).map(([k,label])=><div key={k}><dt className="text-xs text-neutral-600">{label}</dt><dd className="break-words">{display(k,current[k],districts)}</dd></div>)}</dl>
    </details>}
  </section>
}
export function ReviewEdits({onChange}){
  const {data,busy,message,setMessage,load}=usePortal('reviews');
  const [notes,setNotes]=useState({});
  async function decide(item,decision){
    setMessage('');
    if(await load({id:item.id,revision:item.revision,decision,note:notes[item.id]})){
      setMessage(decision==='approve'?'Changes approved.':'Request rejected.');
      await load();onChange();
    }
  }
  return <section className="space-y-4">
    <div className={card}><div className="flex items-center justify-between"><h2 className={heading}>Portfolio approvals</h2><button className={secondary} disabled={busy} onClick={()=>{setMessage('');load()}}>Refresh</button></div>
    <p>Review corrections from volunteers registered on the previous website. Approving corrections does not release documents.</p>
    <p role="status">{message||(busy?'Loading…':data?.requests.length===0?'No pending requests.':'')}</p></div>
    {data?.requests.map(item=><article className={card} key={item.revision}>
      <h3 className={heading}>{item.name}</h3><p className="text-xs">{new Date(item.at).toLocaleString('en-IN')}</p>
      <Diff item={item} districts={data.districts}/>
      <label>Note for volunteer<input className={field} maxLength={300} value={notes[item.id]||''} onChange={e=>setNotes({...notes,[item.id]:e.target.value})}/></label>
      <div className="flex gap-2">{item.state==='applying'?'Applying changes…':<><button className={btn} disabled={busy} onClick={()=>decide(item,'approve')}>Approve changes</button><button disabled={busy} className={secondary} onClick={()=>decide(item,'reject')}>Reject</button></>}</div>
    </article>)}
  </section>
}
export function ActivationBatches(){
  const {data,busy,message,setMessage,load}=usePortal('invitations');
  const [size,setSize]=useState(5),[retry,setRetry]=useState(false),[preview,setPreview]=useState(null);
  const groups=data?.groups,mail=data?.mail;
  const next=groups?(retry?groups.retry:groups.ready).slice(0,Math.min(size,mail.remaining_today)):[];
  async function send(){
    const ids=preview.map(p=>p.id);setPreview(null);setMessage('');
    const result=await load({ids,retry});
    if(result)setMessage(result.sent+' sent · '+result.failed+' failed');
    await load();
  }
  return <section className={card+' mb-5'}>
    <div className="flex gap-3 justify-between items-center"><h2 className={heading}>Previous website · Account activation</h2>
      <button className={secondary} disabled={busy} onClick={()=>{setPreview(null);setMessage('');load()}}>Refresh</button></div>
    <p>Each volunteer receives a private password setup link valid for 24 hours. This list excludes restricted accounts.</p>
    {groups&&<>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">{[['Ready',groups.ready.length],['Invited',groups.sent],['Activated',groups.activated],['Retry',groups.retry.length],['Processing',groups.processing],['Restricted',groups.restricted]].map(([label,n])=><div className="rounded-xl bg-neutral-50 border p-3" key={label}><p className="text-xl font-bold text-brand-green-dark">{n}</p>{label}</div>)}</div>
      {!data.enabled?<p className="rounded-lg bg-amber-50 text-amber-950 p-3">Sending disabled. Configure Gmail SMTP in the server environment, then refresh.</p>:<p>{mail.from} · {mail.remaining_today} sends remaining today</p>}
      <div className="flex flex-wrap items-end gap-3">
        <label>Recipients<select className={field} disabled={busy} value={String(retry)} onChange={e=>{setRetry(e.target.value==='true');setPreview(null)}}><option value="false">New invitations</option><option value="true">Failed or expired</option></select></label>
        <label>Batch size<select disabled={busy} className={field} value={size} onChange={e=>{setSize(Number(e.target.value));setPreview(null)}}>{[1,5,10].map(n=><option key={n}>{n}</option>)}</select></label>
        <button disabled={busy||!next.length} className={secondary} onClick={()=>setPreview(next)}>Preview batch</button>
      </div>
      {preview&&<div className="space-y-3 rounded-xl bg-neutral-50 p-4"><ul className="space-y-1">{preview.map(p=><li className="break-all" key={p.id}>{p.name} · {p.email}</li>)}</ul>
        <button className={btn} disabled={busy||!data.enabled} onClick={send}>Send {preview.length} activation {preview.length===1?'email':'emails'}</button> <button className={secondary} onClick={()=>setPreview(null)}>Cancel</button></div>}
    </>}
    <p role="status">{busy?'Working…':message}</p>
  </section>
}

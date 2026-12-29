import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { api } from '../lib/api.js';
import { notify } from './form/Feedback.jsx';
import SearchableCombobox from './form/SearchableCombobox.jsx';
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
function usePortal(section,refreshKey) {
  const [data,setData]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  async function load(body) {
    setBusy(true);
    const res=await api('/api/migration/'+section,{token:getToken(),method:body?'POST':'GET',body,timeoutMs:body?120000:30000});
    setBusy(false);
    if(!res.ok){setMessage(res.data?.error||'Could not load the latest status. Refresh before retrying.');return null}
    if(!body||section==='profile')setData(res.data);
    return res.data;
  }
  useEffect(()=>{load()},[section,refreshKey]);
  return {data,busy,message,setMessage,load};
}
export function PreviousSiteBadge(){
  return <span className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-950"><span className="h-2 w-2 rounded-full bg-amber-600"/>Registered on the previous website</span>
}
const Register=lazy(()=>import('../pages/Register.jsx'));
function display(k,v,ds){
  if(k==='photo_path'&&v)return <img className="w-20 h-24 rounded-lg object-cover" src={v} alt="Portrait"/>;
  if(k==='district_id')return ds.find(d=>String(d.id)===String(v))?.name||'Not filled';
  if(typeof v==='boolean')return v?'Yes':'No';
  if(Array.isArray(v))return v.join(', ')||'Not filled';
  if(v&&typeof v==='object')return Object.entries(v).map(([key,val])=>key+' · '+val).join(', ')||'Not filled';
  return v||'Not filled';
}
function Diff({item,districts}){
  return <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="text-neutral-600"><th>Field</th><th>Current</th><th>Requested</th></tr></thead>
    <tbody>{Object.entries(item.changes).map(([k,v])=><tr className="border-t align-top break-words" key={k}><th className="p-3 capitalize">{labels[k]||k.replaceAll("_"," ")}</th><td className="py-2 pr-3">{display(k,item.before[k],districts)}</td><td className="p-3 font-semibold text-brand-green-dark bg-emerald-50">{display(k,v,districts)}</td></tr>)}</tbody></table></div>
}
function EditDialog({current,close,submit}){
  const dialog=useRef(null);
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={dialog} aria-label="Edit portfolio" onCancel={e=>{e.preventDefault();close()}}
    className="w-[96vw] max-w-5xl max-h-[94dvh] overflow-y-auto overscroll-contain rounded-2xl backdrop:bg-black/50">
    <Suspense fallback={<p className="p-8">Loading registration form…</p>}>
      <Register portfolio={current} onPortfolioSubmit={submit} onCancelEdit={close}/>
    </Suspense>
  </dialog>
}
export function VolunteerEdits({decisionId}){
  const {data,busy,message,load}=usePortal('profile',decisionId);
  const [editing,setEditing]=useState(false);
  if(!data?.legacy)return message?<p role="alert">{message}</p>:null;
  const {current,request}=data;
  const pending=['pending','applying'].includes(request?.state);
  async function submit(registration){
    const result=await api('/api/migration/profile',{method:'POST',token:getToken(),body:{registration}});
    if(!result.ok)return result.data?.error||'Could not submit your changes. Try again.';
    setEditing(false);
    await load();
  }
  return <div className="space-y-2 text-sm">
    <PreviousSiteBadge/>
    {pending?<p role="status" className="font-semibold text-amber-800">Changes submitted · Pending admin approval</p>:<>
      {request&&<p role="status">Last request {request.state}. {request.note&&<span className="block whitespace-pre-wrap break-words">Admin note: {request.note}</span>}</p>}
      <button type="button" disabled={busy} className={btn} onClick={()=>setEditing(true)}>Edit portfolio</button>
    </>}
    {editing&&<EditDialog current={current} close={()=>setEditing(false)} submit={submit}/>}
  </div>
}
export function ReviewEdits({members,onChange,onReview}){
  const {data,busy,message,setMessage,load}=usePortal('reviews');
  const [notes,setNotes]=useState({});
  const [selected,select]=useState(null);
  const details=item=>{
    const m=members.find(m=>m.id===item.id);
    return [m?.district_name,m?.phone,m?.email].filter(Boolean).join(' · ');
  };
  async function decide(item,decision,openReview=false){
    setMessage('');
    if(await load({id:item.id,revision:item.revision,decision,note:notes[item.revision]})){
      notify(decision==='approve'?'Portfolio changes approved.':'Portfolio changes rejected.');
      setNotes({});
      select(null);
      await Promise.all([load(),onChange()]);
      if(openReview)onReview(item.id);
    }
  }
  return <section className="space-y-4">
    <div className={card}><div className="flex items-center justify-between"><h2 className={heading}>Member profile changes</h2><button className={secondary} disabled={busy} onClick={()=>{setMessage('');load()}}>Refresh</button></div>
    <p>Review corrections from volunteers registered on the previous website. Approving corrections does not release documents.</p>
    <p role="status">{message||(busy?'Loading…':data?.requests.length===0?'No pending requests.':'')}</p></div>
    {!selected&&data?.requests.map(item=><button key={item.revision} className={card+' w-full text-left hover:border-brand-green focus-visible:ring-2'} onClick={()=>{select(item.revision);setMessage('')}}>
      <span className="flex flex-wrap items-center justify-between gap-2"><strong className={heading}>{item.name}</strong>
        <span className="font-semibold text-brand-green-dark">Review changes →</span></span>
      <span className="block break-words">{details(item)}</span>
      <span className="block text-xs text-neutral-600">Submitted {new Date(item.at).toLocaleString('en-IN')} · {Object.keys(item.changes).length} fields</span>
    </button>)}
    {selected&&<button className={secondary} disabled={busy} onClick={()=>select(null)}>← Back to list</button>}
    {data?.requests.filter(item=>item.revision===selected).map(item=><article className={card} key={item.revision}>
      <h3 className={heading}>{item.name}</h3><p className="text-xs">{new Date(item.at).toLocaleString('en-IN')}</p>
      <p className="break-words">{details(item)}</p>
      <p>Approve changes to update the portfolio only. Open member review if an interview or appointment is needed.</p>
      <Diff item={item} districts={data.districts}/>
      <label className="block font-semibold">Admin note (optional)
        <textarea rows={3} maxLength={300} disabled={busy} className={field+' font-normal'} value={notes[item.revision]||''} onChange={e=>setNotes({...notes,[item.revision]:e.target.value})}/>
      </label>
      <p className="text-xs text-neutral-600">The volunteer will see your decision and note in their profile and dashboard notifications.</p>
      <div className="flex flex-wrap gap-2">{item.state==='applying'?'Applying changes…':<>
        <button className={btn} disabled={busy} onClick={()=>decide(item,'approve')}>Approve Changes</button>
        <button className={secondary} disabled={busy} onClick={()=>decide(item,'approve',true)}>Approve &amp; Open Profile Review</button>
        <button className={secondary+' text-rose-800'} disabled={busy} onClick={()=>decide(item,'reject')}>Reject Changes</button>
      </>}</div>
    </article>)}
  </section>
}
const batchSizes = [1,5,10,25,50,75,100,200,300,400,500].map(String);
export function ActivationBatches(){
  const {data,busy,message,setMessage,load}=usePortal('invitations');
  const [size,setSize]=useState(10),[retry,setRetry]=useState(false);
  const [search,setSearch]=useState(''),[chosen,setChosen]=useState([]);
  const [preview,setPreview]=useState(null),[working,setWorking]=useState(false);
  const language='en';
  const [draft,setDraft]=useState(null),[saved,setSaved]=useState(null);
  const format=data?.templates?.en;
  const [status,setStatus]=useState(''),[query,setQuery]=useState('');
  const [editing,setEditing]=useState(false);
  const groups=data?.groups, mail=data?.mail;
  const template=draft??saved?.template??format?.template;
  const list=groups?(retry?groups.retry:groups.ready):[];
  const matches=list.filter(p=>(p.name+' '+p.email).toLowerCase().includes(search.trim().toLowerCase()));
  const selection=chosen.length?chosen:matches.slice(0,size);
  const locked=working||busy;
  const valid=template&&Object.values(template).every(v=>v.trim());
  const labels={ready:'Ready',sent:'Invited',activated:'Activated',retry:'Retry',restricted:'Restricted'};
  const lists={...groups,...data?.people};
  const visible=(lists[status]||[]).filter(p=>(p.name+' '+p.email).toLowerCase().includes(query.trim().toLowerCase()));
  function changeBatchSize(value){
    if(!/^\d*$/.test(value))return;
    reset();
    setSize(value===''?'':Math.min(500,Math.max(1,Number(value))));
  }
  const sample=(preview||selection)[0]?.name||'Volunteer';
  const fill=text=>text.trim().replaceAll('{{name}}',()=>sample);
  const reset=()=>{setPreview(null);setMessage('')};
  function toggle(person){
    reset();
    setChosen(old=>old.some(p=>p.id===person.id)?old.filter(p=>p.id!==person.id):[...old,person]);
  }
  async function save(){
    setWorking(true);setMessage('');
    const result=await api('/api/migration/invitation-template',{method:'POST',token:getToken(),
      body:{language,template,version:saved?.version??format.version}});
    if(result.ok){setSaved(result.data);setDraft(null);setEditing(false)}
    setMessage(result.ok?'Email format saved for future batches.':result.data?.error||'Could not save format.');
    setWorking(false);
  }
  async function send(){
    if(locked||!preview?.length||!data.enabled)return;
    const batch=preview;
    setWorking(true);setPreview(null);
    const sendPart=(recipients,previewOnly=false)=>load({ids:recipients.map(p=>p.id),recipients,retry,language,template,previewOnly});
    setMessage('Checking all '+batch.length+' recipients…');
    if(!await sendPart(batch,true)){setWorking(false);return}
    // Keep SMTP requests short enough for a serverless deployment. Never refill from the roster.
    let sent=0,failed=0,stopped=false;
    for(let start=0;start<batch.length;start+=5){
      setMessage('Sending '+(start+1)+'–'+Math.min(start+5,batch.length)+' of '+batch.length+'. Keep this page open.');
      const result=await sendPart(batch.slice(start,start+5));
      if(!result){stopped=true;break}
      sent+=result.sent;failed+=result.failed;
      if(result.failed){stopped=true;break}
    }
    setChosen([]);setSearch('');
    const refreshed=await load();
    setMessage(sent+' sent · '+failed+' failed'+(stopped||!refreshed?' · Refresh and check status before retrying.':''));
    setWorking(false);
  }
  return <section className={card+' mb-5'}>
    <div className="flex gap-3 justify-between items-center"><h2 className={heading}>Previous website · Account activation</h2>
      <button className={secondary} disabled={locked} onClick={()=>{reset();setChosen([]);setSaved(null);setDraft(null);load()}}>Refresh</button></div>
    {groups&&<>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {Object.entries(labels).map(([key,label])=><button key={key} type="button" aria-expanded={status===key}
          onClick={()=>{setStatus(status===key?'':key);setQuery('')}}
          className={'rounded-xl border text-left p-3 hover:bg-emerald-50 '+(status===key?'bg-emerald-50 border-emerald-700':'bg-neutral-50')}>
          <span className="block text-xl font-bold text-brand-green-dark">{lists[key].length}</span>{label}
        </button>)}
      </div>
      {status&&<section className="rounded-xl border p-4 space-y-3" aria-label={labels[status]+' volunteers'}>
        <div className="flex items-center justify-between"><h3 className={heading}>{labels[status]} ({visible.length})</h3>
          <button type="button" className={secondary} onClick={()=>setStatus('')}>Close</button></div>
        <input className={field} aria-label="Search this list" placeholder="Search this list by name or email" value={query} onChange={e=>setQuery(e.target.value)}/>
        <ul className="max-h-72 overflow-y-auto divide-y">{visible.map((p,i)=><li key={p.email+i} className="grid sm:grid-cols-2 gap-1 py-2 break-words">
          <strong>{p.name||'Name unavailable'}</strong><span>{p.email||'Email unavailable'}</span></li>)}</ul>
        {!visible.length&&<p>{query?'No matches.':'No volunteers in this group.'}</p>}
      </section>}
      {!data.enabled?<p className="rounded-lg bg-amber-50 text-amber-950 p-3">Sending disabled. You can still select volunteers, preview emails and save the format.</p>:<p>{mail.from} · {mail.remaining_today} sends remaining today</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        <fieldset className="min-w-0 space-y-3" disabled={locked}>
          <legend className={heading}>Choose volunteers</legend>
          <div className="grid grid-cols-2 gap-2">
            <label>Recipients<select className={field} value={String(retry)} onChange={e=>{reset();setRetry(e.target.value==='true');setChosen([]);setSearch('')}}><option value="false">New invitations</option><option value="true">Failed or expired</option></select></label>
            <div className="min-w-0">
              <label htmlFor="activation-batch-size">Batch size (1–500)</label>
              <SearchableCombobox id="activation-batch-size" inputMode="numeric" className={field}
                options={batchSizes} value={size} disabled={locked||!!chosen.length}
                placeholder="Type or select" onChange={changeBatchSize}
                onBlur={()=>{if(size==='')setSize(1)}}/>
            </div>
          </div>
          <label className="block font-semibold">Search by name or email<input type="search" className={field} placeholder="Enter a name or email address" value={search} onChange={e=>{reset();setSearch(e.target.value)}}/></label>
          <p className="text-neutral-600">{matches.length} matches · Tick names to send only to those volunteers. Selections stay when you search again.</p>
          {chosen.length>0&&<div className="rounded-lg bg-emerald-50 p-3"><button className="float-right underline" onClick={()=>{reset();setChosen([])}}>Clear selection</button>
            <strong>{chosen.length} selected · Maximum 500</strong>
            <div className="max-h-28 overflow-auto mt-2">{chosen.map(p=><button className="block text-left break-all py-1" key={p.id} onClick={()=>toggle(p)}>× {p.email}</button>)}</div></div>}
          <div className="divide-y border rounded-xl max-h-60 overflow-y-auto">{matches.map(p=>{
            const checked=chosen.some(a=>a.id===p.id);
            return <label key={p.id} className={'flex gap-3 items-center p-3 cursor-pointer '+(checked?'bg-emerald-50':'')}><input type="checkbox" checked={checked} disabled={!checked&&chosen.length>=500} onChange={()=>toggle(p)}/>
              <span className="break-all">{p.name}<small className="block text-neutral-600">{p.email}</small></span></label>
          })}{!matches.length&&<p className="p-4">No eligible volunteers match.</p>}</div>
          <button className={secondary} disabled={!selection.length||!valid} onClick={()=>{setPreview([...selection]);setEditing(false);setMessage('')}}>Preview {chosen.length?'selected':'first'} {selection.length} {search&&!chosen.length?'matches':'recipients'}</button>
        </fieldset>
        <fieldset className="min-w-0 rounded-xl bg-neutral-50 p-4 space-y-3" disabled={locked}>
          <div className="flex flex-wrap justify-between gap-2 items-center"><h3 className={heading}>Activation email</h3>
            <button className={secondary} onClick={()=>{reset();setEditing(!editing)}}>{editing?'Show preview':'Edit format'}</button></div>
          {editing?<><p>Use <code>{'{{name}}'}</code> for each volunteer’s name. The private link and expiry notice are automatic.</p>
            {Object.entries({subject:'Subject',message:'Message',button:'Button label',closing:'Sign-off'}).map(([k,label])=>{
              const props={className:field,value:template[k],maxLength:{subject:150,message:3000,button:70,closing:400}[k],onChange:e=>{reset();setDraft({...template,[k]:e.target.value})}};
              return <label className="block" key={k}>{label}{k==='message'||k==='closing'?<textarea rows={k==='message'?14:3} {...props}/>:<input {...props}/>}</label>
            })}
            <button className={btn} disabled={!valid} onClick={save}>Save format</button> <button className={secondary} onClick={()=>{reset();setDraft(format.defaults)}}>Restore default</button>
          </>:<>
            <p className="text-xs text-neutral-600">Preview for {sample}</p>
            <p className="font-bold break-words">{fill(template.subject)}</p>
            <div className="bg-white rounded-xl p-4 space-y-4 border break-words">
              <h3 className={heading}>{format.heading}</h3>
              <p className="whitespace-pre-wrap">{fill(template.message)}</p>
              <span className={btn+' inline-block max-w-full'}>{fill(template.button)}</span>
              <p className="whitespace-pre-wrap">{fill(template.closing)}</p>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-600">{format.footer}</p>
            </div></>}
          {draft&&<p className="text-xs text-amber-900">Unsaved format applies to this batch only.</p>}
        </fieldset>
      </div>
      {preview&&<div className="space-y-3 rounded-xl border p-4"><h3 className={heading}>Confirm {preview.length} recipients</h3>
        <ul className="max-h-48 overflow-auto space-y-1">{preview.map(p=><li className="break-all" key={p.id}>{p.name} · {p.email}</li>)}</ul>
        {preview.length>mail.remaining_today&&<p>Choose fewer recipients to stay within today’s allowance.</p>}
        <button className={btn} disabled={locked||!data.enabled||preview.length>mail.remaining_today} onClick={send}>Send {preview.length} activation {preview.length===1?'email':'emails'}</button> <button className={secondary} disabled={locked} onClick={()=>setPreview(null)}>Cancel</button></div>}
    </>}
    <p role="status">{message||(busy?'Loading…':'')}</p>
  </section>
}

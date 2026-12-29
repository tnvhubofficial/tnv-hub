const crypto = require('node:crypto');
const { siteUrl } = require('../lib/publicDisplay.mjs');
const uuid = /^[a-f0-9-]{36}$/i;
const held = ['Pending activation - email on hold','Previous website inactive - review before activation'];
const eligible = p => p && p.registered_on_previous_site === true && p.blocked === true &&
  p.status === 'pending' && !p.role && held.includes(p.blocked_reason);
const fail = (status, message) => { throw Object.assign(new Error(message), { http: status }); };
const day = 86400000;
const formats={
  ta:{
    heading:'தமிழ்நாடு தன்னார்வலர்கள்',
    footer:`இந்தத் தனிப்பட்ட இணைப்பு 30 நாட்களுக்குச் செல்லுபடியாகும். இதை யாருடனும் பகிர வேண்டாம். காலாவதியான பிறகும் இதைத் திறந்து “புதிய இணைப்பை அனுப்பவும்” என்பதை அழுத்தலாம். புதிய இணைப்பு உங்கள் பதிவு செய்யப்பட்ட மின்னஞ்சல் முகவரிக்கு அனுப்பப்படும். இது உங்கள் கணக்கு இல்லையெனில் இந்த மின்னஞ்சலைப் புறக்கணிக்கவும்.`,
    defaults:{
      subject:'உங்கள் TNV கணக்கைச் செயல்படுத்துங்கள்',
      message:`வணக்கம் {{name}},

தமிழ்நாடு தன்னார்வலர்கள் அமைப்புடன் இணைந்து சேவையாற்றியதற்கு நன்றி. பழைய இணையதளத்தில் நீங்கள் பதிவு செய்த விவரங்களைப் புதிய TNV Hub தளத்திற்கு மாற்றியுள்ளோம். நீங்கள் மீண்டும் பதிவு செய்ய வேண்டியதில்லை.

உங்கள் கணக்கை எப்படிச் செயல்படுத்துவது?

1. இந்த மின்னஞ்சலின் கீழே உள்ள பச்சை நிறப் பொத்தானை அழுத்தி, குறைந்தது 8 எழுத்துகள் கொண்ட புதிய கடவுச்சொல்லை அமைக்கவும்.
2. நீங்கள் பதிவு செய்த மின்னஞ்சல் முகவரியையும் புதிய கடவுச்சொல்லையும் பயன்படுத்தி உள்நுழையவும்.
3. உங்கள் முகப்புப் பக்கத்தில் “Volunteer Profile” பகுதியைத் திறந்து, “Personal Information” பகுதிக்குச் செல்லவும்.
4. விவரங்களைத் திருத்தவோ, “Not filled” எனக் காட்டப்படும் இடங்களை நிரப்பவோ “Edit portfolio” என்பதை அழுத்தவும். பின்னர் “Submit for approval” என்பதை அழுத்தவும்.

நிர்வாகி ஒப்புதல் அளித்த பிறகே மாற்றங்கள் உங்கள் சுயவிவரத்தில் புதுப்பிக்கப்படும். புதிய அடையாள அட்டையையும் நியமனக் கடிதத்தையும் பெற முதன்மை நிர்வாகியின் தனி ஒப்புதல் தேவை.`,
      button:'கணக்கைச் செயல்படுத்தவும்',
      closing:'உங்கள் சேவைக்கு நன்றி!\nதமிழ்நாடு தன்னார்வலர்கள்'
    }
  },
  en:{
    heading:'Tamil Nadu Volunteers',
    footer:`This private link is valid for 30 days. Please don’t share it. After it expires, open it and choose “Send new activation link” to receive a fresh link at your registered email address. If this account isn’t yours, ignore this email.`,
    defaults:{
      subject:'Activate your Tamil Nadu Volunteers account',
      message:`Dear {{name}},

Thank you for volunteering with Tamil Nadu Volunteers. We’ve moved your registration details from our previous website to TNV Hub. You don’t need to register again.

How to activate your account

1. Use the green button below to set a new password with at least 8 characters.
2. Sign in with your registered email address and new password.
3. On your dashboard, open “Volunteer Profile” and scroll to “Personal Information”.
4. To correct a detail or complete a field marked “Not filled”, choose “Edit portfolio”, make your changes, then select “Submit for approval”.

Your changes will appear after an admin approves them. Your new ID card and appointment letter require separate approval from the Master Admin.`,
      button:'Activate account',
      closing:'Thank you for your service!\nTamil Nadu Volunteers'
    }
  }
};
function templateKey(language){
  if(language!=='ta'&&language!=='en') fail(400,'Select Tamil or English.');
  return 'tnv_activation_template_v1_'+language;
}
function templateFor(input) {
  const result={};
  for (const [key,max] of Object.entries({subject:150,message:3000,button:70,closing:400})) {
    const text=input?.[key];
    if(typeof text!=='string'||!text.trim()||text.length>max||
      (['subject','button'].includes(key)&&/[\r\n]/.test(text))) fail(400,'Check the email '+key+'.');
    result[key]=text.trim();
  }
  return result;
}
function localizedInvite(template,person,language){
  const name=String(person.name||(language==='ta'?'தன்னார்வலர்':'Volunteer')).replace(/[\r\n]+/g,' ');
  const {heading,footer}=formats[language];
  return {heading,footer,...Object.fromEntries(Object.entries(template).map(([k,v])=>[k,v.replaceAll('{{name}}',()=>name)]))};
}
function renderInvite(pair,person,link,language) {
  const other=language==='ta'?'en':'ta';
  const first=localizedInvite(pair[language],person,language);
  const second=localizedInvite(pair[other],person,other);
  const html=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/\r?\n/g,'<br>');
  const url=code=>link.replace('#','?lang='+code+'#');
  const label={ta:'தமிழ்',en:'English'};
  const panel=(m,code)=>`<div lang="${code}" class="tnv-${code}" style="display:${code===language?'block':'none'}"><h2>${m.heading}</h2><p>${html(m.message)}</p><p><a style="display:inline-block;background:#145640;color:white;padding:12px 18px;border-radius:8px" href="${url(code)}">${html(m.button)}</a></p><p>${html(m.closing)}</p><small>${m.footer}</small></div>`;
  // Clients that strip form controls keep the primary message and ordinary web links.
  const id='tnv-'+person.id;
  return {
    subject:first.subject,
    text:[first.message,first.button,url(language),first.closing,first.footer,label[other],url(other)].join('\n\n'),
    html:`<style>
    .tnv-switch:checked ~ .tnv-${language}{display:none!important}
    .tnv-switch:checked ~ .tnv-${other}{display:block!important}
    .tnv-switch:checked + label,.tnv-switch:not(:checked) + label{display:inline-block!important}
    </style><div style="font:16px/1.65 Arial,sans-serif;color:#16352c;max-width:600px">
    <input id="${id}" class="tnv-switch" type="checkbox" style="display:none">
    <label for="${id}" style="display:none;cursor:pointer;background:#145640;color:white;padding:8px 16px;border-radius:9px">தமிழ் ⇄ English</label>
    <p style="font-size:14px">TNV Hub · <a href="${url('ta')}">தமிழில் செயல்படுத்தவும்</a> &nbsp;|&nbsp; <a href="${url('en')}">Activate in English</a></p>
    ${panel(first,language)}${panel(second,other)}</div>`
  };
}
const limits = {
  full_name:100, phone:10, dob:10, gender:30, marital_status:30, blood_group:5,
  father_or_husband_name:100, emergency_relationship:60, emergency_phone:10,
  address:300, district_id:3, pincode:6, occupation:100, qualification:100,
  employer_name:120, previous_experience:600, motivation:600, mode_of_work:50,
  availability_days:60, availability_hours:60, skills:400
};
function validate(patch, current, districts) {
  const changes = {};
  for (const [k,v] of Object.entries(patch || {})) {
    if (!Object.hasOwn(limits,k) || typeof v !== 'string' || !v.trim() || v.length > limits[k] || /[<>\x00]/.test(v))
      fail(400,'Check your entries and remove unsupported characters.');
    if (v.trim() !== current[k]) changes[k] = v.trim();
  }
  if (!Object.keys(changes).length) fail(400,'Change at least one field.');
  const input = {...current,...changes};
  if (changes.district_id && !districts.some(d=>String(d.id)===changes.district_id)) fail(400,'Select a valid district.');
  if (changes.pincode && !/^[1-9]\d{5}$/.test(input.pincode)) fail(400,'Enter a six-digit pincode.');
  if (changes.dob && (!/^\d{4}-\d{2}-\d{2}$/.test(input.dob) || !Number.isFinite(Date.parse(input.dob)) ||
    new Date(input.dob).toISOString().slice(0,10)!==input.dob || input.dob<'1900-01-01' || Date.parse(input.dob)>=Date.now())) fail(400,'Enter a valid date of birth.');
  for (const k of ['phone','emergency_phone']) if (changes[k] && !/^[6-9]\d{9}$/.test(changes[k])) fail(400,'Enter a valid ten-digit mobile number.');
  if ((changes.emergency_phone || changes.emergency_relationship) && !(input.emergency_phone && input.emergency_relationship)) fail(400,'Enter both emergency contact fields.');
  if (input.emergency_phone && input.phone===input.emergency_phone) fail(400,'Use a different number for emergencies.');
  return changes;
}

const portfolioSchema=require('../lib/portfolioSchema.cjs');
const {isDeepStrictEqual:equal}=require('node:util');
const {CHENNAI_ZONES}=require('../data/chennaiZones');
const requests='tnv_profile_requests_v1';
// Only registration fields may enter the approval queue. Login, payment, ID and roles are immutable.
const profileFields=`full_name phone photo_path dob gender marital_status blood_group affiliation organization_name
  occupation employer_name company_area address district_id native_same_as_volunteering native_state native_district
  assembly_constituency panchayat pincode wing_to_join department mode_of_work past_field_work skills skill_levels
  motivation willing_to_lead leadership_experience leadership_areas leadership_team_size leadership_initiative`.split(/\s+/);
const extraFields=`country custom_country nationality state home_district city residency emergency_relationship emergency_phone
  study_standard degree year_of_study subject job_position qualification zone ward availability_days availability_hours
  mode_of_work_list previous_works ngo_id`.split(/\s+/);
const editable=[...profileFields,...extraFields];
const listFields=['past_field_work','skills','leadership_areas','mode_of_work_list'];
function registrationValues(p,ex){
  const source={...ex,...p,previous_works:p.previous_experience??ex.previous_works,
    country:ex.custom_country?'Other':ex.country||'India',state:ex.state??p.previous_state??'Tamil Nadu',
    city:ex.city||p.previous_city,pincode:p.pincode||ex.pincode,
    emergency_relationship:ex.emergency_contact?.relationship,emergency_phone:ex.emergency_contact?.phone};
  const result={email:p.email};
  for(const k of editable){
    const v=source[k]??ex[k];
    if(listFields.includes(k))result[k]=Array.isArray(v)?v:[];
    else if(k==='skill_levels')result[k]=v||{};
    else if(k==='native_same_as_volunteering')result[k]=v!==false;
    else if(k==='willing_to_lead')result[k]=v===true?'yes':v===false?'no':'';
    else result[k]=String(v??'');
  }
  result.residency=result.country!=='India'?'abroad':result.state==='Tamil Nadu'?'tamil_nadu':'india';
  return result;
}
async function registrationChanges(input,current,districts,options,validateExtras){
  const parsed=portfolioSchema.safeParse({...input,registration_type:'volunteer',email:current.email,aadhaarNumber:''});
  if(!parsed.success)fail(400,parsed.error.issues[0].message);
  const v=parsed.data;
  if(!districts.some(d=>String(d.id)===v.district_id))fail(400,'Choose a volunteering district.');
  if(!['yes','no'].includes(v.willing_to_lead))fail(400,'Choose your leadership preference.');
  if(v.residency!==(v.country!=='India'?'abroad':v.state==='Tamil Nadu'?'tamil_nadu':'india'))fail(400,'Check your country and state.');
  if(options){
    for(const [key,list] of Object.entries({gender:options.genders,marital_status:options.marital_statuses,blood_group:options.blood_groups,wing_to_join:options.wings})){
      if(v[key]&&!list.includes(v[key]))fail(400,'Choose a valid '+key.replaceAll('_',' ')+'.');
    }
    if(!options.departments_by_wing[v.wing_to_join]?.some(d=>d.name===v.department))fail(400,'Choose a department in the selected wing.');
  }
  const error=await validateExtras?.(v,Number(v.district_id));
  if(error)fail(400,error.error);
  if(v.dob&&(!/^\d{4}-\d\d-\d\d$/.test(v.dob)||!Number.isFinite(Date.parse(v.dob))||
    new Date(v.dob).toISOString().slice(0,10)!==v.dob||Date.parse(v.dob)>=Date.now()))fail(400,'Enter a valid date of birth.');
  const changes={};
  for(const k of editable){
    const value=v[k]??'';
    if(equal(value,current[k]))continue;
    if(k==='photo_path'){
      if(value&&(value.length>1000000||!/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(value)))fail(400,'Use a cropped portrait under 750 KB.');
    }else if(JSON.stringify(value).length>8000||/[<>\x00]/.test(JSON.stringify(value)))fail(400,'Check '+k.replaceAll('_',' ')+'.');
    changes[k]=value;
  }
  if(!Object.keys(changes).length)fail(400,'Change at least one field.');
  return changes;
}
function documentsAvailable(p){
  return p?.status==='approved'&&(!p.registered_on_previous_site||
    Boolean(p.tnv_id&&p.appointment_title&&!p.blocked));
}
function portfolioState(p,queue){
  if(!p.registered_on_previous_site)return null;
  return queue[p.id]?.state||'waiting';
}
function canAppoint(p,queue,role){
  return !p.registered_on_previous_site||(!p.blocked&&role==='master_admin'&&portfolioState(p,queue)==='approved');
}
function createMigration({db,mailer,getAuthUser,sendJson,readBody,districts,options,validateExtras}) {
  const rows = db.adminRows;
  const read = async (key,versions) => await db.getSupabaseSnapshot(key,{versions,strict:true,bypassCache:true}) || {};
  async function write(key,data,versions) {
    if (!await db.saveSupabaseSnapshot(key,data,versions)) fail(409,'Another update was saved. Refresh and try again.');
  }
  const digest = value => crypto.createHmac('sha256',db.SECRET_KEY).update('tnv-activate-v1:'+value).digest('hex');
  const slot = id => digest('slot:'+id).slice(0,32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');
  const invitations = 'tnv_activation_v1';

  async function all(table,query) {
    const out=[];
    for(let offset=0;;) {
      const page=await rows(table,query+'&order=id.asc&limit=500&offset='+offset);
      if (!page.length) return out;
      out.push(...page);
      if (page.length<500) return out;
      offset+=page.length;
    }
  }
  async function roster() {
    const [members,log,mail]=await Promise.all([
      all('profiles','?registered_on_previous_site=eq.true&select=id,full_name,email,status,role,blocked,blocked_reason,registered_on_previous_site'),
      all('audit_log','?action=eq.'+invitations+'&select=id,target,detail'),mailer.status()
    ]);
    const byId=new Map(log.map(row=>[row.id,row.detail]));
    const groups={ready:[],retry:[],sent:0,activated:0,restricted:0,processing:0};
    for (const p of members) {
      const prior=byId.get(slot(p.id));
      if(!eligible(p)) { groups[prior?.state==='activated'?'activated':'restricted']++; continue; }
      if(prior?.state==='sent' && prior.expires>Date.now()) groups.sent++;
      else if(prior && ['sending','using'].includes(prior.state) && prior.updated>Date.now()-600000) groups.processing++;
      else groups[prior?'retry':'ready'].push({id:p.id,name:p.full_name,email:p.email,revision:prior?.revision});
    }
    return {groups,mail,enabled:canSend(mail)};
  }
  function canSend(mail){
    return process.env.TNV_ACTIVATION_EMAIL_ENABLED==='true' &&
      mail.configured && mail.provider==='smtp' && Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
  }
  async function change(id,prior,data) {
    const detail={...data,revision:crypto.randomUUID(),updated:Date.now()};
    const result=prior ? await rows('audit_log','?id=eq.'+slot(id)+'&action=eq.'+invitations+'&detail->>revision=eq.'+prior,'PATCH',{detail})
      : await rows('audit_log','','POST',{id:slot(id),action:invitations,target:id,detail});
    if(!result.length) fail(409,'Invitation changed. Refresh before trying again.');
    return detail;
  }
  async function invite(p,actor,pair,language,formatKey) {
    const token=p.id+'.'+crypto.randomBytes(32).toString('hex');
    const link=siteUrl('/activate-account')+'#'+token;
    const record=await change(p.id,p.revision,{state:'sending',actor,formatKey,hash:digest(token),email:p.email,expires:Date.now()+30*day});
    const result=await mailer.send({kind:'volunteer_activation',to:p.email,
      ...renderInvite(pair,p,link,language)},{queueOverLimit:false});
    const success=result.status==='sent';
    await change(p.id,record.revision,{...record,state:success?'sent':'failed'});
    return success;
  }
  async function verifiedInvite(token,allowExpired=false) {
    if (typeof token!=='string' || !/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(token)) fail(400,'Invalid activation link.');

    const id=token.split('.')[0];
    const [row]=await rows('audit_log','?id=eq.'+slot(id)+'&action=eq.'+invitations+'&target=eq.'+id+'&select=detail');
    const rec=row?.detail;
    const hash=digest(token);
    const expired=rec?.expires<=Date.now()||rec?.renewHash===hash;
    if(rec?.state!=='sent'||(rec.hash!==hash&&rec.renewHash!==hash)) fail(400,'This link is invalid or already used.');
    if(expired&&!allowExpired)fail(410,'This link has expired. Request a new activation link.');
    const p=await db.getProfileById(id);
    if(!eligible(p)||p.email!==rec.email) fail(403,'Please contact TNV to verify your account.');
    return {id,rec,p,expired};
  }
  async function renew({token,language}){
    const {id,rec,p,expired}=await verifiedInvite(token,true);
    if(!expired)fail(409,'Your link is still valid.');
    const now=Date.now();
    const attempts=(rec.renewals||[]).filter(at=>at>now-day);
    if(attempts.length>=3||attempts.some(at=>at>now-600000))
      fail(429,'Please wait between requests. Limit of 3 requests per 24 hours and 1 every 10 minutes.');
    const mail=await mailer.status();
    if(!canSend(mail)||mail.remaining_today<1)fail(503,'Email delivery is unavailable. Please try again later.');
    const saved=rec.formatKey?await read(rec.formatKey,new Map()):{};
    const pair={ta:saved.ta||formats.ta.defaults,en:saved.en||formats.en.defaults};
    const next=id+'.'+crypto.randomBytes(32).toString('hex');
    const link=siteUrl('/activate-account')+'#'+next;
    // Reserve the request with a revision check. Keep the prior token usable for retries on failure.
    const reserved=await change(id,rec.revision,{...rec,renewals:[...attempts,now]});
    const result=await mailer.send({kind:'volunteer_activation',to:p.email,
      ...renderInvite(pair,{id,name:p.full_name},link,language==='ta'?'ta':'en')},{queueOverLimit:false});
    if(result.status!=='sent')fail(503,'Unable to send the activation email. Please try again later.');
    await change(id,reserved.revision,{...reserved,hash:digest(next),renewHash:digest(token),expires:Date.now()+30*day});
    return {ok:true};
  }
  async function activate({token,password}) {
    if(typeof password!=='string'||password.length<8||Buffer.byteLength(password)>72) fail(400,'Use at least 8 characters and at most 72 bytes.');
    const {id,rec,p}=await verifiedInvite(token);
    const claim=await change(id,rec.revision,{...rec,state:'using'});
    if(!await db.activateImportedUser(id,p.email,password)){
      await change(id,claim.revision,{...rec,state:'sent'});
      fail(400,'Password setup failed. Try a stronger password or contact TNV.');
    }
    const filter='?id=eq.'+id+'&blocked=eq.true&registered_on_previous_site=eq.true&status=eq.pending&blocked_reason=eq.'+encodeURIComponent(p.blocked_reason)+'&email=eq.'+encodeURIComponent(rec.email);
    const saved=await rows('profiles',filter,'PATCH',{blocked:false,blocked_reason:null,blocked_at:null});
    if(!saved.length) fail(409,'Account status changed. Contact TNV.');
    await change(id,claim.revision,{state:'activated',actor:rec.actor});
    return {ok:true};
  }

  async function profile(id,versions) {
    const [p,extra]=await Promise.all([db.getProfileById(id),read('sync_member_extras',versions)]);
    if(!p?.registered_on_previous_site) fail(403,'This profile is not a previous website account.');
    const ex=extra.records?.[id]||{};
    const current={};
    for(const k of Object.keys(limits)){
      const v=k.startsWith('emergency_') ? ex.emergency_contact?.[k.slice(10)] : p[k]??ex[k];
      current[k]=Array.isArray(v)?v.join(', '):String(v??'');
    }
    return {current,extra,p,registration:registrationValues(p,ex)};
  }
  async function review(user,body,versions,queue) {
    const item=queue[body.id];
    if(!item || item.state!=='pending'||body.revision!==item.revision) fail(409,'This request has changed.');
    if(!['approve','reject'].includes(body.decision)) fail(400,'Choose a decision.');
    const state=await profile(item.id,versions);
    const {p,extra}=state;
    const current=item.form?state.registration:state.current;
    if(p.blocked || item.id===user.id) fail(403,'Cannot review this profile.');
    if(body.decision==='approve'){
      if(Object.keys(item.changes).some(k=>!equal(current[k],item.before[k]) && !equal(current[k],item.changes[k]))) fail(409,'The profile changed. Reject this request and ask for a fresh submission.');
      const remaining=Object.fromEntries(Object.entries(item.changes).filter(([k,v])=>!equal(current[k],v)));
      const patch=item.form?remaining:Object.keys(remaining).length?validate(remaining,current,districts):{};
      const values={...current,...item.changes};
      const fields=item.form?Object.fromEntries(Object.entries(patch).filter(([k])=>profileFields.includes(k)).map(([k,v])=>[k,v===''?null:v])):{...patch};
      if(item.form){
        if('previous_works' in patch)fields.previous_experience=values.previous_works||null;
        if('affiliation' in patch)fields.category=values.affiliation;
        if('willing_to_lead' in patch){
          fields.willing_to_lead=values.willing_to_lead==='yes';
          fields.preferred_designation=fields.willing_to_lead?'Willing to lead':null;
        }
        if('occupation' in patch){
          const job=values.occupation.toLowerCase();
          fields.work_study_status=job.includes('student')?'Student':job.includes('homemaker')?'Homemaker':job.includes('retired')?'Retired':job.includes('unemployed')?'Unemployed':'Working';
        }
      }
      for(const k of ['availability_days','availability_hours','emergency_phone','emergency_relationship']) delete fields[k];
      if(fields.district_id) fields.district_id=Number(fields.district_id);
      if(fields.district_id)fields.volunteering_district=districts.find(d=>d.id===fields.district_id)?.name;
      if(!item.form&&fields.skills) fields.skills=fields.skills.split(',').map(s=>s.trim()).filter(Boolean);
      if(fields.phone && (await rows('profiles','?select=id&phone=eq.'+encodeURIComponent(fields.phone)+'&id=neq.'+item.id)).length) fail(409,'Phone number already in use.');
      item.state='applying';
      item.by=user.id;
      item.at=Date.now();
      await write(requests,queue,versions);
      try{
        if(Object.keys(fields).length){
          const guard=p.updated_at?'&updated_at=eq.'+encodeURIComponent(p.updated_at):'';
          const updated=await rows('profiles','?id=eq.'+item.id+'&blocked=eq.false&registered_on_previous_site=eq.true'+guard+'&select=id','PATCH',{...fields,updated_at:new Date().toISOString()});
          if(!updated.length) fail(409,'Profile no longer available.');
        }
        extra.records ||= {};
        const ex=extra.records[item.id] ||= {};
        if(item.form){
          for(const k of editable)if(!k.startsWith('emergency_')&&!['photo_path','district_id','willing_to_lead'].includes(k)&&
            (extraFields.includes(k)||Object.hasOwn(ex,k)))ex[k]=values[k]===''?null:values[k];
          ex.country=values.country==='Other'?values.custom_country:values.country;
          ex.zone_name=CHENNAI_ZONES.find(z=>z.no===Number(values.zone))?.name||null;
          if('ngo_id' in patch)ex.ngo_name=values.ngo_id?values.organization_name:null;
        }else for(const k of Object.keys(item.changes)) if(!k.startsWith('emergency_') && k!=='district_id') ex[k]=k==='skills'?values[k].split(',').map(s=>s.trim()).filter(Boolean):values[k];
        if(item.changes.emergency_phone||item.changes.emergency_relationship) ex.emergency_contact={phone:values.emergency_phone,relationship:values.emergency_relationship};
        await write('sync_member_extras',extra,versions);
      }catch(error){
        item.state='pending';
        await finishReview(item);
        throw error;
      }
    }
    item.state=body.decision==='approve'?'approved':'rejected';
    for(const snapshot of [item.changes,item.before])if(snapshot)delete snapshot.photo_path;
    item.note=String(body.note||'').trim().slice(0,300);
    item.by=user.id;
    item.at=Date.now();
    if(body.decision==='approve') await finishReview(item);
    else await write(requests,queue,versions);
    db.clearAuthProfileCache?.();
    return {ok:true};
  }

  // Other volunteers may submit changes while an admin's decision is being applied.
  async function finishReview(item){
    for(let attempt=0;attempt<3;attempt++){
      const versions=new Map();
      const latest=await read(requests,versions);
      if(latest[item.id]?.revision!==item.revision || latest[item.id].state!=='applying')break;
      latest[item.id]=item;
      if(await db.saveSupabaseSnapshot(requests,latest,versions))return;
    }
    fail(409,'Refresh to check the status of this decision.');
  }
  return async function handle(req,res,path){
    if(!path.startsWith('/api/migration/')) return false;
    res.setHeader('Cache-Control','private, no-store');
    const route=req.method+' '+path.slice('/api/migration/'.length);
    const reply=data=>{sendJson(res,200,data);return true};
    try{
      const body=req.method==='POST'?JSON.parse(await readBody(req)): {};
      if(route==='POST renew-invitation')return reply(await renew(body));
      if(route==='POST invitation-view'){
        const {expired}=await verifiedInvite(body.token,true);
        return reply({expired});
      }
      if(route==='POST activate')return reply(await activate(body));
      const user=await getAuthUser(req);
      if(!user || user.role==='ngo') fail(403,'Sign in to continue.');
      const versions=new Map();
      if(route==='GET profile'||route==='POST profile'){
        if(!db.isConfigured())return reply({legacy:false});
        const p=await db.getProfileById(user.id);
        if(!p?.registered_on_previous_site) return reply({legacy:false});
        if(p.blocked) fail(403,'Account not activated.');
        const {registration:current}=await profile(user.id,versions);
        const queue=await read(requests,versions);
        if(req.method==='POST'){
          if(['pending','applying'].includes(queue[p.id]?.state)) fail(409,'You already have an open request.');
          if(!body.registration)fail(400,'Use the portfolio form to submit your details.');
          const changes=await registrationChanges(body.registration,current,districts,options,validateExtras);
          if(changes.phone&&(await rows('profiles','?select=id&phone=eq.'+encodeURIComponent(changes.phone)+'&id=neq.'+p.id)).length)fail(409,'Phone number already in use.');
          queue[p.id]={form:true,id:p.id,name:p.full_name,revision:crypto.randomUUID(),at:Date.now(),state:'pending',changes,
            before:Object.fromEntries(Object.keys(changes).map(k=>[k,current[k]]))};
          await write(requests,queue,versions);
        }
        return reply({legacy:true,current,request:queue[p.id],districts,expiry:p.previous_membership_expiry});
      }
      if(user.role!=='master_admin')fail(403,'Master Admin required.');
      if(route==='GET reviews'||route==='POST reviews'){
        const queue=await read(requests,versions);
        if(req.method==='POST')return reply(await review(user,body,versions,queue));
        return reply({requests:Object.values(queue).filter(x=>x.state==='pending'||x.state==='applying'),districts});
      }
      if(route==='POST invitation-template'){
        const key=templateKey(body.language);
        const current=await read(key,versions);
        if((current.version||null)!==body.version) fail(409,'Template changed. Refresh before saving.');
        const saved={template:templateFor(body.template),version:crypto.randomUUID()};
        await write(key,saved,versions);
        return reply(saved);
      }
      if(route==='GET invitations'||route==='POST invitations'){
        const {groups,mail,enabled}=await roster();
        if(req.method==='GET'){
          const templates={};
          for(const [language,format] of Object.entries(formats)){
            const saved=await read(templateKey(language),versions);
            templates[language]={...format,template:saved.template||format.defaults,version:saved.version||null};
          }
          return reply({groups,mail,enabled,templates});
        }
        const list=body.retry?groups.retry:groups.ready;
        const eligibleById=new Map(list.map(p=>[p.id,p]));
        const ids=body.ids;
        if(!enabled || !Array.isArray(ids)||!ids.length||ids.length>500||ids.length>mail.remaining_today||
          new Set(ids).size!==ids.length||ids.some((id,i)=>{
            const p=eligibleById.get(id);
            return !p||!uuid.test(id)||body.recipients?.[i]?.email!==p.email||
              body.recipients[i].name!==p.name||body.recipients[i].revision!==p.revision;
          })) fail(409,'Check Gmail settings, available quota and recipients. Refresh before sending.');
        templateKey(body.language);
        const template=templateFor(body.template??formats[body.language].defaults);
        const other=body.language==='ta'?'en':'ta';
        const pair={[body.language]:template,[other]:templateFor(body.alternate??formats[other].defaults)};
        if(body.previewOnly===true)return reply({count:ids.length});
        const formatKey='tnv_mail_'+digest(JSON.stringify(pair)).slice(0,32);
        if(!(await read(formatKey,versions)).ta) await write(formatKey,pair,versions);
        let sent=0;
        for(const id of ids) if(await invite(eligibleById.get(id),user.id,pair,body.language,formatKey))sent++;
        return reply({sent,failed:ids.length-sent});
      }
      fail(404,'Unknown action.');
    }catch(e){
      sendJson(res,e.http||503,{error:e.http?e.message:'Could not complete the request. Refresh to check its status.'});
      return true;
    }
  };
}
module.exports={createMigration,eligible,validate,portfolioState,canAppoint,requests,documentsAvailable};

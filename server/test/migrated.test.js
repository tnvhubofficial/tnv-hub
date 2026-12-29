const test=require('node:test');
const assert=require('node:assert/strict');
const {createMigration,eligible,validate,canAppoint,requests,documentsAvailable}=require('../routes/migrated');
const user='cf7a9d97-3401-462c-8191-6da76b54c890';
const admin={id:'admin',role:'master_admin'};
function mock(extra=[]){
 const p={id:user,full_name:'Example',email:'tester@example.invalid',phone:'9123456789',registered_on_previous_site:true,status:'pending',blocked:true,blocked_reason:'Previous website inactive - review before activation'};
 const ban={...p,id:'cf7a9d97-3401-462c-8191-6da76b54c891',blocked_reason:'Blocked on previous website'};
 const sent=[],log=[],snap={};
 let authCount=0;
 const db={isConfigured:()=>true,SECRET_KEY:'fake-testing-only',getProfileById:async()=>({...p}),getSupabaseSnapshot:async k=>structuredClone(snap[k]),
 saveSupabaseSnapshot:async(k,d)=>{snap[k]=structuredClone(d);return true},
 activateImportedUser:async()=>{authCount++;return true},
 adminRows:async(table,q,method,data)=>{
 if(table==='profiles'){
   if(!method){
     const offset=Number(new URLSearchParams(q).get('offset'));
     return [p,ban,...extra.map(person=>({...p,...person}))].slice(offset,offset+500);
   }
   Object.assign(p,data);return [p]
 }
 if(!method)return structuredClone(log);
 if(method==='POST'){log.push(data);return [data]}
 const record=log.find(r=>q.includes('revision=eq.'+r.detail.revision));
 if(!record)return [];
 Object.assign(record,data);return [record]
 }};
 const mailer={status:async()=>({provider:'smtp',configured:true,remaining_today:600}),
 send:async(msg,opts)=>{assert.equal(opts.queueOverLimit,false);sent.push(msg);return {status:'sent'}}};
 const handle=createMigration({db,mailer,getAuthUser:async req=>req.user,readBody:async req=>JSON.stringify(req.body),sendJson:(res,status,data)=>Object.assign(res,{status,data}),districts:[{id:1,name:"Example District"}]});
 async function run(who,action,body){
  const res={setHeader(){}};
  await handle({method:body?'POST':'GET',body,user:who},res,'/api/migration/'+action);
  return res;
 }
 return {p,ban,run,sent,log,snap,authCount:()=>authCount};
}
test('SMTP disabled, restricted accounts, activation replay and documents',async()=>{
 const {p,ban,run,sent,authCount,log}=mock();
 delete process.env.SMTP_PASS;
 assert.equal(eligible(ban),false);
 assert.equal((await run(admin,'invitations',{ids:[user]})).status,409);
 assert.equal((await run(p,'invitations')).status,403);
 process.env.SMTP_USER='test@example.invalid'; process.env.SMTP_PASS='fake';
 assert.equal((await run(admin,'invitations',{ids:[user]})).status,409);
 process.env.TNV_ACTIVATION_EMAIL_ENABLED='true';
 assert.equal((await run(admin,'invitations',{ids:[ban.id]})).status,409);
 const recipients=(await run(admin,'invitations')).data.groups.ready;
 assert.equal((await run(admin,'invitations',{ids:[user],recipients,language:'en'})).data.sent,1);
 assert.equal(p.blocked,true);
 assert.equal((await run(admin,'invitations',{ids:[user]})).status,409);
 for(const format of [sent[0].text,sent[0].html]){
   assert.match(format,/lang=ta#/);
   assert.match(format,/Dear Example/);
   assert.match(format,/30 days/);
   assert.match(format,/Submit for approval/);
 }
 const token=sent[0].text.split('#')[1].split('\n')[0];
 assert(!JSON.stringify(log).includes(token));
 assert.match(sent[0].html,/tnv-switch:checked/);
 assert.match(sent[0].html,/lang="ta" class="tnv-ta" style="display:none"/);
 const view=t=>run(null,'invitation-view',{token:t});
 assert.equal((await view(token+'f')).status,400);
 assert.deepEqual((await view(token)).data,{expired:false});
 assert.equal(authCount(),0);
 const activate=t=>run(null,'activate',{token:t,password:'test-example-only'});
 assert.equal((await activate(token+'f')).status,400);
 assert.equal((await activate(token)).status,200);
 assert.equal((await activate(token)).status,400);
 assert.equal((await view(token)).status,400);
 assert.equal(authCount(),1);assert.equal(p.blocked,false);assert.equal(p.status,'pending');assert.equal(ban.blocked,true);
});
test('custom invitations target only selected people and enforce the 500-person cap',async()=>{
 Object.assign(process.env,{SMTP_USER:'test@example.invalid',SMTP_PASS:'fake',TNV_ACTIVATION_EMAIL_ENABLED:'true'});
 const {run,sent}=mock(Array.from({length:500},(_,i)=>({id:require('node:crypto').randomUUID(),full_name:'Volunteer '+i,email:i+'@example.invalid'})));
 const info=(await run(admin,'invitations')).data;
 const list=info.groups.ready;
 const template={...info.templates.en.defaults,subject:'Hello {{name}}',message:'<hello> {{name}}',button:'Join TNV'};
 assert.equal((await run(admin,'invitation-template',{language:'en',template,version:null})).status,200);
 assert.equal((await run(admin,'invitations')).data.templates.en.template.subject,template.subject);
 const batch=(recipients,previewOnly=false)=>run(admin,'invitations',{ids:recipients.map(r=>r.id),recipients,language:'en',template,previewOnly});
 assert.equal((await batch(list)).status,409);
 assert.equal((await batch([list[2],list[2]])).status,409);
 assert.equal((await batch([{...list[2],email:'wrong@example.invalid'}])).status,409);
 assert.equal((await batch(list.slice(1),true)).data.count,500);
 assert.equal(sent.length,0);
 assert.equal((await batch(list.slice(1).reverse())).data.sent,500);
 assert.equal(sent[0].subject,'Hello Volunteer 499');
 assert.match(sent[0].html,/&lt;hello&gt; Volunteer 499/);
 assert.equal(new Set(sent.map(m=>m.to)).size,500);
 assert.equal(sent.some(m=>m.to===list[0].email),false);
});
test('profile changes wait for approval, rejected values stay private',async()=>{
 const {p,run,snap}=mock();
 p.blocked=false;
 assert.equal((await run(p,'profile',{changes:{role:'master_admin'}})).status,400);
 const {current}=(await run(p,'profile')).data;
 const registration={...current,full_name:'Updated',emergency_phone:'8123456789',emergency_relationship:'Sibling',
   address:'Street example',district_id:'1',pincode:'600020',city:'Example City',blood_group:'A+',
   affiliation:'Individual',occupation:'Teacher',qualification:'BA',company_area:'Town',
   wing_to_join:'Youth Wing',department:'Education',mode_of_work:'Online',availability_days:'Weekends',
   availability_hours:'3 to 6 hours',willing_to_lead:'no',past_field_work:['Fresher'],motivation:'To help others',
   skills:['Painting'],skill_levels:{Painting:'Strong'}};
 const submit=(patch={})=>run(p,'profile',{registration:{...registration,...patch}});
 for(const invalid of [{emergency_phone:p.phone},{motivation:''},{district_id:'45'},{company_area:''},{pincode:'invalid'},{password:'secret'}])
   assert.equal((await submit(invalid)).status,400);
 assert.equal(canAppoint(p,{},'master_admin'),false);
 const response=await submit({role:'master_admin',tnv_id:'invalid',membership_paid:true});
 assert.equal(response.status,200,JSON.stringify(response.data));
 let item=response.data.request;
 assert.equal(item.changes.role,undefined);
 assert.equal(canAppoint(p,snap[requests],'master_admin'),false);
 assert.equal((await submit()).status,409);assert.equal(p.full_name,'Example');
 const decision=d=>({id:p.id,revision:item.revision,decision:d});
 assert.equal((await run(p,'reviews',decision('approve'))).status,403);
 assert.equal((await run(admin,'reviews',decision('reject'))).status,200);
 assert.equal(p.full_name,'Example');
 item=(await submit()).data.request;
 assert.equal((await run(admin,'reviews',decision('approve'))).status,200);
 assert.equal(p.full_name,'Updated');
 assert.equal(p.status,'pending');
 assert.equal(p.tnv_id,undefined);
 assert.equal(p.role,undefined);
 assert.equal(canAppoint(p,snap[requests],'master_admin'),true);
 assert.equal(canAppoint(p,snap[requests],'dept_admin'),false);
 assert.equal(canAppoint({...p,blocked:true},snap[requests],'master_admin'),false);
 assert.equal(p.district_id,1);
 assert.equal(p.willing_to_lead,false);
 assert.deepEqual(p.skills,['Painting']);
 assert.equal((await run(p,'profile')).data.current.city,'Example City');
 assert.equal(snap.sync_member_extras.records[user].emergency_contact.relationship,'Sibling');
 assert.equal((await run(admin,'reviews',decision('approve'))).status,409);
 assert.throws(()=>validate({emergency_phone:p.phone,emergency_relationship:'Sibling'},p,[]));
});

test('Tamil invitation opens in Tamil and keeps English independent',async()=>{
 Object.assign(process.env,{SMTP_USER:'test@example.invalid',SMTP_PASS:'fake',TNV_ACTIVATION_EMAIL_ENABLED:'true'});
 const {run,sent}=mock();
 const {templates,groups}= (await run(admin,'invitations')).data;
 const template={...templates.ta.defaults,subject:'வணக்கம் {{name}}'};
 assert.equal((await run(admin,'invitation-template',{language:'ta',template,version:null})).status,200);
 const updated=(await run(admin,'invitations')).data.templates;
 assert.deepEqual(updated.en,templates.en);
 const batch={ids:[user],recipients:groups.ready,template:updated.ta.template};
 assert.equal((await run(admin,'invitations',{...batch,language:'invalid'})).status,400);
 assert.equal((await run(admin,'invitations',{...batch,language:'ta'})).data.sent,1);
 assert.equal(sent[0].subject,'வணக்கம் Example');
 for(const content of [sent[0].html,sent[0].text]){
   assert.match(content,/வணக்கம் Example/);
   assert.match(content,/30 நாட்களுக்குச்/);
   assert.match(content,/lang=en#/);
 }
});

test('expired invitation renewal is rate limited and never changes the recipient',async()=>{
 Object.assign(process.env,{SMTP_USER:'test@example.invalid',SMTP_PASS:'fake',TNV_ACTIVATION_EMAIL_ENABLED:'true'});
 const {run,p,log,sent}=mock();
 const recipients=(await run(admin,'invitations')).data.groups.ready;
 await run(admin,'invitations',{ids:[user],recipients,language:'ta'});
 const token=sent[0].text.split('#')[1].split('\n')[0];
 const renew=()=>run(null,'renew-invitation',{token,language:'en',email:'other@example.invalid'});
 assert.ok(log[0].detail.expires-Date.now()>29*86400000);
 assert.equal((await renew()).status,409);
 log[0].detail.expires=Date.now()-1;
 assert.equal((await run(null,'invitation-view',{token})).data.expired,true);
 assert.equal((await renew()).status,200);
 assert.equal(sent[1].to,p.email);
 assert.equal((await renew()).status,429);
 assert.equal((await run(null,'activate',{token,password:'test-example-only'})).status,410);
 const fresh=sent[1].text.split('#')[1].split('\n')[0];
 log[0].detail.renewals=[1,2,3].map(n=>Date.now()-n*700000);
 assert.equal((await renew()).status,429);
 assert.equal((await run(null,'activate',{token:fresh,password:'test-example-only'})).status,200);
 assert.equal((await renew()).status,400);
 assert.equal(sent.length,2);
});

test('earlier pending portfolio edits can still be approved without issuing documents',async()=>{
 const {p,run,snap}=mock();
 p.blocked=false;
 snap[requests]={[user]:{id:user,state:'pending',revision:'old',before:{full_name:p.full_name},changes:{full_name:'Updated'}}};
 assert.equal((await run(admin,'reviews',{id:user,revision:'old',decision:'approve'})).status,200);
 assert.equal(p.full_name,'Updated');
 assert.equal(p.status,'pending');
 assert.equal(p.tnv_id,undefined);
});

test('both documents require a completed appointment for a migrated volunteer',()=>{
 const profile={registered_on_previous_site:true,status:'pending',blocked:false};
 assert.equal(documentsAvailable(profile),false);
 const approved={...profile,status:'approved',tnv_id:'TNV-TEST'};
 assert.equal(documentsAvailable(approved),false);
 assert.equal(documentsAvailable({...approved,appointment_title:'Volunteer'}),true);
 assert.equal(documentsAvailable({...approved,appointment_title:'Volunteer',blocked:true}),false);
 assert.equal(documentsAvailable({status:'approved'}),true);
});

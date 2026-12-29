const test=require('node:test');
const assert=require('node:assert/strict');
const {createMigration,eligible,validate}=require('../routes/migrated');
const user='cf7a9d97-3401-462c-8191-6da76b54c890';
const admin={id:'admin',role:'master_admin'};
function mock(){
 const p={id:user,full_name:'Example',email:'tester@example.invalid',phone:'9123456789',registered_on_previous_site:true,status:'pending',blocked:true,blocked_reason:'Previous website inactive - review before activation'};
 const ban={...p,id:'cf7a9d97-3401-462c-8191-6da76b54c891',blocked_reason:'Blocked on previous website'};
 const sent=[],log=[],snap={};
 let authCount=0;
 const db={isConfigured:()=>true,SECRET_KEY:'fake-testing-only',getProfileById:async()=>({...p}),getSupabaseSnapshot:async k=>structuredClone(snap[k]),
 saveSupabaseSnapshot:async(k,d)=>{snap[k]=structuredClone(d);return true},
 activateImportedUser:async()=>{authCount++;return true},
 adminRows:async(table,q,method,data)=>{
 if(table==='profiles'){
   if(!method)return [p,ban];
   Object.assign(p,data);return [p]
 }
 if(!method)return structuredClone(log);
 if(method==='POST'){log.push(data);return [data]}
 if(!q.includes('revision=eq.'+log[0].detail.revision))return [];
 Object.assign(log[0],data);return [log[0]]
 }};
 const mailer={status:async()=>({provider:'smtp',configured:true,remaining_today:5}),
 send:async(msg,opts)=>{assert.equal(opts.queueOverLimit,false);sent.push(msg);return {status:'sent'}}};
 const handle=createMigration({db,mailer,getAuthUser:async req=>req.user,readBody:async req=>JSON.stringify(req.body),sendJson:(res,status,data)=>Object.assign(res,{status,data}),districts:[]});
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
 assert.equal((await run(admin,'invitations',{ids:[user]})).data.sent,1);
 assert.equal(p.blocked,true);
 assert.equal((await run(admin,'invitations',{ids:[user]})).status,409);
 const token=sent[0].text.split('#')[1].split('\n')[0];
 assert(!JSON.stringify(log).includes(token));
 const activate=t=>run(null,'activate',{token:t,password:'test-example-only'});
 assert.equal((await activate(token+'f')).status,400);
 assert.equal((await activate(token)).status,200);
 assert.equal((await activate(token)).status,400);
 assert.equal(authCount(),1);assert.equal(p.blocked,false);assert.equal(p.status,'pending');assert.equal(ban.blocked,true);
});
test('profile changes wait for approval, rejected values stay private',async()=>{
 const {p,run,snap}=mock();
 p.blocked=false;
 assert.equal((await run(p,'profile',{changes:{role:'master_admin'}})).status,400);
 const submit=()=>run(p,'profile',{changes:{full_name:'Updated',emergency_phone:'8123456789',emergency_relationship:'Sibling'}});
 let item=(await submit()).data.request;
 assert.equal((await submit()).status,409);assert.equal(p.full_name,'Example');
 const decision=d=>({id:p.id,revision:item.revision,decision:d});
 assert.equal((await run(p,'reviews',decision('approve'))).status,403);
 assert.equal((await run(admin,'reviews',decision('reject'))).status,200);
 assert.equal(p.full_name,'Example');
 item=(await submit()).data.request;
 assert.equal((await run(admin,'reviews',decision('approve'))).status,200);
 assert.equal(p.full_name,'Updated');
 assert.equal(snap.sync_member_extras.records[user].emergency_contact.relationship,'Sibling');
 assert.equal((await run(admin,'reviews',decision('approve'))).status,409);
 assert.throws(()=>validate({emergency_phone:p.phone,emergency_relationship:'Sibling'},p,[]));
});

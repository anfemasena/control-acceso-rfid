'use strict';
const {createHash}=require('node:crypto');
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const hash=s=>createHash('sha256').update(s).digest('hex');
const active="('queued','capturing','captured')";
const safeResult=r=>({id:r.id,state:r.state,mode:r.mode,deviceId:r.device_id,personId:r.person_id,slot:r.slot,detail:r.detail,expiresAt:r.expires_at,credentialId:r.credential_id});
function makeRemoteEnrollApi({pool,tx,body,json,uuidValue,rate}){
 const lock=(c,org)=>c.query("SELECT pg_advisory_xact_lock(hashtext('yarumo-people:'||$1::text))",[org]);
 const expire=(c,org)=>c.query("UPDATE ya_remote_enrollments SET state='expired' WHERE org_id=$1 AND state IN "+active+" AND expires_at<=now()",[org]);
 const audit=(c,s,action,id)=>c.query('INSERT INTO ya_audit_logs(org_id,admin_id,action,target_id) VALUES($1,$2,$3,$4)',[s.org_id,s.admin_id,action,id]);
 const admin=async(req,res,s,route,method)=>{
  if(s.role!=='owner')fail('Solo el titular administra huellas',403);
  const org=s.org_id;
  if(method==='POST'&&route==='/api/fingerprints/remote/start'){
   rate('remote-enroll-start:'+org,20);
   const b=await body(req,2048),pid=uuidValue(b.personId),did=uuidValue(b.deviceId);
   if(!['new','existing'].includes(b.mode))fail('Modo inválido');
   const r=await tx(async c=>{
    await lock(c,org);await expire(c,org);
    const p=(await c.query('SELECT id FROM ya_people WHERE id=$1 AND org_id=$2 AND active FOR SHARE',[pid,org])).rows[0];
    const d=(await c.query('SELECT id FROM ya_devices WHERE id=$1 AND org_id=$2 AND active AND hardware_code IS NOT NULL FOR SHARE',[did,org])).rows[0];
    if(!p||!d)fail('Persona o lector no disponible',404);
    const prior=(await c.query("SELECT * FROM ya_remote_enrollments WHERE device_id=$1 AND org_id=$2 AND state IN "+active,[did,org])).rows[0];
    if(prior){if(prior.person_id===pid&&prior.mode===b.mode)return safeResult(prior);fail('El lector tiene un registro pendiente',409);}
    const j=(await c.query('INSERT INTO ya_remote_enrollments(org_id,device_id,person_id,mode) VALUES($1,$2,$3,$4) RETURNING *',[org,did,pid,b.mode])).rows[0];
    await audit(c,s,'fingerprint.remote.start',j.id);return safeResult(j);
   });return json(res,201,r);
  }
  const m=route.match(/^\/api\/fingerprints\/remote\/([a-f0-9-]+)(?:\/(confirm|cancel))?$/);
  if(!m)fail('Ruta no encontrada',404);
  const id=uuidValue(m[1]),op=m[2];
  if(method==='GET'&&!op){
   const r=await tx(async c=>{await lock(c,org);await expire(c,org);return (await c.query('SELECT * FROM ya_remote_enrollments WHERE id=$1 AND org_id=$2',[id,org])).rows[0];});
   if(!r)fail('Solicitud no encontrada',404);return json(res,200,safeResult(r));
  }
  if(method!=='POST'||!op)fail('Ruta no encontrada',404);
  const b=await body(req,2048);
  if(op==='confirm'&&b.verified!==true)fail('Verifica presencialmente la identidad');
  const r=await tx(async c=>{
   await lock(c,org);await expire(c,org);
   const j=(await c.query('SELECT * FROM ya_remote_enrollments WHERE id=$1 AND org_id=$2 FOR UPDATE',[id,org])).rows[0];
   if(!j)fail('Solicitud no encontrada',404);
   if(op==='cancel'){
    if(['queued','capturing','captured'].includes(j.state)){
     await c.query("UPDATE ya_remote_enrollments SET state='cancelled' WHERE id=$1 AND org_id=$2",[id,org]);await audit(c,s,'fingerprint.remote.cancel',id);j.state='cancelled';
    }return safeResult(j);
   }
   if(j.state==='confirmed')return safeResult(j);
   if(j.state!=='captured'||!j.binding_hash)fail('La captura no está disponible',409);
   if(!(await c.query('SELECT id FROM ya_people WHERE id=$1 AND org_id=$2 AND active FOR SHARE',[j.person_id,org])).rowCount)fail('Persona inactiva',409);
   if(!(await c.query('SELECT id FROM ya_devices WHERE id=$1 AND org_id=$2 AND active FOR SHARE',[j.device_id,org])).rowCount)fail('Lector inactivo',409);
   const old=(await c.query("SELECT dc.credential_id,dc.sync_status,k.status FROM ya_device_credentials dc JOIN ya_credentials k ON (k.id,k.person_id,k.org_id)=(dc.credential_id,dc.person_id,dc.org_id) WHERE dc.device_id=$1 AND dc.org_id=$2 AND dc.local_slot=$3 FOR UPDATE OF dc",[j.device_id,org,j.slot])).rows[0];
   if(old&&(old.sync_status!=='revoked'||old.status!=='revoked'))fail('Casilla asociada. No se reasigna automáticamente',409);
   await c.query('INSERT INTO ya_device_assignments(org_id,device_id,person_id,active) VALUES($1,$2,$3,true) ON CONFLICT(device_id,person_id) DO UPDATE SET active=true',[org,j.device_id,j.person_id]);
   const cred=(await c.query("INSERT INTO ya_credentials(org_id,person_id,kind,status,format_version) VALUES($1,$2,'fingerprint','active','as608-local-v1') RETURNING id",[org,j.person_id])).rows[0].id;
   if(old)await c.query("DELETE FROM ya_device_credentials WHERE device_id=$1 AND org_id=$2 AND credential_id=$3 AND sync_status='revoked'",[j.device_id,org,old.credential_id]);
   await c.query("INSERT INTO ya_device_credentials(org_id,device_id,credential_id,person_id,local_slot,sync_status,synced_at,binding_hash) VALUES($1,$2,$3,$4,$5,'synced',now(),$6)",[org,j.device_id,cred,j.person_id,j.slot,j.binding_hash]);
   await c.query("UPDATE ya_remote_enrollments SET state='confirmed',credential_id=$3 WHERE id=$1 AND org_id=$2",[id,org,cred]);
   await audit(c,s,'fingerprint.bind',cred);j.state='confirmed';j.credential_id=cred;return safeResult(j);
  });return json(res,200,r);
 };
 const device=async(req,res,d,route,method)=>{
  const org=d.org_id;
  if(method==='GET'&&route==='/api/device/fingerprints/remote/poll'){
   rate('remote-enroll-poll:'+d.id,40);
   // Polls are authenticated, small, and do not expose other organizations.
   const j=await tx(async c=>{
    await lock(c,org);await expire(c,org);
    const r=(await c.query("SELECT j.*,p.name FROM ya_remote_enrollments j JOIN ya_people p ON (p.id,p.org_id)=(j.person_id,j.org_id) JOIN ya_devices v ON (v.id,v.org_id)=(j.device_id,j.org_id) WHERE j.device_id=$1 AND j.org_id=$2 AND j.state IN ('queued','capturing') AND p.active AND v.active FOR UPDATE OF j",[d.id,org])).rows[0];
    if(!r)return null;
    if(r.state==='queued')await c.query("UPDATE ya_remote_enrollments SET state='capturing' WHERE id=$1 AND org_id=$2",[r.id,org]);
    return {id:r.id,mode:r.mode,name:r.name,remainingMs:Math.max(0,Math.min(300000,new Date(r.expires_at).getTime()-Date.now()))};
   });return json(res,200,{job:j});
  }
  if(method==='POST'&&route==='/api/device/fingerprints/remote/result'){
   rate('remote-enroll-result:'+d.id,30);
   const b=await body(req,2048),id=uuidValue(b.jobId);
   const ok=b.ok===true;
   if(ok&&(!Number.isInteger(b.slot)||b.slot<1||b.slot>255||typeof b.generation!=='string'||!/^[a-f0-9]{64}$/.test(b.generation)))fail('Resultado inválido');
   if(!ok&&b.ok!==false)fail('Resultado inválido');
   const binding=ok?hash(b.generation):null;
   const r=await tx(async c=>{
    await lock(c,org);await expire(c,org);
    const j=(await c.query('SELECT * FROM ya_remote_enrollments WHERE id=$1 AND org_id=$2 AND device_id=$3 FOR UPDATE',[id,org,d.id])).rows[0];
    if(!j)fail('Solicitud no encontrada',404);
    if(['captured','confirmed'].includes(j.state)&&ok&&j.slot===b.slot&&j.binding_hash===binding)return {state:j.state};
    if(j.state!=='capturing')return {state:j.state};
    if(!ok){await c.query("UPDATE ya_remote_enrollments SET state='failed',detail=$3 WHERE id=$1 AND org_id=$2",[id,org,String(b.detail||'CAPTURE_FAILED').slice(0,100)]);return {state:'failed'};}
    const conflict=(await c.query("SELECT dc.credential_id FROM ya_device_credentials dc JOIN ya_credentials k ON (k.id,k.person_id,k.org_id)=(dc.credential_id,dc.person_id,dc.org_id) WHERE dc.device_id=$1 AND dc.org_id=$2 AND dc.local_slot=$3 AND (dc.sync_status<>'revoked' OR k.status<>'revoked')",[d.id,org,b.slot])).rowCount;
    if(conflict){await c.query("UPDATE ya_remote_enrollments SET state='failed',detail='SLOT_ALREADY_BOUND' WHERE id=$1 AND org_id=$2",[id,org]);return {state:'failed'};}
    await c.query("UPDATE ya_remote_enrollments SET state='captured',slot=$3,binding_hash=$4 WHERE id=$1 AND org_id=$2",[id,org,b.slot,binding]);return {state:'captured'};
   });return json(res,200,r);
  }
  fail('Ruta no encontrada',404);
 };
 return {admin,device};
}
module.exports={makeRemoteEnrollApi};

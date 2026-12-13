'use strict';
const crypto=require('node:crypto');
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function generation(v){if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))fail('Identificador de huella inválido');return hash(v);}
function localSlot(v){if(!Number.isInteger(v)||v<1||v>255)fail('Casilla inválida');return v;}
function claimCode(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<8;i++)s+=chars[crypto.randomInt(chars.length)];return s;}
function makeFingerprintApi({pool,tx,body,json,uuidValue,rate}){
 const remote=require('./remote-enrollment').makeRemoteEnrollApi({pool,tx,body,json,uuidValue,rate});
 const lock=(c,org)=>c.query("SELECT pg_advisory_xact_lock(hashtext('yarumo-people:'||$1::text))",[org]);
 const audit=(c,s,action,id)=>c.query('INSERT INTO ya_audit_logs(org_id,admin_id,action,target_id) VALUES($1,$2,$3,$4)',[s.org_id,s.admin_id,action,id]);
 const device=async(req,res,d,route,method)=>{
  if(route.startsWith('/api/device/fingerprints/remote/'))return remote.device(req,res,d,route,method);
  if(method!=='POST'||route!=='/api/device/fingerprints/claim')fail('Ruta no encontrada',404);
  rate('fingerprint-claim:'+d.id,6);
  const b=await body(req,2048),slot=localSlot(b.slot),current=generation(b.generation),binding=generation(b.proposedGeneration);
  const result=await tx(async c=>{
   await lock(c,d.org_id);
   const enabled=await c.query('SELECT id FROM ya_devices WHERE id=$1 AND org_id=$2 AND active AND hardware_code IS NOT NULL FOR SHARE',[d.id,d.org_id]);if(!enabled.rowCount)fail('Lector deshabilitado',403);
   const old=await c.query("SELECT dc.binding_hash,dc.sync_status,k.status FROM ya_device_credentials dc JOIN ya_credentials k ON (k.id,k.person_id,k.org_id)=(dc.credential_id,dc.person_id,dc.org_id) WHERE dc.device_id=$1 AND dc.org_id=$2 AND dc.local_slot=$3",[d.id,d.org_id,slot]);
   if(old.rows[0]&&old.rows[0].sync_status!=='revoked'&&old.rows[0].status!=='revoked'){
    if(old.rows[0].binding_hash===current&&old.rows[0].sync_status==='synced'&&old.rows[0].status==='active')return {state:'linked'};
    fail('Revoca la asociación anterior de esta casilla desde la web',409);
   }
   await c.query('DELETE FROM ya_fingerprint_claims WHERE org_id=$1 AND device_id=$2 AND (expires_at<=now() OR slot=$3)',[d.org_id,d.id,slot]);
   const code=claimCode();
   const q=await c.query("INSERT INTO ya_fingerprint_claims(org_id,device_id,slot,binding_hash,code_hash,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '5 minutes') RETURNING expires_at",[d.org_id,d.id,slot,binding,hash(code)]);
   return {state:'pending',code,expiresAt:q.rows[0].expires_at,slot};
  });
  return json(res,200,result);
 };
 const admin=async(req,res,s,route,method)=>{
  if(route.startsWith('/api/fingerprints/remote/'))return remote.admin(req,res,s,route,method);
  if(s.role!=='owner')fail('Solo el titular administra las huellas',403);
  const org=s.org_id;
  if(method==='GET'&&route==='/api/fingerprints'){
   const q=await pool.query("SELECT dc.credential_id,dc.local_slot AS slot,dc.device_id,d.name AS device_name,dc.person_id,p.name,p.code,dc.sync_status,k.status,k.created_at FROM ya_device_credentials dc JOIN ya_credentials k ON (k.id,k.person_id,k.org_id)=(dc.credential_id,dc.person_id,dc.org_id) JOIN ya_devices d ON (d.id,d.org_id)=(dc.device_id,dc.org_id) JOIN ya_people p ON (p.id,p.org_id)=(dc.person_id,dc.org_id) WHERE dc.org_id=$1 AND k.kind='fingerprint' AND dc.binding_hash IS NOT NULL ORDER BY d.name,dc.local_slot LIMIT 5000",[org]);
   return json(res,200,{items:q.rows});
  }
  if(method==='POST'&&route==='/api/fingerprints/inspect'){
   rate('fingerprint-inspect:'+org,20);
   const b=await body(req,2048),code=typeof b.code==='string'?b.code.trim().toUpperCase():'';
   if(!/^[A-HJ-NP-Z2-9]{8}$/.test(code))fail('Código inválido');
   const q=await pool.query("SELECT c.id,c.slot,c.expires_at,d.name AS device_name,d.hardware_code FROM ya_fingerprint_claims c JOIN ya_devices d ON (d.id,d.org_id)=(c.device_id,c.org_id) WHERE c.org_id=$1 AND c.code_hash=$2 AND c.used_at IS NULL AND c.expires_at>now() AND d.active",[org,hash(code)]);
   if(!q.rowCount)fail('Código expirado o no disponible',404);
   return json(res,200,q.rows[0]);
  }
  if(method==='POST'&&route==='/api/fingerprints/confirm'){
   rate('fingerprint-confirm:'+org,12);
   const b=await body(req,2048),id=uuidValue(b.claimId),pid=uuidValue(b.personId),code=typeof b.code==='string'?b.code.trim().toUpperCase():'';
   if(b.verified!==true||!/^[A-HJ-NP-Z2-9]{8}$/.test(code))fail('Confirma la identidad física y el código del lector');
   const out=await tx(async c=>{
    await lock(c,org);
    const q=await c.query("SELECT c.* FROM ya_fingerprint_claims c JOIN ya_devices d ON (d.id,d.org_id)=(c.device_id,c.org_id) WHERE c.id=$1 AND c.org_id=$2 AND c.code_hash=$3 AND c.used_at IS NULL AND c.expires_at>now() AND d.active FOR UPDATE OF c",[id,org,hash(code)]);
    const claim=q.rows[0];if(!claim)fail('Solicitud expirada, usada o inválida',409);
    const person=(await c.query('SELECT id,name,code FROM ya_people WHERE id=$1 AND org_id=$2 AND active FOR SHARE',[pid,org])).rows[0];if(!person)fail('Persona no disponible',404);
    const existing=(await c.query("SELECT dc.credential_id,dc.sync_status,k.status FROM ya_device_credentials dc JOIN ya_credentials k ON (k.id,k.person_id,k.org_id)=(dc.credential_id,dc.person_id,dc.org_id) WHERE dc.device_id=$1 AND dc.org_id=$2 AND dc.local_slot=$3 FOR UPDATE OF dc",[claim.device_id,org,claim.slot])).rows[0];
    if(existing&&existing.sync_status!=='revoked')fail('La casilla ya está asociada. Revoca primero la asociación anterior',409);
    if(existing&&existing.status!=='revoked')fail('Credencial anterior aún activa',409);
    await c.query('INSERT INTO ya_device_assignments(org_id,device_id,person_id,active) VALUES($1,$2,$3,true) ON CONFLICT(device_id,person_id) DO UPDATE SET active=true',[org,claim.device_id,pid]);
    const cred=(await c.query("INSERT INTO ya_credentials(org_id,person_id,kind,status,format_version) VALUES($1,$2,'fingerprint','active','as608-local-v1') RETURNING id",[org,pid])).rows[0].id;
    // Revoked mappings retain their credential history; the slot may be explicitly rebound.
    if(existing)await c.query("DELETE FROM ya_device_credentials WHERE device_id=$1 AND org_id=$2 AND credential_id=$3 AND sync_status='revoked'",[claim.device_id,org,existing.credential_id]);
    await c.query("INSERT INTO ya_device_credentials(org_id,device_id,credential_id,person_id,local_slot,sync_status,synced_at,binding_hash) VALUES($1,$2,$3,$4,$5,'synced',now(),$6)",[org,claim.device_id,cred,pid,claim.slot,claim.binding_hash]);
    await c.query('UPDATE ya_fingerprint_claims SET used_at=now() WHERE id=$1 AND org_id=$2',[id,org]);
    await audit(c,s,'fingerprint.bind',cred);return {ok:true,credentialId:cred,person,slot:claim.slot};
   });
   return json(res,201,out);
  }
  if(method==='POST'&&route==='/api/fingerprints/revoke'){
   const b=await body(req,2048),cid=uuidValue(b.credentialId),did=uuidValue(b.deviceId);
   const out=await tx(async c=>{
    await lock(c,org);
    const q=await c.query("UPDATE ya_device_credentials SET sync_status='revoked' WHERE org_id=$1 AND device_id=$2 AND credential_id=$3 AND binding_hash IS NOT NULL AND sync_status<>'revoked' RETURNING local_slot",[org,did,cid]);
    if(!q.rowCount)fail('Asociación no activa',404);
    await c.query("UPDATE ya_credentials SET status='revoked',revoked_at=now() WHERE org_id=$1 AND id=$2 AND kind='fingerprint'",[org,cid]);
    await c.query('DELETE FROM ya_fingerprint_claims WHERE org_id=$1 AND device_id=$2 AND slot=$3',[org,did,q.rows[0].local_slot]);
    await audit(c,s,'fingerprint.revoke',cid);return {ok:true};
   });return json(res,200,out);
  }
  fail('Ruta no encontrada',404);
 };
 return {device,admin};
}
module.exports={makeFingerprintApi,generation,localSlot,claimCode};

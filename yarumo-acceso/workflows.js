'use strict';
const {valueFor}=require('./people');
const {csvExport}=require('./people-bulk');
const {generation}=require('./fingerprints');
const bad=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const baseFields=[{id:'name',label:'Nombre',kind:'text'},{id:'code',label:'Código',kind:'text'},{id:'active',label:'Estado activo',kind:'boolean'}];
const basic={name:'to_jsonb(p.name)',code:'to_jsonb(p.code)',active:'to_jsonb(p.active)'};
const textKinds=['text','long','email','phone'];
const rangeKinds=['integer','decimal','date'];
function fieldCatalog(fields){return [...baseFields,...fields.filter(f=>f.active)];}
function operators(f){
 const r=['eq','ne','empty','not_empty'];
 if(textKinds.includes(f.kind))r.push('contains','not_contains','starts','ends');
 if(rangeKinds.includes(f.kind))r.push('gt','gte','lt','lte','between');
 if(f.kind==='multi')return ['has','has_any','has_all','empty','not_empty'];
 if(f.kind==='select')r.push('in');
 return r;
}
function compileFilters(tree,fields,args=[]){
 const fs=new Map(fieldCatalog(fields).map(f=>[f.id,f]));let count=0;
 const param=(v,type)=>{args.push(v);return '$'+args.length+'::'+type;};
 function walk(n,depth){
  if(!n||typeof n!=='object'||Array.isArray(n)||depth>4)bad('Grupo de filtros inválido o demasiado profundo');
  if(Array.isArray(n.children)){
   if(!['and','or'].includes(n.op)||n.children.length<1||n.children.length>20)bad('Cada grupo requiere de 1 a 20 condiciones');
   return '('+n.children.map(x=>walk(x,depth+1)).join(n.op==='and'?' AND ':' OR ')+')';
  }
  if(++count>50)bad('Máximo 50 condiciones');
  const f=fs.get(n.field);if(!f||!operators(f).includes(n.op))bad('Campo inexistente, archivado u operador incompatible');
  const x=Object.hasOwn(basic,f.id)?basic[f.id]:'(p.custom_data->'+param(f.id,'text')+')';
  const empty='('+x+" IS NULL OR "+x+"='null'::jsonb OR "+x+"='\"\"'::jsonb OR "+x+"='[]'::jsonb)";
  if(n.op==='empty')return empty;
  if(n.op==='not_empty')return 'NOT '+empty;
  const typed=v=>{const a=valueFor(f,v);if(a===null)bad('Valor de filtro obligatorio: '+f.label);return a;};
  const j=v=>param(JSON.stringify(v),'jsonb');
  const text='lower('+x+" #>> '{}')";
  let expr;
  if(n.op==='in'){
   if(!Array.isArray(n.value)||!n.value.length||n.value.length>100)bad('Selección de filtro inválida');
   expr=x+' IN ('+n.value.map(v=>j(typed(v))).join(',')+')';
  }else if(['has','has_any','has_all'].includes(n.op)){
   const vals=n.op==='has'?[n.value]:n.value;
   const v=typed(vals);
   expr=n.op==='has_any'?'('+v.map(a=>x+' @> '+j([a])).join(' OR ')+')':x+' @> '+j(v);
  }else if(n.op==='between'){
   if(!Array.isArray(n.value)||n.value.length!==2)bad('El intervalo requiere dos valores');
   const a=typed(n.value[0]),b=typed(n.value[1]);if(a>b)bad('Intervalo invertido');
   expr=x+' BETWEEN '+j(a)+' AND '+j(b);
  }else if(['contains','not_contains','starts','ends'].includes(n.op)){
   if(typeof n.value!=='string'||!n.value.trim()||n.value.length>250||n.value.includes('\u0000'))bad('Texto de búsqueda inválido');
   const v=param(n.value.trim(),'text');
   if(n.op==='contains'||n.op==='not_contains')expr='strpos('+text+',lower('+v+'))'+(n.op==='contains'?'>0':'=0');
   else expr=(n.op==='starts'?'left':'right')+'('+text+',length('+v+'))=lower('+v+')';
  }else{
   const op={eq:'=',ne:'<>',gt:'>',gte:'>=',lt:'<',lte:'<='}[n.op];expr=x+' '+op+' '+j(typed(n.value));
  }
  return '(NOT '+empty+' AND ('+expr+'))';
 }
 return walk(tree,0);
}
const queryCols='id,name,filters,active,revision,created_at,updated_at';
const activityCols='id,name,query_id,active,revision,created_at,updated_at';
const dateValue=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))bad('Fecha y hora con zona horaria requerida');return new Date(v);};
function sessionTimes(b){
 const t=[b.starts_at,b.late_at,b.absence_at,b.ends_at].map(dateValue);
 if(t[0]>t[1]||t[1]>t[2]||t[2]>t[3]||t[0]>=t[3]||t[3]-t[0]>48*3600000)bad('El horario debe seguir inicio, límite de puntualidad, inasistencia y cierre (máximo 48 h)');
 return t;
}
function participantStatus(p,s,now){
 if(p.occurred_at)return new Date(p.occurred_at)>new Date(s.late_at)?'late':'present';
 if(p.excuse)return 'excused';
 if(s.closed_at)return 'absent';
 if(now>=new Date(s.absence_at))return 'pending_absence';
 return 'pending';
}
function makeWorkflowApi({pool,tx,body,json,uuid,uuidValue,requireLength}){
 const fields=(c,org)=>c.query('SELECT id,label,kind,options,active,required,revision FROM ya_person_fields WHERE org_id=$1 ORDER BY position,id',[org]).then(r=>r.rows);
 const lock=(c,org)=>c.query("SELECT pg_advisory_xact_lock(hashtext('yarumo-people:'||$1::text))",[org]);
 const audit=(c,s,action,id)=>c.query('INSERT INTO ya_audit_logs(org_id,admin_id,action,target_id) VALUES($1,$2,$3,$4)',[s.org_id,s.admin_id,action,id]);
 const revision=(b,old)=>{if(!old)bad('Registro no encontrado',404);if(b.revision!==old.revision)bad('Registro modificado. Recarga antes de guardar.',409);};
 const readOne=async(c,sql,args)=>{const r=await c.query(sql,args);if(!r.rows[0])bad('Registro no encontrado',404);return r.rows[0];};
 const getQuery=(c,org,id)=>readOne(c,'SELECT '+queryCols+' FROM ya_saved_queries WHERE id=$1 AND org_id=$2',[id,org]);
 async function queryResult(c,org,filters,onlyActive=false,max=100){
  const fs=await fields(c,org),args=[org];
  const where='p.org_id=$1'+(onlyActive?' AND p.active':'')+' AND '+compileFilters(filters,fs,args);
  const n=await c.query('SELECT count(*)::int AS n FROM ya_people p WHERE '+where,args);
  const r=await c.query('SELECT p.id,p.name,p.code,p.active FROM ya_people p WHERE '+where+' ORDER BY lower(p.name),p.id LIMIT '+String(max),args);
  return {total:n.rows[0].n,items:r.rows,fields:fs};
 }
 async function activityList(c,org){
  return (await c.query('SELECT a.id,a.name,a.query_id,a.active,a.revision,q.name AS query_name,q.active AS query_active,ARRAY(SELECT d.device_id FROM ya_activity_devices d WHERE d.activity_id=a.id AND d.org_id=a.org_id AND d.active ORDER BY d.device_id) AS devices FROM ya_activities a JOIN ya_saved_queries q ON (q.id,q.org_id)=(a.query_id,a.org_id) WHERE a.org_id=$1 ORDER BY lower(a.name),a.id',[org])).rows;
 }
 async function sessionDetail(c,org,id){
  const s=await readOne(c,'SELECT s.id,s.name,s.activity_id,coalesce(s.query_snapshot->>\'activityName\',a.name) AS activity_name,s.starts_at,s.late_at,s.absence_at,s.ends_at,s.closed_at,ARRAY(SELECT d.device_id FROM ya_session_devices d WHERE d.session_id=s.id AND d.org_id=s.org_id ORDER BY d.device_id) AS devices FROM ya_activity_sessions s JOIN ya_activities a ON (a.id,a.org_id)=(s.activity_id,s.org_id) WHERE s.id=$1 AND s.org_id=$2',[id,org]);
  const r=await c.query('SELECT p.person_id,p.name_snapshot AS name,p.code_snapshot AS code,p.excuse,r.occurred_at,r.source,r.device_id FROM ya_activity_participants p LEFT JOIN ya_activity_records r ON (r.session_id,r.person_id,r.org_id)=(p.session_id,p.person_id,p.org_id) WHERE p.session_id=$1 AND p.org_id=$2 ORDER BY lower(p.name_snapshot),p.person_id',[id,org]);
  const now=new Date(),counts={present:0,late:0,excused:0,pending:0,pending_absence:0,absent:0};
  const items=r.rows.map(p=>{const status=participantStatus(p,s,now);counts[status]++;return {...p,status};});
  return {session:s,counts,items,now:now.toISOString()};
 }
 return async function workflow(req,res,s,route,method){
  if(s.role!=='owner')bad('Solo el titular administra consultas y actividades',403);
  const org=s.org_id;
  const qm=route.match(/^\/api\/queries\/([a-f0-9-]+)$/i),am=route.match(/^\/api\/activities\/([a-f0-9-]+)$/i),sm=route.match(/^\/api\/activity-sessions\/([a-f0-9-]+)(?:\/(record|excuse|close))?$/i);
  if(method==='GET'&&route==='/api/attendance-alerts'){
   const q=await pool.query("SELECT a.session_id,a.person_id,a.kind,a.state,a.severity,a.created_at,a.updated_at,a.resolved_at,s.name AS session_name,p.name_snapshot AS name,p.code_snapshot AS code FROM ya_attendance_alerts a JOIN ya_activity_sessions s ON (s.id,s.org_id)=(a.session_id,a.org_id) JOIN ya_activity_participants p ON (p.session_id,p.person_id,p.org_id)=(a.session_id,a.person_id,a.org_id) WHERE a.org_id=$1 ORDER BY (a.state='open') DESC,a.updated_at DESC,a.session_id,a.person_id,a.kind LIMIT 500",[org]);
   return json(res,200,{items:q.rows,limit:500,intervalMinutes:5});
  }
  const qe=route.match(/^\/api\/queries\/([a-f0-9-]+)\/export$/i),se=route.match(/^\/api\/activity-sessions\/([a-f0-9-]+)\/export$/i);
  if(method==='GET'&&(qe||se)){
   let csv,filename;
   if(qe){
    const qid=uuidValue(qe[1]);
    csv=await tx(async c=>{await lock(c,org);const q=await getQuery(c,org,qid),fs=await fields(c,org),args=[org];
     const where='p.org_id=$1 AND '+compileFilters(q.filters,fs,args);
     const n=(await c.query('SELECT count(*)::int AS n,coalesce(sum(octet_length(p.custom_data::text)),0)::bigint AS bytes FROM ya_people p WHERE '+where,args)).rows[0];
     if(n.n>2000||Number(n.bytes)>16*1024*1024)bad('Exportación limitada a 2000 personas / 16 MiB',409);
     const r=await c.query('SELECT p.name,p.code,p.active,p.custom_data FROM ya_people p WHERE '+where+' ORDER BY lower(p.name),p.id LIMIT 2001',args);
     return csvExport(fs,r.rows);
    });filename='yarumo-consulta.csv';
   }else{
    const d=await sessionDetail(pool,org,uuidValue(se[1]));
    const safe=v=>{const s=String(v??'');return /^[=+\-@\t\r']/.test(s)?"'"+s:s;};
    const labels={present:'Puntual',late:'Retraso',pending:'Pendiente',pending_absence:'Posible inasistencia',absent:'Inasistencia',excused:'Justificado'};
    const rows=[['Nombre','Código','Estado','Registro UTC','Origen','Justificación'],...d.items.map(p=>[safe(p.name),safe(p.code),labels[p.status],p.occurred_at?new Date(p.occurred_at).toISOString():'',p.source||'',safe(p.excuse)])];
    csv='\ufeff'+rows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(';')).join('\r\n')+'\r\n';filename='yarumo-asistencia.csv';
   }
   res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+filename+'"','Cache-Control':'no-store'});return res.end(csv);
  }
  if(method==='GET'&&route==='/api/queries'){
   const [q,fs]=await Promise.all([pool.query('SELECT '+queryCols+' FROM ya_saved_queries WHERE org_id=$1 ORDER BY lower(name),id',[org]),fields(pool,org)]);
   return json(res,200,{items:q.rows,fields:fieldCatalog(fs).map(f=>({...f,operators:operators(f)}))});
  }
  if(method==='POST'&&route==='/api/queries/preview'){
   const b=await body(req,24000);
   const result=await tx(async c=>{await lock(c,org);return queryResult(c,org,b.filters);});
   return json(res,200,{total:result.total,items:result.items});
  }
  if((method==='POST'&&route==='/api/queries')||(method==='PATCH'&&qm)){
   const b=await body(req,24000),id=qm?uuidValue(qm[1]):uuid(),name=requireLength(b.name,1,100,'Consulta');
   if(typeof b.active!=='boolean')bad('Estado inválido');
   const r=await tx(async c=>{await lock(c,org);if(qm)revision(b,await getQuery(c,org,id));else if((await c.query('SELECT count(*)::int AS n FROM ya_saved_queries WHERE org_id=$1',[org])).rows[0].n>=200)bad('Límite de 200 consultas');
    compileFilters(b.filters,await fields(c,org));
    const args=[id,org,name,JSON.stringify(b.filters),b.active];
    const q=qm?await c.query('UPDATE ya_saved_queries SET name=$3,filters=$4::jsonb,active=$5,revision=revision+1,updated_at=now() WHERE id=$1 AND org_id=$2 RETURNING '+queryCols,args):await c.query('INSERT INTO ya_saved_queries(id,org_id,name,filters,active) VALUES($1,$2,$3,$4::jsonb,$5) RETURNING '+queryCols,args);
    await audit(c,s,qm?'query.edit':'query.create',id);return q.rows[0];});
   return json(res,qm?200:201,r);
  }
  if(method==='GET'&&route==='/api/activities'){
   const [items,queries,devices]=await Promise.all([activityList(pool,org),pool.query('SELECT id,name,active FROM ya_saved_queries WHERE org_id=$1 ORDER BY lower(name)',[org]),pool.query('SELECT id,name,active,hardware_code FROM ya_devices WHERE org_id=$1 ORDER BY lower(name)',[org])]);
   return json(res,200,{items,queries:queries.rows,devices:devices.rows});
  }
  if((method==='POST'&&route==='/api/activities')||(method==='PATCH'&&am)){
   const b=await body(req,24000),id=am?uuidValue(am[1]):uuid(),name=requireLength(b.name,1,100,'Actividad'),qid=uuidValue(b.query_id);
   if(typeof b.active!=='boolean'||!Array.isArray(b.devices)||b.devices.length>100)bad('Configuración inválida');
   const ids=[...new Set(b.devices.map(x=>uuidValue(x)))];
   const r=await tx(async c=>{await lock(c,org);if(am)revision(b,await readOne(c,'SELECT '+activityCols+' FROM ya_activities WHERE id=$1 AND org_id=$2',[id,org]));else if((await c.query('SELECT count(*)::int AS n FROM ya_activities WHERE org_id=$1',[org])).rows[0].n>=200)bad('Límite de 200 actividades');
    const query=await getQuery(c,org,qid);if(b.active&&!query.active)bad('Consulta archivada');
    const ds=await c.query('SELECT id FROM ya_devices WHERE org_id=$1 AND active AND id=ANY($2::uuid[])',[org,ids]);if(ds.rowCount!==ids.length)bad('Lector desconocido o inactivo');
    const args=[id,org,name,qid,b.active];
    const q=am?await c.query('UPDATE ya_activities SET name=$3,query_id=$4,active=$5,revision=revision+1,updated_at=now() WHERE id=$1 AND org_id=$2 RETURNING '+activityCols,args):await c.query('INSERT INTO ya_activities(id,org_id,name,query_id,active) VALUES($1,$2,$3,$4,$5) RETURNING '+activityCols,args);
    await c.query('UPDATE ya_activity_devices SET active=false WHERE org_id=$1 AND activity_id=$2',[org,id]);
    await c.query('INSERT INTO ya_activity_devices(org_id,activity_id,device_id,active) SELECT $1,$2,x,true FROM unnest($3::uuid[]) x ON CONFLICT(activity_id,device_id) DO UPDATE SET active=true',[org,id,ids]);
    await audit(c,s,am?'activity.edit':'activity.create',id);return {...q.rows[0],devices:ids};});
   return json(res,am?200:201,r);
  }
  if(method==='GET'&&route==='/api/activity-sessions'){
   const q=await pool.query("SELECT s.id,s.name,coalesce(s.query_snapshot->>\'activityName\',a.name) AS activity_name,s.starts_at,s.late_at,s.absence_at,s.ends_at,s.closed_at,(SELECT count(*)::int FROM ya_activity_participants p WHERE p.session_id=s.id AND p.org_id=s.org_id) AS total,(SELECT count(*)::int FROM ya_activity_records r WHERE r.session_id=s.id AND r.org_id=s.org_id) AS recorded FROM ya_activity_sessions s JOIN ya_activities a ON (a.id,a.org_id)=(s.activity_id,s.org_id) WHERE s.org_id=$1 ORDER BY s.starts_at DESC,s.id LIMIT 200",[org]);
   return json(res,200,{items:q.rows});
  }
  if(method==='POST'&&route==='/api/activity-sessions'){
   const b=await body(req,24000),id=uuid(),aid=uuidValue(b.activity_id),name=requireLength(b.name,1,100,'Sesión'),t=sessionTimes(b);
   const r=await tx(async c=>{await lock(c,org);
    const a=await readOne(c,'SELECT '+activityCols+' FROM ya_activities WHERE id=$1 AND org_id=$2 AND active',[aid,org]);
    const overlap=await c.query("SELECT 1 FROM ya_activity_sessions WHERE org_id=$1 AND activity_id=$2 AND starts_at<$4 AND ends_at>$3 LIMIT 1",[org,aid,t[0],t[3]]);if(overlap.rowCount)bad('Ya existe una sesión de esta actividad que coincide con el horario',409);
    const q=await getQuery(c,org,a.query_id);if(!q.active)bad('Consulta archivada');
    const result=await queryResult(c,org,q.filters,true,2001);if(!result.total)bad('La consulta no tiene personas activas');if(result.total>2000)bad('Máximo 2000 personas por sesión');
    const ds=(await c.query('SELECT d.device_id FROM ya_activity_devices d JOIN ya_devices r ON (r.id,r.org_id)=(d.device_id,d.org_id) WHERE d.activity_id=$1 AND d.org_id=$2 AND d.active AND r.active',[aid,org])).rows.map(x=>x.device_id);
    await c.query('INSERT INTO ya_activity_sessions(id,org_id,activity_id,name,starts_at,late_at,absence_at,ends_at,query_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)',[id,org,aid,name,...t,JSON.stringify({id:q.id,name:q.name,revision:q.revision,activityName:a.name,filters:q.filters,fields:result.fields.map(f=>({id:f.id,label:f.label,kind:f.kind}))})]);
    await c.query('INSERT INTO ya_session_devices(org_id,session_id,device_id) SELECT $1,$2,x FROM unnest($3::uuid[]) x',[org,id,ds]);
    await c.query('INSERT INTO ya_activity_participants(org_id,session_id,person_id,name_snapshot,code_snapshot) SELECT $1,$2,x.id,x.name,x.code FROM jsonb_to_recordset($3::jsonb) AS x(id uuid,name text,code text)',[org,id,JSON.stringify(result.items)]);
    await audit(c,s,'activity.session.create',id);return {id,total:result.total,devices:ds};});
   return json(res,201,r);
  }
  if(sm){
   const id=uuidValue(sm[1]);
   if(method==='GET'&&!sm[2])return json(res,200,await sessionDetail(pool,org,id));
   if(method==='POST'&&sm[2]){
    const b=await body(req,24000);
    const r=await tx(async c=>{await lock(c,org);
     const session=await readOne(c,'SELECT id,starts_at,late_at,absence_at,ends_at,closed_at FROM ya_activity_sessions WHERE id=$1 AND org_id=$2 FOR UPDATE',[id,org]);
     if(session.closed_at)bad('Sesión cerrada',409);
     if(sm[2]==='close'){
      if(new Date()<new Date(session.ends_at))bad('Solo se puede cerrar después del horario final',409);
      await c.query('UPDATE ya_activity_sessions SET closed_at=now() WHERE id=$1 AND org_id=$2',[id,org]);await audit(c,s,'activity.session.close',id);return {ok:true};
     }
     const pid=uuidValue(b.person_id);await readOne(c,'SELECT person_id FROM ya_activity_participants WHERE session_id=$1 AND org_id=$2 AND person_id=$3',[id,org,pid]);
     if(sm[2]==='excuse'){
      const excuse=b.excuse===null?null:requireLength(b.excuse,1,250,'Justificación');
      await c.query('UPDATE ya_activity_participants SET excuse=$4 WHERE session_id=$1 AND org_id=$2 AND person_id=$3',[id,org,pid,excuse]);await audit(c,s,'activity.session.excuse',pid);return {ok:true};
     }
     const now=new Date();if(now<new Date(session.starts_at)||now>new Date(session.ends_at))bad('Fuera del horario de sesión',409);
     const q=await c.query("INSERT INTO ya_activity_records(org_id,session_id,person_id,admin_id,occurred_at,source) VALUES($1,$2,$3,$4,$5,'manual') ON CONFLICT(session_id,person_id) DO NOTHING RETURNING person_id",[org,id,pid,s.admin_id,now]);
     if(q.rowCount)await audit(c,s,'activity.session.record',pid);
     return {ok:true,duplicate:!q.rowCount};
    });
    return json(res,200,r);
   }
  }
  bad('Ruta no encontrada',404);
 };
}
// A scan is accepted only when the reader already has a centrally verified,
// active fingerprint-to-person mapping. Never infer identity from a bare slot.
function makeActivityDeviceApi({pool,tx,body,json,uuidValue,rate}){
 return async function(req,res,dev,route,method){
  const org=dev.org_id,id=dev.id;
  rate('activity-device:'+id,120);
  if(method==='GET'&&route==='/api/device/activities'){
   const q=await pool.query("SELECT s.id,s.name,s.activity_id,s.starts_at,s.late_at,s.absence_at,s.ends_at FROM ya_session_devices d JOIN ya_activity_sessions s ON (s.id,s.org_id)=(d.session_id,d.org_id) JOIN ya_devices r ON (r.id,r.org_id)=(d.device_id,d.org_id) JOIN ya_activities a ON (a.id,a.org_id)=(s.activity_id,s.org_id) WHERE d.org_id=$1 AND d.device_id=$2 AND r.active AND a.active AND s.closed_at IS NULL AND s.ends_at>now() AND s.starts_at<now()+interval '48 hours' ORDER BY s.starts_at,s.id LIMIT 101",[org,id]);
   if(q.rows.length>100)bad('Demasiadas sesiones asignadas',409);
   return json(res,200,{items:q.rows,serverTime:new Date().toISOString(),mode:'online'});
  }
  if(method==='POST'&&route==='/api/device/activities/scan'){
   const b=await body(req,2048),eventId=uuidValue(b.eventId),slot=b.slot,binding=generation(b.generation);
   if(!Number.isInteger(slot)||slot<1||slot>100000)bad('Posición de credencial inválida');
   const result=await tx(async c=>{
    await c.query("SELECT pg_advisory_xact_lock(hashtext('yarumo-people:'||$1::text))",[org]);
    const enabled=await c.query('SELECT id FROM ya_devices WHERE id=$1 AND org_id=$2 AND active FOR SHARE',[id,org]);
    if(!enabled.rowCount)bad('Dispositivo deshabilitado',403);
    const old=(await c.query('SELECT slot,result,binding_hash FROM ya_activity_scans WHERE device_id=$1 AND org_id=$2 AND event_id=$3',[id,org,eventId])).rows[0];
    if(old){if(old.slot!==slot||old.binding_hash!==binding)bad('Identificador de evento reutilizado con otra credencial',409);return {...old.result,replayed:true};}
    const when=new Date();
    const map=await c.query("SELECT p.id,p.name FROM ya_device_credentials dc JOIN ya_credentials k ON (k.id,k.person_id,k.org_id)=(dc.credential_id,dc.person_id,dc.org_id) JOIN ya_device_assignments a ON (a.device_id,a.person_id,a.org_id)=(dc.device_id,dc.person_id,dc.org_id) JOIN ya_people p ON (p.id,p.org_id)=(dc.person_id,dc.org_id) WHERE dc.org_id=$1 AND dc.device_id=$2 AND dc.local_slot=$3 AND dc.binding_hash=$4 AND dc.sync_status='synced' AND k.status='active' AND k.kind='fingerprint' AND k.revoked_at IS NULL AND a.active AND p.active",[org,id,slot,binding]);
    let result={eventId,accepted:false,reason:'credential_not_mapped',activities:[]};
    if(map.rowCount===1){
     const person=map.rows[0];
     const sessions=await c.query("SELECT s.id,s.name,s.activity_id,s.late_at FROM ya_session_devices d JOIN ya_activity_sessions s ON (s.id,s.org_id)=(d.session_id,d.org_id) JOIN ya_activity_participants p ON (p.session_id,p.org_id)=(s.id,s.org_id) JOIN ya_activities a ON (a.id,a.org_id)=(s.activity_id,s.org_id) WHERE d.org_id=$1 AND d.device_id=$2 AND p.person_id=$3 AND a.active AND s.closed_at IS NULL AND s.starts_at<=$4 AND s.ends_at>$4 ORDER BY s.id LIMIT 101",[org,id,person.id,when]);
     if(sessions.rows.length>100)bad('Demasiadas actividades simultáneas',409);
     const results=[];
     for(const s of sessions.rows){
      const q=await c.query("INSERT INTO ya_activity_records(org_id,session_id,person_id,device_id,occurred_at,source) VALUES($1,$2,$3,$4,$5,'device') ON CONFLICT(session_id,person_id) DO NOTHING RETURNING occurred_at",[org,s.id,person.id,id,when]);
      const recorded=q.rowCount?q.rows[0]:(await c.query('SELECT occurred_at FROM ya_activity_records WHERE org_id=$1 AND session_id=$2 AND person_id=$3',[org,s.id,person.id])).rows[0];
      results.push({sessionId:s.id,activityId:s.activity_id,name:s.name,status:new Date(recorded.occurred_at)>new Date(s.late_at)?'late':'present',duplicate:!q.rowCount});
     }
     result={eventId,accepted:results.length>0,reason:results.length?'matched':'no_matching_session',person:{id:person.id,name:person.name},activities:results};
    }
    await c.query('INSERT INTO ya_activity_scans(org_id,device_id,event_id,slot,result,occurred_at,binding_hash) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7)',[org,id,eventId,slot,JSON.stringify(result),when,binding]);
    await c.query('UPDATE ya_devices SET last_seen_at=now() WHERE id=$1 AND org_id=$2',[id,org]);
    return result;
   });
   return json(res,200,result);
  }
  bad('Ruta de actividades no encontrada',404);
 };
}
module.exports={makeWorkflowApi,makeActivityDeviceApi,compileFilters,fieldCatalog,operators,sessionTimes,participantStatus};

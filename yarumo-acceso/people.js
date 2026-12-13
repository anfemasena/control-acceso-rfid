'use strict';
// Universal fields — validated JSONB values keyed by immutable field UUIDs.
const TYPES=['text','long','integer','decimal','date','boolean','select','multi','email','phone'];
const MAX_FIELDS=60;
const own=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k);
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function invalid(message,status=400){throw Object.assign(new Error(message),{status});}
function str(v,max,label,min=1){
 if(typeof v!=='string'||v.trim().length<min||v.trim().length>max||v.includes('\u0000'))invalid(label+': texto inválido');
 return v.trim();
}
function valueFor(f,v){
 if(v===undefined||v===null||v===''||(Array.isArray(v)&&v.length===0))return null;
 const bad=()=>invalid('Campo '+f.label+': valor incompatible con '+f.kind);
 switch(f.kind){
 case 'text': return str(v,250,f.label);
 case 'long': return str(v,2000,f.label);
 case 'phone': return str(v,50,f.label);
 case 'email': {const x=str(v,200,f.label).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))bad();return x;}
 case 'integer': if(!Number.isSafeInteger(v))bad();return v;
 case 'decimal': if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER)bad();return v;
 case 'date': {if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000'))bad();const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)bad();return v;}
 case 'boolean': if(typeof v!=='boolean')bad();return v;
 case 'select': if(typeof v!=='string'||!f.options.includes(v))bad();return v;
 case 'multi': if(!Array.isArray(v)||v.length>100||v.some(x=>typeof x!=='string'||!f.options.includes(x)))bad();return f.options.filter(x=>v.includes(x));
 default: bad();
 }
}
function fieldFor(b,old){
 if(!obj(b))invalid('Definición inválida');
 const label=str(b.label,80,'Nombre de campo'),kind=b.kind;
 if(!TYPES.includes(kind)||old&&old.kind!==kind)invalid('Tipo inválido o modificación de tipo no permitida');
 for(const k of ['required','unique_value','visible','active'])if(typeof b[k]!=='boolean')invalid('Configuración incompleta: '+k);
 if(b.unique_value&&['boolean','long','multi'].includes(kind))invalid('Este tipo no permite valor único');
 if(!Number.isInteger(b.position)||b.position<0||b.position>9999)invalid('Orden inválido');
 let options=[];
 if(['select','multi'].includes(kind)){
  if(!Array.isArray(b.options)||b.options.length<1||b.options.length>100)invalid('Define entre 1 y 100 opciones');
  options=b.options.map(x=>str(x,100,'Opción'));
  if(new Set(options).size!==options.length)invalid('Opciones repetidas');
 }
 const f={label,kind,required:b.required,unique_value:b.unique_value,visible:b.visible,active:b.active,position:b.position,options};
 f.default_value=valueFor(f,b.default_value);
 return f;
}
function normalizedData(fields,input,previous={},create=false){
 if(!obj(input)||!obj(previous))invalid('Valores personalizados inválidos');
 const allowed=new Map(fields.filter(f=>f.active).map(f=>[f.id,f]));
 const out={...previous};
 for(const k of Object.keys(input)){
  if(!allowed.has(k))invalid('Campo desconocido, archivado o de otra organización');
  const v=valueFor(allowed.get(k),input[k]);if(v===null)delete out[k];else out[k]=v;
 }
 for(const f of allowed.values()){
  if(create&&!own(input,f.id)&&f.default_value!==null&&f.default_value!==undefined)out[f.id]=f.default_value;
  const v=valueFor(f,out[f.id]);
  if(v===null){if(f.required)invalid('Campo obligatorio: '+f.label);delete out[f.id];}
  else out[f.id]=v;
 }
 if(JSON.stringify(out).length>60000)invalid('Registro personalizado demasiado grande');
 return out;
}
function publicRecord(row,fields){
 const data={};
 for(const f of fields)if(f.active&&own(row.custom_data||{},f.id))data[f.id]=row.custom_data[f.id];
 return {...row,custom_data:data};
}
const columns='id,label,kind,required,unique_value,visible,active,position,options,default_value,revision,created_at,updated_at';
const personColumns='id,name,code,active,created_at,updated_at,data_revision,custom_data';
const baseRecord=r=>({id:r.id,name:r.name,code:r.code,active:r.active,created_at:r.created_at});
function makePeopleApi({pool,tx,body,json,uuid,uuidValue,personCode,requireLength}){
 const fields=(c,org)=>c.query('SELECT '+columns+' FROM ya_person_fields WHERE org_id=$1 ORDER BY position,lower(label),id',[org]).then(r=>r.rows);
 const lock=(c,org)=>c.query("SELECT pg_advisory_xact_lock(hashtext('yarumo-people:'||$1::text))",[org]);
 const audit=(c,s,action,id)=>c.query('INSERT INTO ya_audit_logs(org_id,admin_id,action,target_id) VALUES($1,$2,$3,$4)',[s.org_id,s.admin_id,action,id]);
 const owner=s=>{if(s.role!=='owner')invalid('Solo el titular puede administrar campos y datos personalizados',403);};
 const rev=(b,old,key)=>{if(!Number.isInteger(b[key])||b[key]!==old[key])invalid('El registro cambió. Recarga antes de guardar.',409);};
 async function checkUnique(c,org,fs,data,except){
  for(const f of fs)if(f.active&&f.unique_value&&own(data,f.id)){
   const q=await c.query('SELECT 1 FROM ya_people WHERE org_id=$1 AND ($2::uuid IS NULL OR id<>$2) AND custom_data->$3::text=$4::jsonb LIMIT 1',[org,except,f.id,JSON.stringify(data[f.id])]);
   if(q.rowCount)invalid('Valor duplicado en '+f.label,409);
  }
 }
 async function savePerson(req,res,s,id,legacy){
  const b=await body(req,100000);if(!obj(b))invalid('Solicitud inválida');
  if(!legacy)owner(s);
  if(legacy&&own(b,'custom_data'))invalid('Utiliza la ruta de registros personalizados');
  const org=s.org_id;
  const r=await tx(async c=>{
   await lock(c,org);
   const fs=await fields(c,org);
   let old=null;
   if(id){
    const q=await c.query('SELECT '+personColumns+' FROM ya_people WHERE id=$1 AND org_id=$2 FOR UPDATE',[id,org]);old=q.rows[0];if(!old)invalid('Persona no encontrada',404);
    if(!legacy)rev(b,old,'data_revision');
   }
   if(legacy&&id&&typeof b.active!=='boolean')invalid('Estado inválido');
   if(own(b,'active')&&typeof b.active!=='boolean')invalid('Estado inválido');
   if(legacy&&id&&(own(b,'name')||own(b,'code')))invalid('Utiliza la ruta de registros personalizados');
   const name=old&&!own(b,'name')?old.name:requireLength(b.name,2,120,'Nombre');
   const code=old&&!own(b,'code')?old.code:personCode(b.code);
   const active=own(b,'active')?b.active:(old?.active??true);
   // Legacy deactivation remains possible, but all newly created identities obey required fields.
   const data=legacy&&old?old.custom_data:normalizedData(fs,own(b,'custom_data')?b.custom_data:{},old?.custom_data||{},!old);
   await checkUnique(c,org,fs,data,id);
   const personId=id||uuid();
   const q=old?await c.query('UPDATE ya_people SET name=$1,code=$2,active=$3,custom_data=$4::jsonb,data_revision=data_revision+1,updated_at=now() WHERE id=$5 AND org_id=$6 RETURNING '+personColumns,[name,code,active,JSON.stringify(data),personId,org]):await c.query('INSERT INTO ya_people(id,org_id,name,code,active,custom_data) VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING '+personColumns,[personId,org,name,code,active,JSON.stringify(data)]);
   await audit(c,s,old?'person.edit':'person.create',personId);
   return legacy?baseRecord(q.rows[0]):publicRecord(q.rows[0],fs);
  });
  return json(res,id?200:201,r);
 }
 const bulk=require('./people-bulk').bulkApi({pool,tx,body,json,uuid,personCode,requireLength,normalizedData,fields,lock,personColumns,audit});
 return async function peopleApi(req,res,s,route,method,u){
  const org=s.org_id;
  const fm=route.match(/^\/api\/person-fields\/([0-9a-f-]+)$/i);
  const pm=route.match(/^\/api\/person-records\/([0-9a-f-]+)$/i);
  const lm=route.match(/^\/api\/people\/([0-9a-f-]+)$/i);
  if(method==='POST'&&route==='/api/people')return savePerson(req,res,s,null,true);
  if(method==='PATCH'&&lm)return savePerson(req,res,s,uuidValue(lm[1]),true);
  owner(s);
  if(['/api/person-records/template','/api/person-records/export','/api/person-records/preview','/api/person-records/import'].includes(route))return bulk(req,res,s,route,method);
  if(method==='GET'&&route==='/api/person-fields')return json(res,200,{items:await fields(pool,org),types:TYPES,maxFields:MAX_FIELDS});
  if((method==='POST'&&route==='/api/person-fields')||(method==='PATCH'&&fm)){
   const b=await body(req,24000),id=fm?uuidValue(fm[1]):null;
   const result=await tx(async c=>{
    await lock(c,org);const fs=await fields(c,org),old=id?fs.find(f=>f.id===id):null;
    if(id&&!old)invalid('Campo no encontrado',404);
    if(old)rev(b,old,'revision');else if(fs.length>=MAX_FIELDS)invalid('Límite de '+MAX_FIELDS+' campos por organización',409);
    const f=fieldFor(b,old),fid=id||uuid();
    if(f.active){
     // Do not silently drop data or change type. Check stored values before modifying rules.
     const people=await c.query('SELECT custom_data->$2::text AS value FROM ya_people WHERE org_id=$1',[org,fid]);
     const seen=new Set();
     for(const row of people.rows){
      const v=valueFor(f,row.value);
      if(v===null){if(f.required)invalid('Hay personas sin valor. Crea el campo opcional, completa los registros y después hazlo obligatorio.',409);continue;}
      if(f.unique_value){const k=JSON.stringify(v);if(seen.has(k))invalid('Existen valores repetidos. Corrígelos antes de activar unicidad.',409);seen.add(k);}
     }
    }
    const args=[f.label,f.kind,f.required,f.unique_value,f.visible,f.active,f.position,JSON.stringify(f.options),f.default_value===null?null:JSON.stringify(f.default_value),fid,org];
    const q=old?await c.query('UPDATE ya_person_fields SET label=$1,kind=$2,required=$3,unique_value=$4,visible=$5,active=$6,position=$7,options=$8::jsonb,default_value=$9::jsonb,revision=revision+1,updated_at=now() WHERE id=$10 AND org_id=$11 RETURNING '+columns,args):await c.query('INSERT INTO ya_person_fields(label,kind,required,unique_value,visible,active,position,options,default_value,id,org_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11) RETURNING '+columns,args);
    await audit(c,s,old?'field.edit':'field.create',fid);return q.rows[0];
   });
   return json(res,id?200:201,result);
  }
  if(method==='GET'&&route==='/api/person-records'){
   const search=(u.searchParams.get('q')||'').trim().slice(0,120);
   const page=Math.max(1,Math.min(100000,Number.parseInt(u.searchParams.get('page')||'1',10)||1));
   const limit=Math.max(1,Math.min(100,Number.parseInt(u.searchParams.get('limit')||'50',10)||50));
   const active=u.searchParams.get('active')||'all';
   if(!['all','true','false'].includes(active))invalid('Estado inválido');
   const sort=u.searchParams.get('sort')||'name';
   const order={name:'lower(p.name),p.id',code:'p.code,p.id',recent:'p.created_at DESC,p.id'}[sort];
   if(!['name','code','recent'].includes(sort))invalid('Orden inválido');
   const where="p.org_id=$1 AND ($3='all' OR p.active::text=$3) AND ($2='' OR strpos(lower(p.name),lower($2))>0 OR strpos(lower(p.code),lower($2))>0 OR EXISTS(SELECT 1 FROM jsonb_each(p.custom_data) v JOIN ya_person_fields f ON f.org_id=p.org_id AND f.id::text=v.key AND f.active WHERE strpos(lower(v.value::text),lower($2))>0))";
   const [fs,total,list]=await Promise.all([fields(pool,org),pool.query('SELECT count(*)::int AS n FROM ya_people p WHERE '+where,[org,search,active]),pool.query('SELECT '+personColumns+' FROM ya_people p WHERE '+where+' ORDER BY '+order+' LIMIT $4 OFFSET $5',[org,search,active,limit,(page-1)*limit])]);
   return json(res,200,{items:list.rows.map(r=>publicRecord(r,fs)),fields:fs,page,limit,total:total.rows[0].n});
  }
  if(method==='POST'&&route==='/api/person-records')return savePerson(req,res,s,null,false);
  if(method==='PATCH'&&pm)return savePerson(req,res,s,uuidValue(pm[1]),false);
  invalid('Ruta de personas no encontrada',404);
 };
}
module.exports={makePeopleApi,valueFor,fieldFor,normalizedData,publicRecord};

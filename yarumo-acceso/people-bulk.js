'use strict';
const crypto=require('node:crypto');
const LIMIT=1000, MAX_BYTES=2*1024*1024, MAX_EXISTING=10000;
function bad(message,status=400){throw Object.assign(Error(message),{status});}
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const safeText=s=>/^[=+\-@\t\r']/.test(s)?"'"+s:s;
const unprotect=s=>/^'[=+\-@\t\r']/.test(s)?s.slice(1):s;
const headerFor=f=>'Campo: '+f.label+' ['+f.id+']';
function csvText(rows,separator=';'){
 return '\ufeff'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(separator)).join('\r\n')+'\r\n';
}
function parseCSV(input){
 if(typeof input!=='string'||Buffer.byteLength(input,'utf8')>MAX_BYTES||input.includes('\u0000'))bad('CSV inválido o mayor de 2 MiB');
 const s=input.replace(/^\uFEFF/,'');
 // Count delimiters only outside quoted header; support Excel semicolon and standard comma.
 let quotes=false,comma=0,semi=0;
 for(let i=0;i<s.length;i++){const ch=s[i];if(ch==='"'){if(quotes&&s[i+1]==='"'){i++;continue;}quotes=!quotes;}else if(!quotes){if(ch==='\n'||ch==='\r')break;if(ch===',')comma++;if(ch===';')semi++;}}
 const delimiter=semi>comma?';':',';
 let row=[],cell='',inQuotes=false,closed=false,rows=[],line=1,start=1;
 const pushCell=()=>{if(row.length>=63)bad('Demasiadas columnas en fila '+start);if(cell.length>65536)bad('Celda demasiado extensa en fila '+start);row.push(cell);cell='';closed=false;};
 const pushRow=()=>{pushCell();if(row.some(x=>x.trim()!=='')){rows.push({line:start,cells:row});if(rows.length>LIMIT+1)bad('Máximo '+LIMIT+' personas por archivo');}row=[];};
 for(let i=0;i<s.length;i++){
  const ch=s[i];
  if(inQuotes){if(ch==='"'){if(s[i+1]==='"'){cell+='"';i++;}else{inQuotes=false;closed=true;}}else{cell+=ch;if(ch==='\n')line++;else if(ch==='\r'&&s[i+1]!=='\n')line++;}continue;}
  if(ch===delimiter){pushCell();continue;}
  if(ch==='\r'||ch==='\n'){pushRow();if(ch==='\r'&&s[i+1]==='\n')i++;line++;start=line;continue;}
  if(closed)bad('Contenido después de comillas en fila '+start);
  if(ch==='"'){if(cell!=='')bad('Comillas inválidas en fila '+start);inQuotes=true;continue;}
  cell+=ch;
 }
 if(inQuotes)bad('Comillas sin cerrar en fila '+start);
 if(row.length||cell.length||closed)pushRow();
 if(!rows.length)bad('Archivo vacío');
 return rows;
}
function mapHeaders(header,fields){
 const allowed=fields.filter(f=>f.active),seen=new Set();
 const mapping=header.map(raw=>{
  const h=raw.trim();const base={Nombre:'name','Código':'code',Estado:'active'}[h];
  if(['name','code','active'].includes(base)){if(seen.has(base))bad('Columna repetida: '+h);seen.add(base);return {key:base};}
  const m=h.match(/^Campo: .* \[([0-9a-f-]{36})\]$/i);
  const f=m?allowed.find(f=>f.id===m[1]):allowed.find(f=>f.label===h||'Campo: '+f.label===h);
  if(!f)bad('Columna no reconocida o archivada: '+h.slice(0,120));
  if(seen.has(f.id))bad('Columna repetida: '+f.label);seen.add(f.id);return {key:f.id,field:f};
 });
 if(!seen.has('code')||!seen.has('name'))bad('Se requieren las columnas Nombre y Código de la plantilla');
 return mapping;
}
function parseBool(s){const x=s.trim().toLowerCase();if(['true','sí','si','1','activo'].includes(x))return true;if(['false','no','0','inactivo'].includes(x))return false;bad('Se esperaba Sí/No o Activo/Inactivo');}
function parseCustom(f,raw){
 const s=raw.trim();
 if(f.kind==='boolean')return parseBool(s);
 if(['integer','decimal'].includes(f.kind)){if(!/^-?\d+(?:[.,]\d+)?$/.test(s))bad('Número inválido en '+f.label);return Number(s.replace(',','.'));}
 if(f.kind==='multi'){let a;try{a=JSON.parse(s);}catch{bad('Selección múltiple: escribe un arreglo JSON, ej. ["A","B"]');}return a;}
 return unprotect(raw);
}
function csvExport(fields,rows=[]){
 const fs=fields.filter(f=>f.active);
 return csvText([['Nombre','Código','Estado',...fs.map(headerFor)],...rows.map(r=>[safeText(r.name),safeText(r.code),r.active?'Activo':'Inactivo',...fs.map(f=>{const v=r.custom_data?.[f.id];return v==null?'':Array.isArray(v)?JSON.stringify(v):typeof v==='boolean'?(v?'Sí':'No'):typeof v==='number'?String(v):safeText(String(v));})])]);
}
function buildPlan({fields,existing,csv,mode,normalizedData,personCode,requireLength}){
 if(!['create','upsert'].includes(mode))bad('Modo inválido');
 const parsed=parseCSV(csv);if(parsed.length<2)bad('La plantilla no contiene personas');
 const mapping=mapHeaders(parsed[0].cells,fields),byCode=new Map(existing.map(x=>[x.code,x])),seen=new Set(),errors=[],rows=[];
 for(const {line,cells} of parsed.slice(1)){
  try{
   if(cells.length!==mapping.length)bad('Número de columnas incorrecto');
   const obj={},custom={};
   mapping.forEach(({key,field},i)=>{
    const val=cells[i];if(val.trim()==='')return;
    if(field)custom[key]=parseCustom(field,val);
    else obj[key]=key==='active'?parseBool(val):unprotect(val);
   });
   const code=personCode(obj.code);if(seen.has(code))bad('Código repetido en el archivo');seen.add(code);
   const old=byCode.get(code);if(old&&mode==='create')bad('El código ya existe');
   const name=requireLength(obj.name??old?.name,2,120,'Nombre');
   const data=normalizedData(fields,custom,old?.custom_data||{},!old);
   if(Buffer.byteLength(JSON.stringify(data),'utf8')>60000)bad('Datos personalizados demasiado extensos');
   rows.push({line,id:old?.id??null,code,name,active:obj.active??old?.active??true,custom_data:data,revision:old?.data_revision??null});
  }catch(e){if(!e.status)throw e;errors.push({line,message:e.message});}
 }
 // Check resulting unique values across the organization. Do not reject valid swaps within one batch.
 const replacing=new Set(rows.filter(r=>r.id).map(r=>r.id));
 for(const f of fields.filter(f=>f.active&&f.unique_value)){
  const values=new Map();
  for(const r of existing.filter(r=>!replacing.has(r.id)))if(own(r.custom_data||{},f.id))values.set(JSON.stringify(r.custom_data[f.id]),0);
  for(const r of rows)if(own(r.custom_data,f.id)){const k=JSON.stringify(r.custom_data[f.id]);if(values.has(k))errors.push({line:r.line,message:'Valor duplicado en '+f.label+(values.get(k)?' (fila '+values.get(k)+')':' (base existente)')});else values.set(k,r.line);}
 }
 const hash=crypto.createHash('sha256').update(JSON.stringify({mode,csv,fields:fields.map(f=>[f.id,f.revision]),existing:existing.map(r=>[r.id,r.data_revision])})).digest('hex');
 return {rows,errors,hash,previewFields:mapping.filter(x=>x.field).map(x=>({id:x.field.id,label:x.field.label})),total:parsed.length-1,created:rows.filter(r=>!r.id).length,updated:rows.filter(r=>r.id).length};
}
function bulkApi({pool,tx,body,json,uuid,personCode,requireLength,normalizedData,fields,lock,personColumns,audit}){
 async function boundedRecords(c,org,order){
   const q=await c.query("SELECT count(*)::int AS n,coalesce(sum(octet_length(custom_data::text)),0)::bigint AS bytes FROM ya_people WHERE org_id=$1",[org]);
   if(q.rows[0].n>MAX_EXISTING||Number(q.rows[0].bytes)>16*1024*1024)bad('Base superior al límite de procesamiento por lote (10000 personas / 16 MiB de datos personalizados)',409);
   return (await c.query('SELECT '+personColumns+' FROM ya_people WHERE org_id=$1 ORDER BY '+order+' LIMIT $2',[org,MAX_EXISTING+1])).rows;
 }
 return async function(req,res,s,route,method){
  const org=s.org_id;if(s.role!=='owner')bad('Solo el titular puede gestionar importaciones',403);
  if(method==='GET'&&['/api/person-records/template','/api/person-records/export'].includes(route)){
   const out=await tx(async c=>{
    await lock(c,org);const fs=await fields(c,org);
    const r=route.endsWith('/template')?[]:await boundedRecords(c,org,'lower(name),id');
    if(r.length>MAX_EXISTING)bad('Exportación limitada a '+MAX_EXISTING+' personas',409);
    return csvExport(fs,r);
   });
   const name=route.endsWith('/template')?'yarumo-plantilla.csv':'yarumo-personas.csv';
   res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'no-store'});return res.end(out);
  }
  if(method==='POST'&&['/api/person-records/preview','/api/person-records/import'].includes(route)){
   const b=await body(req,MAX_BYTES*2+4096);if(!b||typeof b.csv!=='string')bad('Archivo inválido');
   const commit=route.endsWith('/import');
   const result=await tx(async c=>{
    await lock(c,org);const fs=await fields(c,org);
    const existing=await boundedRecords(c,org,'id');
    if(existing.length>MAX_EXISTING)bad('Importación limitada a organizaciones de hasta '+MAX_EXISTING+' personas',409);
    const plan=buildPlan({fields:fs,existing,csv:b.csv,mode:b.mode,normalizedData,personCode,requireLength});
    if(commit){
     if(plan.errors.length||b.hash!==plan.hash)bad('La validación cambió o contiene errores. Vuelve a generar la vista previa.',409);
     const records=plan.rows.map(r=>({...r,id:r.id||uuid(),is_new:!r.id}));
     const payload=JSON.stringify(records);
     await c.query("INSERT INTO ya_people(id,org_id,name,code,active,custom_data) SELECT x.id,$1,x.name,x.code,x.active,x.custom_data FROM jsonb_to_recordset($2::jsonb) AS x(id uuid,name text,code text,active boolean,custom_data jsonb,is_new boolean) WHERE x.is_new",[org,payload]);
     await c.query("UPDATE ya_people p SET name=x.name,active=x.active,custom_data=x.custom_data,data_revision=p.data_revision+1,updated_at=now() FROM jsonb_to_recordset($2::jsonb) AS x(id uuid,name text,active boolean,custom_data jsonb,is_new boolean) WHERE NOT x.is_new AND p.id=x.id AND p.org_id=$1",[org,payload]);
     await c.query("INSERT INTO ya_audit_logs(org_id,admin_id,action,target_id) SELECT $1,$2,CASE WHEN x.is_new THEN 'person.import.create' ELSE 'person.import.edit' END,x.id FROM jsonb_to_recordset($3::jsonb) AS x(id uuid,is_new boolean)",[org,s.admin_id,payload]);
     return {created:plan.created,updated:plan.updated,total:plan.total};
    }
    return {total:plan.total,created:plan.created,updated:plan.updated,hash:plan.errors.length?null:plan.hash,errors:plan.errors.slice(0,1000),errorCount:plan.errors.length,previewFields:plan.previewFields,preview:plan.rows.slice(0,100).map(r=>({line:r.line,name:r.name,code:r.code,active:r.active,action:r.id?'Actualizar':'Crear',values:plan.previewFields.map(f=>{const v=r.custom_data[f.id];const t=v==null?'—':typeof v==='boolean'?(v?'Sí':'No'):Array.isArray(v)?v.join(', '):String(v);return t.length>200?t.slice(0,200)+'…':t;})}))};
   });
   return json(res,commit?201:200,result);
  }
  bad('Ruta de importación no encontrada',404);
 };
}
module.exports={bulkApi,parseCSV,mapHeaders,parseCustom,csvExport,buildPlan};

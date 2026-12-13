'use strict';
// Browser workspace. Data is rendered as text; no HTML interpolation.
const personFieldTypes={text:'Texto corto',long:'Texto largo',integer:'Número entero',decimal:'Número decimal',date:'Fecha',boolean:'Sí / No',select:'Selección única',multi:'Selección múltiple',email:'Correo electrónico',phone:'Teléfono'};
const universal={fields:[],page:1,limit:50,total:0,person:null,field:null,controls:[],defaultControl:null,epoch:0,load:0};
const universalAllowed=()=>state.me?.modular&&state.me.role==='owner';
function resetUniversal(){
 resetBulkImport();
 universal.epoch++;universal.load++;universal.fields=[];universal.page=1;universal.total=0;universal.person=null;universal.field=null;universal.controls=[];universal.defaultControl=null;
 for(const id of ['person-custom-list','field-list','person-custom-inputs','field-default-wrap'])$(id).replaceChildren();
 $('person-editor-form').reset();$('field-editor-form').reset();$('person-search-form').reset();$('person-editor').hidden=true;$('field-editor').hidden=true;
}
function valueLabel(v){return v===undefined||v===null?'—':typeof v==='boolean'?(v?'Sí':'No'):Array.isArray(v)?v.join(', '):String(v);}
function optionNode(value,text){const o=document.createElement('option');o.value=value;o.textContent=text;return o;}
function valueControl(f,value,labelText=f.label,mandatory=f.required){
 const label=document.createElement('label');label.textContent=labelText+(mandatory?' *':'');
 let el;
 if(f.kind==='boolean'||f.kind==='select'||f.kind==='multi'){
  el=document.createElement('select');
  if(f.kind==='multi'){el.multiple=true;el.size=Math.min(5,Math.max(2,f.options.length));}
  else el.append(optionNode('','Sin valor'));
  const opts=f.kind==='boolean'?[['true','Sí'],['false','No']]:f.options.map(o=>[o,o]);
  for(const [v,t] of opts)el.append(optionNode(v,t));
  if(f.kind==='multi')for(const o of el.options)o.selected=Array.isArray(value)&&value.includes(o.value);
  else el.value=value===undefined||value===null?'':String(value);
 }else if(f.kind==='long'){
  el=document.createElement('textarea');el.rows=3;el.maxLength=2000;el.value=value??'';
 }else{
  el=document.createElement('input');el.type=({integer:'number',decimal:'number',date:'date',email:'email',phone:'tel'})[f.kind]||'text';
  if(f.kind==='integer')el.step='1';if(f.kind==='decimal')el.step='any';
  if(f.kind==='text')el.maxLength=250;if(f.kind==='phone')el.maxLength=50;if(f.kind==='email')el.maxLength=200;
  el.value=value??'';
 }
 el.required=Boolean(mandatory);label.append(el);
 return {label,el,read:()=>{
  if(f.kind==='multi')return Array.from(el.selectedOptions,o=>o.value);
  if(el.value==='')return null;
  if(f.kind==='boolean')return el.value==='true';
  if(f.kind==='integer'||f.kind==='decimal')return Number(el.value);
  return el.value;
 }};
}
function personActions(row){
 const cell=document.createElement('div');cell.className='people-actions';
 cell.append(action('Editar',()=>openPersonEditor(row)));
 if(row.active)cell.append(action('Registrar huella',()=>openRemoteEnrollment(row)));
 return cell;
}
async function loadUniversalPeople(){
 if(!universalAllowed())return;
 const seq=++universal.load,epoch=universal.epoch;
 const q=new URLSearchParams({page:String(universal.page),limit:String(universal.limit),q:$('person-search').value,active:$('person-status').value,sort:$('person-sort').value});
 const d=await api('/api/person-records?'+q);
 if(epoch!==universal.epoch||seq!==universal.load||!universalAllowed())return;
 universal.fields=d.fields;universal.total=d.total;
 const max=Math.max(1,Math.ceil(d.total/d.limit));
 if(universal.page>max){universal.page=max;return loadUniversalPeople();}
 const columns=universal.fields.filter(f=>f.active&&f.visible);
 table('person-custom-list',['Nombre','Código','Estado',...columns.map(f=>f.label),'Acción'],d.items.map(row=>[row.name,row.code,status(row.active?'Activo':'Inactivo',row.active?'':'off'),...columns.map(f=>valueLabel(row.custom_data?.[f.id])),personActions(row)]));
 $('person-count').textContent=d.total+' personas · Página '+universal.page+' de '+max;
 $('person-prev').disabled=universal.page<=1;$('person-next').disabled=universal.page>=max;
}
function openPersonEditor(row=null){
 if(!universalAllowed())return;
 universal.person=row;
 $('person-editor-title').textContent=row?'Editar persona':'Nueva persona';
 $('person-name').value=row?.name||'';$('person-code').value=row?.code||'';$('person-active').value=row?.active===false?'false':'true';
 $('person-custom-inputs').replaceChildren();universal.controls=[];
 for(const f of universal.fields.filter(x=>x.active)){
  const v=row?row.custom_data?.[f.id]:f.default_value;
  const ctl=valueControl(f,v);universal.controls.push({id:f.id,ctl});$('person-custom-inputs').append(ctl.label);
 }
 $('person-editor').hidden=false;$('person-editor').scrollIntoView({block:'start',behavior:'smooth'});$('person-name').focus();
}
async function loadUniversalFields(){
 if(!universalAllowed())return;const epoch=universal.epoch;
 const d=await api('/api/person-fields');if(epoch!==universal.epoch||!universalAllowed())return;
 universal.fields=d.items;
 table('field-list',['Campo','Tipo','Obligatorio','Único','Columna','Orden','Estado','Acción'],d.items.map(f=>{
  const buttons=document.createElement('div');buttons.className='people-actions';buttons.append(action('Editar',()=>openFieldEditor(f)));
  return [f.label,personFieldTypes[f.kind]||f.kind,f.required?'Sí':'No',f.unique_value?'Sí':'No',f.visible?'Visible':'Oculta',f.position,status(f.active?'Activo':'Archivado',f.active?'':'off'),buttons];
 }));
 $('field-count').textContent=d.items.length+' de '+d.maxFields+' campos (incluidos archivados). Los campos Nombre, Código y Estado forman la identidad básica.';
}
function getFieldOptions(){
 return $('field-options').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
}
function refreshFieldDefault(preserve=true,value=null){
 const kind=$('field-kind').value,options=['select','multi'].includes(kind)?getFieldOptions():[];
 if(preserve&&universal.defaultControl)value=universal.defaultControl.read();
 $('field-options-wrap').hidden=!['select','multi'].includes(kind);
 $('field-unique').disabled=['boolean','long','multi'].includes(kind);if($('field-unique').disabled)$('field-unique').checked=false;
 const f={label:'Valor predeterminado (opcional)',kind,options,required:false};
 universal.defaultControl=valueControl(f,value,f.label,false);
 $('field-default-wrap').replaceChildren(universal.defaultControl.label);
}
function openFieldEditor(f=null){
 if(!universalAllowed())return;
 universal.field=f;$('field-editor-title').textContent=f?'Editar campo':'Nuevo campo';
 $('field-label').value=f?.label||'';$('field-kind').value=f?.kind||'text';$('field-kind').disabled=Boolean(f);
 $('field-position').value=f?.position??Math.min(9999,Math.max(-1,...universal.fields.map(x=>x.position))+1);
 $('field-options').value=(f?.options||[]).join('\n');$('field-required').checked=!!f?.required;
 $('field-unique').checked=!!f?.unique_value;$('field-visible').checked=f?.visible!==false;$('field-active').checked=f?.active!==false;
 refreshFieldDefault(false,f?.default_value??null);
 $('field-editor').hidden=false;$('field-editor').scrollIntoView({block:'start',behavior:'smooth'});$('field-label').focus();
}
function setupUniversalPeople(){
 setupBulkImport();
 $('field-kind').replaceChildren(...Object.entries(personFieldTypes).map(([k,v])=>optionNode(k,v)));
 const run=fn=>Promise.resolve().then(fn).catch(e=>notify(e.message,true));
 $('person-new').addEventListener('click',()=>run(()=>openPersonEditor()));
 $('person-cancel').addEventListener('click',()=>{$('person-editor').hidden=true;universal.person=null;});
 $('field-new').addEventListener('click',()=>run(()=>openFieldEditor()));
 $('field-cancel').addEventListener('click',()=>{$('field-editor').hidden=true;universal.field=null;});
 $('field-kind').addEventListener('change',()=>refreshFieldDefault(false));
 $('field-options').addEventListener('change',()=>refreshFieldDefault(true));
 $('person-prev').addEventListener('click',()=>run(async()=>{universal.page=Math.max(1,universal.page-1);await loadUniversalPeople();}));
 $('person-next').addEventListener('click',()=>run(async()=>{universal.page++;await loadUniversalPeople();}));
 wireForm('person-search-form',async()=>{universal.page=1;await loadUniversalPeople();});
 wireForm('person-editor-form',async()=>{
  if(!universalAllowed())return;const old=universal.person,epoch=universal.epoch;
  const custom_data=Object.fromEntries(universal.controls.map(x=>[x.id,x.ctl.read()]));
  const data={name:$('person-name').value,code:$('person-code').value,active:$('person-active').value==='true',custom_data};
  if(old)data.data_revision=old.data_revision;
  await api('/api/person-records'+(old?'/'+old.id:''),{method:old?'PATCH':'POST',body:JSON.stringify(data)});
  if(epoch!==universal.epoch)return;
  $('person-editor').hidden=true;universal.person=null;await loadUniversalPeople();notify(old?'Persona actualizada.':'Persona registrada.');
 });
 wireForm('field-editor-form',async()=>{
  if(!universalAllowed())return;const old=universal.field,epoch=universal.epoch;
  const data={label:$('field-label').value,kind:$('field-kind').value,position:Number($('field-position').value),options:getFieldOptions(),required:$('field-required').checked,unique_value:$('field-unique').checked,visible:$('field-visible').checked,active:$('field-active').checked,default_value:universal.defaultControl?.read()??null};
  if(old){data.revision=old.revision;if(old.active&&!data.active&&!confirm('¿Archivar este campo? Sus valores se conservarán.'))return;}
  await api('/api/person-fields'+(old?'/'+old.id:''),{method:old?'PATCH':'POST',body:JSON.stringify(data)});
  if(epoch!==universal.epoch)return;
  $('field-editor').hidden=true;universal.field=null;await loadUniversalFields();notify(old?'Campo actualizado.':'Campo creado.');
 });
}

const bulkState={csv:null,mode:null,hash:null,epoch:0,busy:false};
function resetBulkImport(){
 bulkState.epoch++;bulkState.csv=null;bulkState.mode=null;bulkState.hash=null;bulkState.busy=false;
 $('bulk-form').reset();$('bulk-file').disabled=false;$('bulk-mode').disabled=false;$('bulk-panel').hidden=true;clearBulkPreview();
}
function clearBulkPreview(){
 bulkState.epoch++;bulkState.csv=null;bulkState.mode=null;bulkState.hash=null;
 $('bulk-result').hidden=true;$('bulk-errors').replaceChildren();$('bulk-preview').replaceChildren();$('bulk-summary').textContent='';
 $('bulk-apply').disabled=true;
}
async function downloadPeopleCsv(kind){
 if(!universalAllowed())return;
 const response=await api('/api/person-records/'+kind,{binary:true});
 const url=URL.createObjectURL(response),link=document.createElement('a');link.href=url;link.download=kind==='template'?'yarumo-plantilla.csv':'yarumo-personas.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function setupBulkImport(){
 const run=fn=>Promise.resolve().then(fn).catch(e=>notify(e.message,true));
 $('bulk-template').addEventListener('click',()=>run(()=>downloadPeopleCsv('template')));
 $('bulk-export').addEventListener('click',()=>run(()=>downloadPeopleCsv('export')));
 $('bulk-open').addEventListener('click',()=>{if(!universalAllowed()||bulkState.busy)return;resetBulkImport();$('bulk-panel').hidden=false;$('bulk-panel').scrollIntoView({block:'start',behavior:'smooth'});});
 $('bulk-close').addEventListener('click',()=>{if(!bulkState.busy)resetBulkImport();});
 for(const id of ['bulk-file','bulk-mode'])$(id).addEventListener('change',clearBulkPreview);
 wireForm('bulk-form',async()=>{
  if(!universalAllowed()||bulkState.busy)return;
  clearBulkPreview();const epoch=bulkState.epoch,sessionEpoch=universal.epoch;
  const file=$('bulk-file').files[0],mode=$('bulk-mode').value;
  if(!file||!file.name.toLowerCase().endsWith('.csv')||file.size>2*1024*1024)throw Error('Selecciona un CSV UTF-8 de máximo 2 MiB');
  const csv=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
  const d=await api('/api/person-records/preview',{method:'POST',body:JSON.stringify({csv,mode})});
  if(epoch!==bulkState.epoch||sessionEpoch!==universal.epoch||!universalAllowed())return;
  bulkState.csv=csv;bulkState.mode=mode;bulkState.hash=d.hash;
  $('bulk-summary').textContent=d.total+' filas · '+d.created+' nuevas propuestas · '+d.updated+' actualizaciones propuestas · '+d.errorCount+' errores detectados';
  if(d.errors.length)table('bulk-errors',['Fila del archivo','Error'],d.errors.map(e=>[e.line,e.message]));
  table('bulk-preview',['Fila','Código','Nombre','Estado',...d.previewFields.map(f=>f.label),'Operación'],d.preview.map(r=>[r.line,r.code,r.name,r.active?'Activo':'Inactivo',...r.values,r.action]));
  $('bulk-result').hidden=false;$('bulk-apply').disabled=!d.hash;
 });
 $('bulk-apply').addEventListener('click',()=>run(async()=>{
  if(!universalAllowed()||bulkState.busy||!bulkState.hash)return;
  if(!confirm('¿Aplicar todas las filas validadas? Se actualizarán los registros por código según el modo seleccionado.'))return;
  const epoch=bulkState.epoch,sessionEpoch=universal.epoch;
  const body=JSON.stringify({csv:bulkState.csv,mode:bulkState.mode,hash:bulkState.hash});
  bulkState.busy=true;$('bulk-apply').disabled=true;
  $('bulk-file').disabled=true;$('bulk-mode').disabled=true;
  try{
   const d=await api('/api/person-records/import',{method:'POST',body});
   if(epoch!==bulkState.epoch||sessionEpoch!==universal.epoch)return;
   resetBulkImport();universal.page=1;await loadUniversalPeople();
   notify(d.created+' personas creadas y '+d.updated+' actualizadas correctamente.');
  }finally{
   if(sessionEpoch===universal.epoch){bulkState.busy=false;$('bulk-file').disabled=false;$('bulk-mode').disabled=false;clearBulkPreview();}
  }
 }));
}

let remoteDialog=null;
async function openRemoteEnrollment(person){
 if(!universalAllowed()||remoteDialog)return;
 const epoch=universal.epoch;
 const d=await api('/api/devices');
 if(epoch!==universal.epoch||!universalAllowed()||remoteDialog)return;
 const readers=d.items.filter(v=>v.active&&v.hardware_code);
 if(!readers.length){notify('No hay lectores vinculados activos',true);return;}
 const dialog=document.createElement('dialog');remoteDialog=dialog;dialog.className='panel';
 dialog.style.width='min(520px, 94vw)';dialog.style.maxHeight='90vh';dialog.style.overflow='auto';
 const heading=document.createElement('h3');heading.textContent='Registrar huella: '+person.name+' — '+person.code;
 const instructions=document.createElement('p');instructions.textContent='Selecciona el lector. La persona debe estar presente y retirar el dedo hasta que ONE solicite la captura.';
 const select=document.createElement('select');select.append(...readers.map(v=>optionNode(v.id,v.name+' — '+v.hardware_code)));
 const mode=document.createElement('select');mode.append(optionNode('new','Nueva huella (dos capturas)'),optionNode('existing','Huella existente (una lectura)'));
 const label=document.createElement('label');label.textContent='Lector';label.append(select);
 const ml=document.createElement('label');ml.textContent='Tipo de registro';ml.append(mode);
 const statusText=document.createElement('p');statusText.setAttribute('aria-live','polite');
 const start=document.createElement('button');start.type='button';start.className='primary';start.textContent='Iniciar registro';
 const verify=document.createElement('input');verify.type='checkbox';verify.disabled=true;
 const vl=document.createElement('label');vl.append(verify,document.createTextNode(' Verifiqué presencialmente que el dedo pertenece a esta persona.'));
 const confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.className='primary';confirmBtn.textContent='Confirmar asociación';confirmBtn.disabled=true;
 const cancel=document.createElement('button');cancel.type='button';cancel.className='outline';cancel.textContent='Cerrar';
 const actions=document.createElement('div');actions.className='people-actions';actions.append(start,confirmBtn,cancel);
 dialog.append(heading,instructions,label,ml,statusText,vl,actions);document.body.append(dialog);
 let job=null,timer=null,busy=false,closed=false,revision=0;
 const terminal=()=>job&&['confirmed','cancelled','failed','expired'].includes(job.state);
 const labels={queued:'Esperando que ONE reciba la orden…',capturing:'Captura en ONE: sigue las instrucciones de la pantalla.',captured:'Huella almacenada. Verifica la identidad y confirma.',confirmed:'Huella asociada correctamente.',cancelled:'Registro cancelado. Si ya se guardó una plantilla, permanece en el lector sin nueva asociación.',failed:'No se completó el registro.',expired:'La solicitud expiró.'};
 function draw(){
  if(closed)return;
  if(job)statusText.textContent=(labels[job.state]||job.state)+(job.slot?' Casilla '+job.slot+'.':'')+(job.detail?' '+job.detail:'');
  select.disabled=mode.disabled=!!job||busy;start.disabled=!!job||busy;
  verify.disabled=busy||job?.state!=='captured';confirmBtn.disabled=busy||job?.state!=='captured'||!verify.checked;
  cancel.textContent=job&&!terminal()?'Cancelar registro':'Cerrar';cancel.disabled=busy;
 }
 function stop(){closed=true;clearTimeout(timer);dialog.close();dialog.remove();if(remoteDialog===dialog)remoteDialog=null;}
 function schedule(){clearTimeout(timer);if(!closed&&job&&!terminal())timer=setTimeout(poll,1800);}
 async function poll(){
  if(closed)return;
  if(epoch!==universal.epoch||!universalAllowed()){stop();return;}
  if(busy){schedule();return;}
  const seq=revision;
  try{const r=await api('/api/fingerprints/remote/'+job.id);if(!closed&&!busy&&seq===revision){job=r;draw();}}
  catch(e){if(!closed)statusText.textContent='Sin respuesta de plataforma. Reintentando…';}
  schedule();
 }
 start.onclick=async()=>{
  if(busy||job)return;busy=true;revision++;draw();
  try{job=await api('/api/fingerprints/remote/start',{method:'POST',body:JSON.stringify({personId:person.id,deviceId:select.value,mode:mode.value})});}
  catch(e){statusText.textContent=e.message;}
  finally{busy=false;draw();schedule();}
 };
 verify.onchange=draw;
 confirmBtn.onclick=async()=>{
  if(busy||job?.state!=='captured'||!verify.checked)return;busy=true;revision++;draw();
  try{job=await api('/api/fingerprints/remote/'+job.id+'/confirm',{method:'POST',body:JSON.stringify({verified:true})});notify('Huella asociada a '+person.name);}
  catch(e){notify(e.message,true);}
  finally{busy=false;draw();schedule();}
 };
 cancel.onclick=async()=>{
  if(busy)return;
  if(!job||terminal()){stop();return;}
  busy=true;revision++;draw();
  try{job=await api('/api/fingerprints/remote/'+job.id+'/cancel',{method:'POST',body:'{}'});draw();if(terminal())stop();}
  catch(e){notify(e.message,true);}
  finally{busy=false;draw();schedule();}
 };
 dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)cancel.click();});
 dialog.showModal();draw();
}

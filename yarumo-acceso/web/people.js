'use strict';
// Browser workspace. Data is rendered as text; no HTML interpolation.
const personFieldTypes={text:'Texto corto',long:'Texto largo',integer:'Número entero',decimal:'Número decimal',date:'Fecha',boolean:'Sí / No',select:'Selección única',multi:'Selección múltiple',email:'Correo electrónico',phone:'Teléfono'};
const universal={fields:[],page:1,limit:50,total:0,person:null,field:null,controls:[],defaultControl:null,epoch:0,load:0};
const universalAllowed=()=>state.me?.modular&&state.me.role==='owner';
function resetUniversal(){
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

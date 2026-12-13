'use strict';
const wf={epoch:0,queries:[],fields:[],activities:[],devices:[],query:null,activity:null,tree:null,detail:null,detailSeq:0};
const opLabels={eq:'Es igual a',ne:'Es diferente de',empty:'Está vacío',not_empty:'No está vacío',contains:'Contiene',not_contains:'No contiene',starts:'Empieza por',ends:'Termina en',gt:'Mayor que',gte:'Mayor o igual',lt:'Menor que',lte:'Menor o igual',between:'Entre',in:'Pertenece a',has:'Incluye',has_any:'Incluye alguna',has_all:'Incluye todas'};
const attendanceLabels={present:'Puntual',late:'Retraso',pending:'Pendiente',pending_absence:'Posible inasistencia',absent:'Inasistencia',excused:'Justificado'};
function wfDate(v){return v?new Date(v).toLocaleString('es-CO',{dateStyle:'medium',timeStyle:'short'}):'—';}
function wfNode(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function wfSelect(values,value){const el=document.createElement('select');for(const [v,t] of values)el.append(optionNode(v,t));el.value=value??values[0]?.[0]??'';return el;}
function wfLabel(text,el){const l=wfNode('label','',text);l.append(el);return l;}
function wfButton(text,fn){const b=wfNode('button','outline',text);b.type='button';b.addEventListener('click',()=>Promise.resolve().then(fn).catch(e=>notify(e.message,true)));return b;}
function wfActions(...buttons){const d=wfNode('div','people-actions');d.append(...buttons);return d;}
function resetWorkflow(){
 wf.epoch++;wf.detailSeq++;wf.queries=[];wf.fields=[];wf.activities=[];wf.devices=[];wf.query=null;wf.activity=null;wf.tree=null;wf.detail=null;
 for(const id of ['wf-query-list','wf-query-tree','wf-query-results','wf-activity-list','wf-activity-devices','wf-session-list','wf-session-counts','wf-session-participants','wf-alert-list','wf-activity-query','wf-session-activity'])$(id).replaceChildren();
 for(const id of ['wf-query-form','wf-activity-form','wf-session-form'])$(id).reset();
 for(const id of ['wf-query-editor','wf-activity-editor','wf-session-editor','wf-session-detail'])$(id).hidden=true;
 $('wf-query-total').textContent='';$('wf-session-title').textContent='';$('wf-session-info').textContent='';$('wf-session-search').value='';$('wf-session-filter').value='all';
}
function wfInvalidatePreview(){ $('wf-query-total').textContent='';$('wf-query-results').replaceChildren(); }
function wfCondition(data={},remove){
 const node=wfNode('div','wf-condition');
 const field=wfSelect(wf.fields.map(f=>[f.id,f.label]),data.field);
 if(data.field&&!wf.fields.some(f=>f.id===data.field)){field.prepend(optionNode(data.field,'Campo archivado o inexistente'));field.value=data.field;}
 const op=wfSelect([],null),values=wfNode('div','people-grid');let readers=[];
 const current=()=>wf.fields.find(f=>f.id===field.value);
 function renderValues(initial){
  values.replaceChildren();readers=[];const f=current();if(!f)return;
  if(['empty','not_empty'].includes(op.value))return;
  let kind=f.kind;
  if(['contains','not_contains','starts','ends'].includes(op.value))kind='text';
  if(['in','has_any','has_all'].includes(op.value))kind='multi';
  if(op.value==='has')kind='select';
  const ctlField={...f,kind,options:f.options||[],required:true};
  const add=(v,label)=>{const ctl=valueControl(ctlField,v,label,true);readers.push(ctl);values.append(ctl.label);};
  if(op.value==='between'){add(initial?.[0],'Desde');add(initial?.[1],'Hasta');}
  else add(initial,'Valor');
 }
 function renderOperators(preferred,initial){
  const f=current();op.replaceChildren();
  if(f){for(const x of f.operators)op.append(optionNode(x,opLabels[x]||x));op.value=f.operators.includes(preferred)?preferred:f.operators[0];}
  else {op.append(optionNode('','Selecciona un campo válido'));op.value='';}
  renderValues(initial);
 }
 field.addEventListener('change',()=>renderOperators(null,null));op.addEventListener('change',()=>renderValues(null));
 renderOperators(data.op,data.value);
 const row=wfNode('div','people-grid');row.append(wfLabel('Campo',field),wfLabel('Condición',op));
 node.append(row,values,wfButton('Quitar condición',remove));
 return {node,read:()=>{
  if(!current())throw Error('Reemplaza el campo archivado o inexistente');
  const out={field:field.value,op:op.value};
  if(!['empty','not_empty'].includes(op.value)){
   const value=op.value==='between'?readers.map(x=>x.read()):readers[0]?.read();
   if(value===null||value===undefined||(Array.isArray(value)&&(!value.length||value.some(x=>x===null))))throw Error('Completa los valores de cada condición');
   out.value=value;
  }
  return out;
 }};
}
function wfGroup(data,depth=0,remove=null){
 const node=wfNode('div','wf-group'),mode=wfSelect([['and','Todas las condiciones (Y)'],['or','Cualquiera de las condiciones (O)']],data?.op||'and'),body=wfNode('div','wf-group-body'),children=[];
 const head=wfActions(wfLabel('Combinar',mode));if(remove)head.append(wfButton('Quitar grupo',remove));
 node.append(head,body);
 function add(d){
  if(children.length>=20)throw Error('Máximo 20 elementos por grupo');
  let item;const removeItem=()=>{const i=children.indexOf(item);if(i>=0)children.splice(i,1);item.node.remove();wfInvalidatePreview();};
  item=Array.isArray(d?.children)?wfGroup(d,depth+1,removeItem):wfCondition(d,removeItem);
  children.push(item);body.append(item.node);
 }
 const initial=Array.isArray(data?.children)?data.children:[data?.field?data:{}];for(const d of initial)add(d);
 const controls=wfActions(wfButton('+ Condición',()=>{add({});wfInvalidatePreview();}));
 if(depth<3)controls.append(wfButton('+ Grupo',()=>{add({op:'and',children:[{}]});wfInvalidatePreview();}));
 node.append(controls);
 return {node,read:()=>{if(!children.length)throw Error('Añade al menos una condición en cada grupo');return {op:mode.value,children:children.map(c=>c.read())};}};
}
async function loadWorkflowQueries(){
 if(!universalAllowed())return;const e=wf.epoch;const d=await api('/api/queries');if(e!==wf.epoch)return;
 wf.queries=d.items;wf.fields=d.fields;
 table('wf-query-list',['Nombre','Estado','Acciones'],d.items.map(q=>[q.name,status(q.active?'Activa':'Archivada',q.active?'':'off'),wfActions(action('Editar',()=>openWorkflowQuery(q)),action('Duplicar',()=>openWorkflowQuery({...q,id:null,revision:null,name:q.name+' (copia)'})),action('Exportar CSV',()=>downloadWorkflowCsv('/api/queries/'+q.id+'/export','yarumo-consulta.csv')))]));
}
function openWorkflowQuery(q=null){
 if(!universalAllowed())return;wf.query=q;$('wf-query-name').value=q?.name||'';$('wf-query-active').value=q?.active===false?'false':'true';
 wf.tree=wfGroup(q?.filters||{op:'and',children:[{field:'active',op:'eq',value:true}]});
 $('wf-query-tree').replaceChildren(wf.tree.node);wfInvalidatePreview();$('wf-query-editor').hidden=false;$('wf-query-editor').scrollIntoView({behavior:'smooth',block:'start'});
}
async function loadWorkflowActivities(){
 if(!universalAllowed())return;const e=wf.epoch;const d=await api('/api/activities');if(e!==wf.epoch)return;
 wf.activities=d.items;wf.queries=d.queries;wf.devices=d.devices;
 table('wf-activity-list',['Actividad','Consulta','Lectores','Estado','Acción'],d.items.map(a=>[a.name,a.query_name,a.devices.map(id=>d.devices.find(x=>x.id===id)?.name||id).join(', ')||'Manual',status(a.active?'Activa':'Archivada',a.active?'':'off'),action('Editar',()=>openWorkflowActivity(a))]));
}
function openWorkflowActivity(a=null){
 if(!universalAllowed())return;wf.activity=a;
 $('wf-activity-name').value=a?.name||'';$('wf-activity-active').value=a?.active===false?'false':'true';
 fillOptions('wf-activity-query',wf.queries.filter(q=>q.active||q.id===a?.query_id),'Selecciona consulta');$('wf-activity-query').value=a?.query_id||'';
 const d=$('wf-activity-devices');d.replaceChildren();
 for(const device of wf.devices.filter(x=>x.active)){
  const c=document.createElement('input');c.type='checkbox';c.value=device.id;c.checked=!!a?.devices.includes(device.id);
  const label=document.createElement('label');label.append(c,document.createTextNode(device.name+' · '+(device.hardware_code||'Manual')));d.append(label);
 }
 $('wf-activity-editor').hidden=false;$('wf-activity-editor').scrollIntoView({behavior:'smooth',block:'start'});
}
async function downloadWorkflowCsv(url,filename){
 if(!universalAllowed())return;const blob=await api(url,{binary:true}),href=URL.createObjectURL(blob),a=document.createElement('a');a.href=href;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
}
async function loadWorkflowAlerts(){
 if(!universalAllowed())return;const e=wf.epoch,d=await api('/api/attendance-alerts');if(e!==wf.epoch)return;
 table('wf-alert-list',['Sesión','Persona','Código','Alerta','Clasificación','Estado','Actualizada','Acción'],d.items.map(a=>[a.session_name,a.name,a.code,a.kind==='late'?'Retraso':'Inasistencia',a.severity==='confirmed'?'Confirmada':'Provisional',status(a.state==='open'?'Abierta':'Resuelta',a.state==='open'?'warn':''),wfDate(a.updated_at),action('Ver sesión',()=>loadWorkflowDetail(a.session_id))]));
}
async function loadWorkflowSessions(){
 if(!universalAllowed())return;const e=wf.epoch;const d=await api('/api/activity-sessions');if(e!==wf.epoch)return;await loadWorkflowAlerts();if(e!==wf.epoch)return;
 table('wf-session-list',['Sesión','Actividad','Inicio','Registrados','Estado','Acción'],d.items.map(s=>[s.name,s.activity_name,wfDate(s.starts_at),s.recorded+' / '+s.total,status(s.closed_at?'Cerrada':new Date(s.starts_at)>new Date()?'Programada':'Abierta',s.closed_at?'off':''),action('Ver lista',()=>loadWorkflowDetail(s.id))]));
}
function localInput(date){return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
async function openWorkflowSession(){
 if(!universalAllowed())return;const e=wf.epoch,d=await api('/api/activities');if(e!==wf.epoch)return;
 fillOptions('wf-session-activity',d.items.filter(a=>a.active&&a.query_active),'Selecciona actividad');
 $('wf-session-name').value='';const n=new Date();n.setSeconds(0,0);
 for(const [key,min] of [['starts',0],['late',10],['absence',30],['ends',60]])$('wf-session-'+key).value=localInput(new Date(n.getTime()+min*60000));
 $('wf-session-editor').hidden=false;$('wf-session-editor').scrollIntoView({behavior:'smooth',block:'start'});
}
async function loadWorkflowDetail(id){
 if(!universalAllowed())return;const e=wf.epoch,seq=++wf.detailSeq;
 const d=await api('/api/activity-sessions/'+id);if(e!==wf.epoch||seq!==wf.detailSeq)return;
 wf.detail=d;$('wf-session-detail').hidden=false;$('wf-session-title').textContent=d.session.name;
 $('wf-session-info').textContent='Actividad: '+d.session.activity_name+' · Inicio: '+wfDate(d.session.starts_at)+' · Puntualidad: '+wfDate(d.session.late_at)+' · Inasistencia: '+wfDate(d.session.absence_at)+' · Cierre: '+wfDate(d.session.ends_at)+' · '+d.session.devices.length+' lector(es) asignado(s)';
 $('wf-session-close').disabled=!!d.session.closed_at||new Date(d.now)<new Date(d.session.ends_at);
 const counts=$('wf-session-counts');counts.replaceChildren();
 for(const [k,label] of Object.entries(attendanceLabels)){const card=wfNode('article');card.append(wfNode('span','',label),wfNode('b','',String(d.counts[k]||0)));counts.append(card);}
 renderWorkflowParticipants();
}
function renderWorkflowParticipants(){
 if(!wf.detail)return;const {session:s,items,now}=wf.detail;
 const filter=$('wf-session-filter').value,search=$('wf-session-search').value.trim().toLowerCase();
 table('wf-session-participants',['Nombre','Código','Estado','Registro','Origen','Justificación','Acción'],items.filter(p=>(filter==='all'||p.status===filter)&&(!search||p.name.toLowerCase().includes(search)||p.code.toLowerCase().includes(search))).map(p=>{
  const actions=wfActions();
  if(!s.closed_at){
   if(!p.occurred_at&&new Date(now)>=new Date(s.starts_at)&&new Date(now)<=new Date(s.ends_at))actions.append(action('Registrar',async()=>{await api('/api/activity-sessions/'+s.id+'/record',{method:'POST',body:JSON.stringify({person_id:p.person_id})});await loadWorkflowDetail(s.id);}));
   if(!p.occurred_at)actions.append(action(p.excuse?'Editar justificación':'Justificar',async()=>{
    const v=window.prompt('Justificación (vacío para quitar)',p.excuse||'');if(v===null)return;
    await api('/api/activity-sessions/'+s.id+'/excuse',{method:'POST',body:JSON.stringify({person_id:p.person_id,excuse:v.trim()||null})});await loadWorkflowDetail(s.id);
   }));
  }
  return [p.name,p.code,status(attendanceLabels[p.status],['absent','pending_absence'].includes(p.status)?'off':p.status==='late'?'warn':''),wfDate(p.occurred_at),p.source==='manual'?'Manual':p.source==='device'?'Lector':'—',p.excuse||'—',actions];
 }));
}
function setupWorkflow(){
 const run=fn=>Promise.resolve().then(fn).catch(e=>notify(e.message,true));
 $('wf-query-new').addEventListener('click',()=>run(()=>openWorkflowQuery()));
 $('wf-query-cancel').addEventListener('click',()=>{$('wf-query-editor').hidden=true;wf.query=null;wf.tree=null;wfInvalidatePreview();});
 $('wf-query-tree').addEventListener('input',wfInvalidatePreview);$('wf-query-tree').addEventListener('change',wfInvalidatePreview);
 $('wf-query-preview').addEventListener('click',()=>run(async()=>{
  if(!universalAllowed()||!wf.tree)return;const e=wf.epoch,tree=wf.tree,filters=tree.read(),key=JSON.stringify(filters);
  const d=await api('/api/queries/preview',{method:'POST',body:JSON.stringify({filters})});
  if(e!==wf.epoch||tree!==wf.tree||JSON.stringify(tree.read())!==key)return;
  $('wf-query-total').textContent=d.total+' coincidencias · hasta 100 visibles';
  table('wf-query-results',['Nombre','Código','Estado'],d.items.map(p=>[p.name,p.code,p.active?'Activo':'Inactivo']));
 }));
 wireForm('wf-query-form',async()=>{
  if(!universalAllowed()||!wf.tree)return;const e=wf.epoch,q=wf.query,b={name:$('wf-query-name').value,active:$('wf-query-active').value==='true',filters:wf.tree.read()};
  if(q?.id)b.revision=q.revision;
  await api('/api/queries'+(q?.id?'/'+q.id:''),{method:q?.id?'PATCH':'POST',body:JSON.stringify(b)});
  if(e!==wf.epoch)return;$('wf-query-editor').hidden=true;wf.query=null;wf.tree=null;wfInvalidatePreview();await loadWorkflowQueries();notify('Consulta guardada.');
 });
 $('wf-activity-new').addEventListener('click',()=>run(()=>openWorkflowActivity()));
 $('wf-activity-cancel').addEventListener('click',()=>{$('wf-activity-editor').hidden=true;wf.activity=null;});
 wireForm('wf-activity-form',async()=>{
  if(!universalAllowed())return;const e=wf.epoch,a=wf.activity,b={name:$('wf-activity-name').value,query_id:$('wf-activity-query').value,active:$('wf-activity-active').value==='true',devices:Array.from($('wf-activity-devices').querySelectorAll('input:checked'),x=>x.value)};
  if(a)b.revision=a.revision;
  await api('/api/activities'+(a?'/'+a.id:''),{method:a?'PATCH':'POST',body:JSON.stringify(b)});
  if(e!==wf.epoch)return;$('wf-activity-editor').hidden=true;wf.activity=null;await loadWorkflowActivities();notify('Actividad guardada.');
 });
 $('wf-session-new').addEventListener('click',()=>run(openWorkflowSession));
 $('wf-session-cancel').addEventListener('click',()=>{$('wf-session-editor').hidden=true;});
 wireForm('wf-session-form',async()=>{
  if(!universalAllowed())return;const e=wf.epoch,b={activity_id:$('wf-session-activity').value,name:$('wf-session-name').value};
  for(const [key,source] of [['starts_at','starts'],['late_at','late'],['absence_at','absence'],['ends_at','ends']])b[key]=new Date($('wf-session-'+source).value).toISOString();
  const r=await api('/api/activity-sessions',{method:'POST',body:JSON.stringify(b)});
  if(e!==wf.epoch)return;$('wf-session-editor').hidden=true;await loadWorkflowSessions();await loadWorkflowDetail(r.id);notify('Sesión creada con '+r.total+' participantes.');
 });
 $('wf-alert-refresh').addEventListener('click',()=>run(loadWorkflowAlerts));
 $('wf-session-export').addEventListener('click',()=>run(async()=>{if(wf.detail)await downloadWorkflowCsv('/api/activity-sessions/'+wf.detail.session.id+'/export','yarumo-asistencia.csv');}));
 $('wf-session-refresh').addEventListener('click',()=>run(async()=>{if(wf.detail)await loadWorkflowDetail(wf.detail.session.id);}));
 $('wf-session-close').addEventListener('click',()=>run(async()=>{
  if(!wf.detail||!universalAllowed()||!window.confirm('¿Cerrar definitivamente esta sesión? Los pendientes quedarán como inasistencia.'))return;
  const id=wf.detail.session.id;await api('/api/activity-sessions/'+id+'/close',{method:'POST',body:'{}'});await loadWorkflowSessions();await loadWorkflowDetail(id);
 }));
 $('wf-session-filter').addEventListener('change',renderWorkflowParticipants);$('wf-session-search').addEventListener('input',renderWorkflowParticipants);
}

'use strict';
const $=id=>document.getElementById(id);
const state={me:null,people:[],devices:[],enrollments:[],admins:[],report:[],services:[],config:null,selectedPeople:new Set(),selectedServices:new Set(),configLoad:0};
const pages={dashboard:'Resumen general',people:'Personas',fields:'Diseñador de campos',queries:'Consultas',activities:'Actividades','activity-sessions':'Sesiones y alertas',fingerprints:'Credenciales',devices:'Dispositivos',enrollments:'Gestión de huellas',services:'Servicios y asignaciones',ota:'Firmware OTA remota',reports:'Reportes y registros',admins:'Administradores'};
function cookie(n){return document.cookie.split('; ').find(x=>x.startsWith(n+'='))?.slice(n.length+1)||'';}
async function api(url,opts={}){
 const headers={'Accept':'application/json',...(opts.body?{'Content-Type':'application/json'}:{}),...(!['GET','HEAD'].includes(opts.method||'GET')?{'X-CSRF-Token':cookie('ya_csrf')}:{}),...opts.headers};
 const res=await fetch(url,{credentials:'same-origin',...opts,headers});
 if(opts.binary){if(!res.ok){const err=await res.json().catch(()=>({error:'No fue posible descargar el archivo'}));throw Error(err.error||'No fue posible descargar el archivo');}return res.blob();}
 const value=await res.json().catch(()=>({error:'Respuesta inválida del servidor'}));
 if(!res.ok)throw Error(value.error||`Error HTTP ${res.status}`);return value;
}
function notify(message,bad=false){const el=$('message');el.textContent=message;el.hidden=false;el.classList.toggle('success',!bad);window.scrollTo({top:0,behavior:'smooth'});}
function authNotify(message,bad=false){const el=$('auth-notice');el.textContent=message;el.classList.toggle('success',!bad);}
function td(text){const node=document.createElement('td');node.textContent=String(text??'');return node;}
function table(target,headers,rows){
 const container=$(target);container.replaceChildren();if(!rows.length){const p=document.createElement('div');p.className='table-empty';p.textContent='Todavía no hay registros para mostrar.';container.append(p);return;}
 const wrap=document.createElement('div');wrap.className='table-wrap';const el=document.createElement('table');el.className='data-table';
 const trh=document.createElement('tr');headers.forEach(h=>{const th=document.createElement('th');th.textContent=h;trh.append(th)});
 const thead=document.createElement('thead');thead.append(trh);el.append(thead);const tbody=document.createElement('tbody');
 rows.forEach(values=>{const tr=document.createElement('tr');values.forEach(v=>{
  if(v instanceof HTMLElement){const cell=document.createElement('td');cell.append(v);tr.append(cell);}else tr.append(td(v));
 });tbody.append(tr)});el.append(tbody);wrap.append(el);container.append(wrap);
}
function status(text,kind=''){const e=document.createElement('span');e.className='pill '+kind;e.textContent=text;return e;}
function action(label,onClick,critical=false){const b=document.createElement('button');b.type='button';b.className='small-button'+(critical?' danger':'');b.textContent=label;b.addEventListener('click',()=>Promise.resolve(onClick()).catch(e=>notify(e.message,true)));return b;}
function datetime(x){return x?new Date(x).toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'medium',timeStyle:'short'}):'—';}
function formBody(form){return Object.fromEntries(new FormData(form).entries());}
function fillOptions(id,values,first){const select=$(id);select.replaceChildren();if(first){const o=document.createElement('option');o.value='';o.textContent=first;select.append(o)}values.forEach(item=>{const o=document.createElement('option');o.value=item.id;o.textContent=item.name;select.append(o)});}
function showAuth(){resetFingerprintUI();resetWorkflow();resetUniversal();state.me=null;$('application').hidden=true;$('auth').hidden=false;}
async function openApp(){state.me=await api('/api/me');resetFingerprintUI();resetWorkflow();resetUniversal();for(const id of ['queries-nav','activities-nav','activity-sessions-nav','fingerprints-nav'])$(id).hidden=!universalAllowed();$('fields-nav').hidden=!universalAllowed();$('legacy-people-panel').hidden=universalAllowed();$('universal-people-panel').hidden=!universalAllowed();$('auth').hidden=true;$('application').hidden=false;
 $('organization-label').textContent=state.me.organization.toUpperCase()+' / ESPACIO PRIVADO';$('account-name').textContent=state.me.name;$('account-email').textContent=state.me.email;$('avatar').textContent=state.me.name[0]?.toUpperCase()||'A';
 $('create-admin').hidden=state.me.role!=='owner';$('services-nav').hidden=!state.me.modular;$('ota-nav').hidden=!state.me.modular||state.me.role!=='owner';$('pair-device-panel').hidden=!state.me.modular||state.me.role!=='owner';$('legacy-device').open=!state.me.modular;await navigate('dashboard');}
async function navigate(id){$('page-title').textContent=pages[id];document.querySelectorAll('.page').forEach(p=>p.hidden=p.id!==`page-${id}`);
 document.querySelectorAll('[data-page]').forEach(p=>p.classList.toggle('current',p.dataset.page===id));
 const loaders={dashboard:loadDashboard,people:loadPeople,fields:loadUniversalFields,queries:loadWorkflowQueries,activities:loadWorkflowActivities,'activity-sessions':loadWorkflowSessions,fingerprints:loadFingerprintMappings,devices:loadDevices,enrollments:loadEnrollments,services:loadServices,ota:loadOta,reports:loadReports,admins:loadAdmins};
 try{await loaders[id]();}catch(e){notify(e.message,true)}
}
async function loadDashboard(){const d=await api('/api/dashboard');['people','devices','today','denied'].forEach(k=>$(`metric-${k}`).textContent=d[k]);
 table('latest-events',['Fecha','Persona','Dispositivo','Movimiento','Resultado'],d.recent.map(x=>[datetime(x.occurred_at),x.person||'No identificado',x.device,x.movement,status(x.allowed?'Permitido':'Denegado',x.allowed?'':'off')]));}
async function loadPeople(){if(universalAllowed())return loadUniversalPeople();const d=await api('/api/people');state.people=d.items;
 table('people-list',['Persona','Código','Estado','Registro','Acción'],d.items.map(x=>[x.name,x.code,status(x.active?'Activo':'Inactivo',x.active?'':'off'),datetime(x.created_at),action(x.active?'Desactivar':'Activar',async()=>{
  if(!confirm(`${x.active?'Desactivar':'Activar'} a ${x.name}?`))return;
  await api(`/api/people/${x.id}`,{method:'PATCH',body:JSON.stringify({active:!x.active})});await loadPeople();
 })]));}
async function loadDevices(){const d=await api('/api/devices');state.devices=d.items;
 table('devices-list',['Dispositivo','Código de equipo','Ubicación','Modo','Huellas locales','Última conexión','Estado','Acciones'],d.items.map(x=>[
 x.name,x.hardware_code||'Manual',x.location,x.direction,x.enrolled,datetime(x.last_seen_at),status(x.active?'Habilitado':'Deshabilitado',x.active?'':'off'),
 x.active?(()=>{const cell=document.createElement('div');cell.style.display='flex';cell.style.gap='6px';cell.append(action('Rotar clave',async()=>{
  if(!confirm('La clave anterior dejará de funcionar. ¿Continuar?'))return;
  const r=await api(`/api/devices/${x.id}/rotate`,{method:'POST'});showToken(r.token);notify('Clave rotada; actualiza el firmware del lector.');
 }),action('Deshabilitar',async()=>{
  if(!confirm('Se bloquearán los registros de este lector. ¿Continuar?'))return;
  await api(`/api/devices/${x.id}/disable`,{method:'POST'});await loadDevices();
 },true));return cell;})():'—']));}
async function loadEnrollments(){const [p,d,e]=await Promise.all([api('/api/people'),api('/api/devices'),api('/api/enrollments')]);
 state.people=p.items;state.devices=d.items;state.enrollments=e.items;
 fillOptions('enroll-person',p.items.filter(x=>x.active));fillOptions('enroll-device',d.items.filter(x=>x.active));
 table('enrollments-list',['Persona','Dispositivo','Casilla AS608','Estado','Fecha','Acción'],e.items.map(x=>[
 x.person_name,x.device_name,x.slot,status(x.status,x.status==='active'?'':x.status==='pending'?'warn':'off'),datetime(x.created_at),
 x.status==='removing'?'Pendiente':action('Retirar huella',async()=>{
  if(!confirm('El lector borrará la plantilla biométrica de esta casilla. ¿Continuar?'))return;
  await api(`/api/enrollments/${x.id}/remove`,{method:'POST'});await loadEnrollments();notify('Orden de borrado enviada al lector.');
 },true)]));}
const serviceLabels={attendance:'Asistencia',access:'Acceso',meal:'Refrigerios',loan:'Préstamos',delivery:'Entregas',enrollment:'Registro de personas'};
function configPicker(target,items,selected,kind){
 const box=$(target);box.replaceChildren();const count=kind==='person'?'config-person-count':'config-service-count';
 $(count).textContent='('+selected.size+' seleccionados)';
 for(const item of items){
  const label=document.createElement('label'),check=document.createElement('input'),caption=document.createElement('span');
  check.type='checkbox';check.checked=selected.has(item.id);check.disabled=state.me.role!=='owner'||!item.active;
  caption.textContent=kind==='person'?item.name+' · '+item.code:item.name+' · '+(serviceLabels[item.kind]||item.kind);
  if(!item.active)caption.textContent+=' (inactivo)';
  check.addEventListener('change',()=>{if(check.checked)selected.add(item.id);else selected.delete(item.id);$(count).textContent='('+selected.size+' seleccionados)';});
  label.append(check,caption);box.append(label);
 }
}
function renderConfigPeople(){
 const q=$('config-person-search').value.trim().toLocaleLowerCase('es');
 const all=state.people.filter(p=>p.active && (p.name+' '+p.code).toLocaleLowerCase('es').includes(q));
 configPicker('config-people-list',all.slice(0,100),state.selectedPeople,'person');
 $('config-person-hint').textContent=all.length>100?'Primeras 100 coincidencias de '+all.length+'. Usa la búsqueda para localizar otras personas.':all.length+' coincidencias.';
}
async function loadServices(){
 if(!state.me.modular)return;
 const [sv,dev,pe]=await Promise.all([api('/api/services'),api('/api/devices'),api('/api/people')]);
 state.services=sv.items;state.devices=dev.items;state.people=pe.items;
 table('services-list',['Servicio','Tipo','Estado'],sv.items.map(x=>[x.name,serviceLabels[x.kind]||x.kind,status(x.active?'Activo':'Inactivo',x.active?'':'off')]));
 const previous=$('config-device').value;
 fillOptions('config-device',state.devices.filter(d=>d.active),'Seleccione un terminal');
 if(state.devices.some(d=>d.active&&d.id===previous))$('config-device').value=previous;
 await loadDeviceConfiguration();
}
async function loadDeviceConfiguration(){
 const seq=++state.configLoad,id=$('config-device').value;
 state.config=null;$('config-fields').disabled=true;$('config-save').disabled=true;
 state.selectedPeople=new Set();state.selectedServices=new Set();
 $('config-people-list').replaceChildren();$('config-services-list').replaceChildren();
 $('config-person-count').textContent='';$('config-service-count').textContent='';$('config-person-hint').textContent='';
 $('config-revision').textContent='Configuración';$('config-person-search').value='';
 if(!id)return;
 const d=await api('/api/devices/'+encodeURIComponent(id)+'/config');
 if(seq!==state.configLoad||$('config-device').value!==id)return;
 state.config=d;
 state.selectedPeople=new Set(d.personIds.filter(id=>state.people.some(p=>p.id===id&&p.active)));
 state.selectedServices=new Set(d.serviceIds.filter(id=>state.services.some(s=>s.id===id&&s.active)));
 $('config-reader').value=d.reader_kind;$('config-capacity').value=d.reader_capacity??'';
 $('config-revision').textContent='Revisión '+d.config_revision;
 configPicker('config-services-list',state.services.filter(s=>s.active),state.selectedServices,'service');renderConfigPeople();
 $('config-fields').disabled=state.me.role!=='owner';$('config-save').disabled=state.me.role!=='owner';
}
const otaLabels={queued:'Pendiente',downloading:'Descarga iniciada',installed:'Versión confirmada',failed:'Fallida',cancelled:'Cancelada'};
async function loadOta(){
 if(!state.me.modular||state.me.role!=='owner')return;
 const d=await api('/api/ota');state.ota=d;
 table('ota-releases',['Versión','Tamaño','Fecha','SHA-256 (inicio)'],d.releases.map(x=>[x.version,Math.round(x.size/1024)+' KB',datetime(x.created_at),x.sha256.slice(0,16)+'…']));
 table('ota-devices',['Terminal','Identificador','Versión OTA','Última consulta'],d.devices.map(x=>[x.name,x.hardware_code,x.ota_version||'Sin soporte remoto confirmado',datetime(x.ota_seen_at)]));
 fillOptions('ota-device',d.devices.filter(x=>x.ota_version).map(x=>({...x,name:x.name+' · '+x.ota_version})),'Selecciona un lector');
 fillOptions('ota-release',d.releases.map(x=>({...x,name:x.version})),'Selecciona una versión');
 table('ota-jobs',['Lector','Versión','Estado','Detalle','Actualizado','Acción'],d.jobs.map(x=>[x.device,x.version,status(otaLabels[x.state]||x.state,x.state==='failed'?'off':x.state==='queued'?'warn':''),x.detail,datetime(x.updated_at),x.state==='queued'?action('Cancelar',async()=>{if(!confirm('¿Cancelar esta actualización pendiente?'))return;await api('/api/ota/jobs/'+x.id+'/cancel',{method:'POST'});await loadOta();},true):'—']));
}
function firmwareBase64(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('No se pudo leer el archivo'));reader.readAsDataURL(file);});}
function reportsUrl(csv=false){const f=new FormData($('filter-reports'));const params=new URLSearchParams();
 for(const [k,v] of f)if(v)params.set(k,v);if(csv)params.set('format','csv');return '/api/reports?'+params;}
async function loadReports(){const [d,r]=await Promise.all([api('/api/devices'),api(reportsUrl())]);state.devices=d.items;state.report=r.items;
 const current=$('report-device').value;fillOptions('report-device',d.items,'Todos mis dispositivos');$('report-device').value=current;
 table('report-results',['Fecha','Persona','Código','Lector','Movimiento','Autorización','Confianza'],r.items.map(x=>[
 datetime(x.occurred_at),x.person,x.code,x.device,x.movement,status(x.allowed?'Sí':'No',x.allowed?'':'off'),x.confidence??'—']));
 if(r.truncated)notify('Se muestran los últimos 5000 registros; reduzca el rango de fechas.',true);
}
async function loadAdmins(){const r=await api('/api/admins');state.admins=r.items;
 table('admins-list',['Nombre','Correo','Rol','Desde'],r.items.map(x=>[x.name,x.email,x.role,datetime(x.created_at)]));}
function showToken(token){$('device-token').textContent=token;$('one-time-token').hidden=false;}
function wireForm(id,fn){$(id).addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type=submit]');button.disabled=true;try{await fn(form);}catch(err){if(id==='login-form'||id==='register-form')authNotify(err.message,true);else notify(err.message,true);}finally{button.disabled=false;}})}
function setup(){
 setupUniversalPeople();setupWorkflow();setupFingerprintUI();
 wireForm('login-form',async form=>{const value=await api('/api/login',{method:'POST',body:JSON.stringify(formBody(form))});if(!value.csrf)throw Error('Falta código CSRF');await openApp();});
 wireForm('register-form',async form=>{await api('/api/register',{method:'POST',body:JSON.stringify(formBody(form))});authNotify('Espacio creado. Ahora inicia sesión.',false);$('switch-auth').click();});
 $('switch-auth').addEventListener('click',()=>{const switching=$('register-form').hidden;$('register-form').hidden=!switching;$('login-form').hidden=switching;
 $('auth-title').textContent=switching?'Crear organización':'Ingresa a tu espacio';$('auth-subtitle').textContent=switching?'Tus usuarios y registros estarán separados de los demás.':'Accede a tus dispositivos y reportes.';
 $('switch-auth').textContent=switching?'Ya tengo una cuenta':'Crear un espacio de trabajo nuevo';authNotify('');});
 $('logout').addEventListener('click',async()=>{try{await api('/api/logout',{method:'POST'});}finally{showAuth();}});
 document.querySelectorAll('[data-page]').forEach(x=>x.addEventListener('click',()=>navigate(x.dataset.page)));
 $('refresh-dashboard').addEventListener('click',()=>loadDashboard().catch(e=>notify(e.message,true)));
 wireForm('create-person',async form=>{await api('/api/people',{method:'POST',body:JSON.stringify(formBody(form))});form.reset();await loadPeople();notify('Persona registrada correctamente.');});
 wireForm('pair-device',async form=>{if(state.me.role!=='owner'||!state.me.modular)return;const b=formBody(form);const r=await api('/api/devices/pair',{method:'POST',body:JSON.stringify(b)});form.reset();await loadDevices();notify('Lector '+r.hardwareCode+' vinculado. El dispositivo confirmará automáticamente al consultar la plataforma.');});
 wireForm('create-device',async form=>{const value=await api('/api/devices',{method:'POST',body:JSON.stringify(formBody(form))});form.reset();await loadDevices();showToken(value.token);notify('Dispositivo creado; conserve su token.');});
 $('copy-token').addEventListener('click',async()=>{await navigator.clipboard.writeText($('device-token').textContent);notify('Token copiado. Almacénelo de forma segura.');});
 wireForm('create-enrollment',async form=>{const b=formBody(form);b.slot=Number(b.slot);await api('/api/enrollments',{method:'POST',body:JSON.stringify(b)});await loadEnrollments();notify('Solicitud enviada. El lector capturará la huella dos veces.');});
 wireForm('create-service',async form=>{if(!state.me?.modular)return;await api('/api/services',{method:'POST',body:JSON.stringify(formBody(form))});form.reset();await loadServices();notify('Servicio creado.');});
 $('config-device').addEventListener('change',()=>loadDeviceConfiguration().catch(e=>notify(e.message,true)));
 $('config-person-search').addEventListener('input',()=>{if(state.config)renderConfigPeople();});
 wireForm('configure-device',async()=>{
  if(!state.config||state.me.role!=='owner')throw Error('No hay terminal disponible para editar');
  if(!confirm('¿Guardar la configuración y las asignaciones completas de este terminal?'))return;
  const v=$('config-capacity').value;
  await api('/api/devices/'+state.config.id+'/config',{method:'PATCH',body:JSON.stringify({readerKind:$('config-reader').value,readerCapacity:v===''?null:Number(v),serviceIds:[...state.selectedServices],personIds:[...state.selectedPeople]})});
  await loadDeviceConfiguration();notify('Configuración guardada en el servidor. La sincronización con el firmware todavía está pendiente.');
 });
 $('ota-refresh').addEventListener('click',()=>loadOta().catch(e=>notify(e.message,true)));
 wireForm('ota-upload',async form=>{const file=$('ota-file').files[0];if(!file||file.size<1024||file.size>3145728||!file.name.toLowerCase().endsWith('.bin'))throw Error('Selecciona la aplicación .bin de hasta 3 MiB');const version=formBody(form).version;if(!confirm('¿Publicar firmware '+version+'? Confirma que corresponde al hardware y versión indicados.'))return;await api('/api/ota/releases',{method:'POST',body:JSON.stringify({version,target:'yarumo-s3-lcd147',firmware:await firmwareBase64(file)})});form.reset();await loadOta();notify('Versión publicada. Selecciona un lector para instalarla.');});
 wireForm('ota-queue',async form=>{const b=formBody(form);if(!confirm('¿Programar la actualización para este lector? Se reiniciará después de instalarla.'))return;await api('/api/ota/jobs',{method:'POST',body:JSON.stringify(b)});await loadOta();notify('Actualización programada. Consulta el estado después de que el lector esté en reposo.');});
 wireForm('filter-reports',async()=>{await loadReports()});
 $('export-reports').addEventListener('click',async()=>{try{const b=await api(reportsUrl(true),{binary:true});const u=URL.createObjectURL(b);const a=document.createElement('a');a.href=u;a.download='yarumo-acceso-reporte.csv';a.click();URL.revokeObjectURL(u);}catch(e){notify(e.message,true)}});
 wireForm('create-admin',async form=>{await api('/api/admins',{method:'POST',body:JSON.stringify(formBody(form))});form.reset();await loadAdmins();notify('Administrador añadido a tu organización.');});
 api('/api/me').then(()=>openApp()).catch(()=>showAuth());
}
document.addEventListener('DOMContentLoaded',setup);

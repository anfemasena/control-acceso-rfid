'use strict';
const fpUI={epoch:0,claim:null,code:'',people:[],busy:false};
function resetFingerprintUI(){
 fpUI.epoch++;fpUI.claim=null;fpUI.code='';fpUI.people=[];fpUI.busy=false;
 for(const id of ['fp-mappings','fp-people','fp-claim-detail'])$(id).replaceChildren();
 $('fp-inspect-form').reset();$('fp-search-form').reset();$('fp-confirm-form').reset();$('fp-confirm-panel').hidden=true;$('fp-submit').disabled=true;
}
async function loadFingerprintMappings(){
 if(!universalAllowed())return;const e=fpUI.epoch,d=await api('/api/fingerprints');if(e!==fpUI.epoch)return;
 table('fp-mappings',['Lector','Casilla','Persona','Código','Estado','Acción'],d.items.map(p=>[p.device_name,p.slot,p.name,p.code,status(p.sync_status==='synced'&&p.status==='active'?'Vinculada':'Revocada',p.sync_status==='synced'&&p.status==='active'?'':'off'),p.sync_status==='synced'&&p.status==='active'?action('Revocar',async()=>{if(!confirm('¿Revocar la asociación de '+p.name+'? No borra la huella local.'))return;await api('/api/fingerprints/revoke',{method:'POST',body:JSON.stringify({credentialId:p.credential_id,deviceId:p.device_id})});await loadFingerprintMappings();notify('Asociación revocada.');},true):'—']));
}
function fpEnable(){
 $('fp-submit').disabled=fpUI.busy||!fpUI.claim||!$('fp-person').value||!$('fp-verified').checked;
}
function setupFingerprintUI(){
 const run=fn=>Promise.resolve().then(fn).catch(e=>notify(e.message,true));
 $('fp-refresh').addEventListener('click',()=>run(loadFingerprintMappings));
 $('fp-code').addEventListener('input',()=>{fpUI.claim=null;fpUI.code='';$('fp-confirm-panel').hidden=true;fpEnable();});
 wireForm('fp-inspect-form',async()=>{
  const e=++fpUI.epoch,code=$('fp-code').value.trim().toUpperCase();fpUI.claim=null;fpUI.code='';$('fp-confirm-panel').hidden=true;fpEnable();
  const d=await api('/api/fingerprints/inspect',{method:'POST',body:JSON.stringify({code})});
  if(e!==fpUI.epoch||code!==$('fp-code').value.trim().toUpperCase())return;
  fpUI.claim=d;fpUI.code=code;fpUI.people=[];$('fp-search-form').reset();$('fp-confirm-form').reset();
  $('fp-claim-detail').textContent=d.device_name+' · '+d.hardware_code+' · Casilla '+d.slot+' · Vence '+wfDate(d.expires_at);
  $('fp-person').replaceChildren(optionNode('','Busca y selecciona la persona'));$('fp-confirm-panel').hidden=false;fpEnable();
 });
 wireForm('fp-search-form',async()=>{
  if(!fpUI.claim)return;const e=fpUI.epoch,claim=fpUI.claim;
  const q=$('fp-search').value.trim();if(!q)throw Error('Busca por nombre o código');
  const d=await api('/api/person-records?active=true&limit=100&q='+encodeURIComponent(q));if(e!==fpUI.epoch||claim!==fpUI.claim)return;
  fpUI.people=d.items;$('fp-person').replaceChildren(optionNode('','Selecciona la persona correcta'),...d.items.map(p=>optionNode(p.id,p.name+' — '+p.code)));
  $('fp-people').textContent=d.total+' coincidencias (hasta 100). Verifica el código exacto.';
  $('fp-verified').checked=false;fpEnable();
 });
 $('fp-person').addEventListener('change',()=>{$('fp-verified').checked=false;fpEnable();});
 $('fp-verified').addEventListener('change',fpEnable);
 wireForm('fp-confirm-form',async()=>{
  if(fpUI.busy||!fpUI.claim||!$('fp-verified').checked)return;
  const person=fpUI.people.find(p=>p.id===$('fp-person').value);if(!person)throw Error('Selecciona una persona');
  const e=fpUI.epoch;fpUI.busy=true;fpEnable();
  try{
   const r=await api('/api/fingerprints/confirm',{method:'POST',body:JSON.stringify({claimId:fpUI.claim.id,code:fpUI.code,personId:person.id,verified:true})});
   if(e!==fpUI.epoch)return;
   resetFingerprintUI();await loadFingerprintMappings();notify('Huella asociada a '+r.person.name+'.');
  }finally{if(e===fpUI.epoch){fpUI.busy=false;fpEnable();}}
 });
}

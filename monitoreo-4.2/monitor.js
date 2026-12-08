import {api} from '../assets/js/api-client.js';
import {API_BASE} from '../assets/js/config.js';
import {monitorChannel} from '../assets/js/ws-client.js';
const $=id=>document.getElementById(id);
let close, timer, generation=0, busy=false, queued=false;
function clear(){for(const id of ['command','connected','updated'])$(id).textContent='—';$('history').replaceChildren();$('empty').textContent='';}
async function refresh(id,g){
 if(g!==generation)return;
 if(busy){queued=true;return;}busy=true;
 try{
  const [state,history]=await Promise.all([api.state(id),api.history(id)]);
  if(g!==generation)return;
  $('command').textContent=state.comando??'Sin comando';
  $('connected').textContent=Number(state.conectado)===1?'Conectado (registro)':'Desconectado (registro)';
  $('updated').textContent=state.fecha_actualizacion??'—';
  $('history').replaceChildren(...history.slice(0,10).map(h=>{const tr=document.createElement('tr');for(const v of [h.fecha_hora,h.comando,h.codigo,h.origen]){const td=document.createElement('td');td.textContent=v??'—';tr.append(td);}return tr;}));
  $('empty').textContent=history.length?'':'Sin registros';
  $('notice').textContent='Datos consultados en Amazon RDS mediante FastAPI';
 }catch(e){if(g===generation){clear();$('notice').textContent=e.message;if(e.status===401||e.status===403){close?.();clearInterval(timer);}}}
 finally{busy=false;if(queued){queued=false;const current=$('unit').value;if(current)refresh(current,generation);}}
}
function selectUnit(){
 const g=++generation;close?.();clearInterval(timer);clear();$('socket').textContent='Conectando…';
 const id=$('unit').value;if(!id)return;
 refresh(id,g);
 close=monitorChannel(id,e=>{if(g===generation&&['conexion','historial_actualizado','latido'].includes(e.tipo))refresh(id,g);},s=>{if(g===generation)$('socket').textContent=s;});
 timer=setInterval(()=>refresh(id,g),15000);
}
async function init(){
 try{
  if(location.origin!==API_BASE)throw new Error('Acceso operativo disponible en '+API_BASE);
  const user=await api.me();$('session').textContent=user.nombre+' · '+user.rol;
  const vehicles=await api.vehicles();
  $('unit').replaceChildren(...vehicles.map(v=>new Option(v.nombre+' · '+v.id_vehiculo,v.id_vehiculo)));
  if(!vehicles.length){$('notice').textContent='No hay unidades disponibles';return;}
  const preferred=new URLSearchParams(location.search).get('id');
  if(vehicles.some(v=>String(v.id_vehiculo)===preferred))$('unit').value=preferred;
  $('unit').disabled=false;selectUnit();
 }catch(e){$('notice').textContent=e.message;$('session').textContent='Acceso no disponible';}
}
$('unit').addEventListener('change',selectUnit);
window.addEventListener('pagehide',()=>{generation++;close?.();clearInterval(timer);});
init();

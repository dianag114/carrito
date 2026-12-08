import {api} from './api-client.js';
import {API_BASE} from './config.js';
const $=id=>document.getElementById(id);
const guest=new URLSearchParams(location.search).get('guest')==='1';
async function init(){
 if(location.origin!==API_BASE){$('identity').textContent='Vista estática: la sesión operativa requiere el dominio del servidor.';return;}
 try{const h=await api.health();$('api-status').textContent=h.api==='disponible'?'Disponible':'Sin verificar';$('db-status').textContent=h.rds==='conectado'?'Conexión comprobada por backend':'Sin verificar';}catch{$('api-status').textContent='No disponible';}
 if(!guest){try{const u=await api.me();$('identity').textContent=u.nombre+' · '+u.rol;$('admin').hidden=u.rol!=='ADMINISTRADOR';$('logout').hidden=false;}catch(e){$('identity').textContent='Sesión no disponible: '+e.message;return;}}
 else $('identity').textContent='Invitado · catálogo público, sin control físico';
 try{const c=await api.catalog();const host=$('catalog');host.replaceChildren();for(const m of (Array.isArray(c.modelos)?c.modelos:[])){const p=document.createElement('p');p.textContent=m.nombre+' — '+(m.descripcion??'');host.append(p);}if(!host.childNodes.length)host.textContent='Sin modelos publicados';}catch(e){$('catalog').textContent=e.message;}
}
$('logout').addEventListener('click',async()=>{try{await api.logout();location.assign('./index.html');}catch(e){$('identity').textContent=e.message;}});
init();

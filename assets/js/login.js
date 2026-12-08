import {api} from './api-client.js';
import {API_BASE} from './config.js';
const form=document.querySelector('#login'),message=document.querySelector('#message'),button=form.querySelector('button');
const sameOrigin=location.origin===API_BASE;
if(!sameOrigin){
 for(const input of form.querySelectorAll('input')){input.disabled=true;input.hidden=true;}
 for(const label of form.querySelectorAll('label'))label.hidden=true;
 button.textContent='Ingresar';message.textContent='El acceso de administrador y usuario se realiza en el servidor de la plataforma.';
}
form.addEventListener('submit',async e=>{
 e.preventDefault();
 if(!sameOrigin){location.assign(API_BASE+'/plataforma/');return;}
 button.disabled=true;message.textContent='Verificando sesión…';
 try{const user=await api.login(form.email.value,form.password.value);form.password.value='';if(!['ADMINISTRADOR','USUARIO'].includes(user.rol))throw new Error('Rol no reconocido');location.assign('./dashboard.html');}
 catch(err){message.textContent=err.message;}finally{button.disabled=false;}
});
document.querySelector('#guest').addEventListener('click',()=>location.assign('./dashboard.html?guest=1'));

(async()=>{const host=document.querySelector('#entry-catalog');try{const data=sameOrigin?await api.catalog():await fetch('./public-catalog',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Catálogo no disponible');return r.json();});for(const m of data.modelos){const item=document.createElement('article'),h=document.createElement('h3'),p=document.createElement('p');h.textContent=m.nombre;p.textContent=m.descripcion||'';item.append(h,p);host.append(item);}}catch(e){host.textContent='Catálogo temporalmente no disponible';}})();

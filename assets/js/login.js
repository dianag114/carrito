import {api} from './api-client.js';
import {API_BASE} from './config.js';
const form=document.querySelector('#login'),message=document.querySelector('#message'),button=form.querySelector('button');
const sameOrigin=location.origin===API_BASE;
if(!sameOrigin){message.textContent='El acceso operativo requiere el dominio seguro del servidor. La publicación estática conserva el enlace de acceso.';button.disabled=true;document.querySelector('#secure-access').hidden=false;}
form.addEventListener('submit',async e=>{
 e.preventDefault();if(!sameOrigin)return;
 button.disabled=true;message.textContent='Verificando sesión…';
 try{const user=await api.login(form.email.value,form.password.value);form.password.value='';if(!['ADMINISTRADOR','USUARIO','INVITADO'].includes(user.rol))throw new Error('Rol no reconocido');location.assign('./dashboard.html');}
 catch(err){message.textContent=err.message;}finally{button.disabled=false;}
});
document.querySelector('#guest').addEventListener('click',()=>location.assign('./dashboard.html?guest=1'));

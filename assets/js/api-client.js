import {API_BASE,endpoints} from './config.js';
export async function request(path,{method='GET',body,signal,csrf}={}){
 const url=new URL(path,API_BASE);
 if(url.origin!==API_BASE)throw new Error('Origen inválido');
 const headers={Accept:'application/json'};
 if(body!==undefined)headers['Content-Type']='application/json';
 // El CSRF de órdenes físicas se transmite en el mensaje WSS, no se inventan encabezados REST.
 if(csrf!==undefined)throw new Error('Contrato CSRF REST pendiente de verificar');
 const timeout=AbortSignal.timeout(10000);
 const response=await fetch(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:'include',cache:'no-store',redirect:'error',signal:signal?AbortSignal.any([timeout,signal]):timeout});
 const data=await response.json().catch(()=>null);
 if(!response.ok){const error=new Error(typeof data?.detail==='string'?data.detail:'HTTP '+response.status);error.status=response.status;throw error;}
 if(data===null)throw new Error('Respuesta JSON inválida');
 return data;
}
export const api=Object.freeze({health:()=>request(endpoints.health),me:()=>request(endpoints.me),login:(email,password)=>request(endpoints.login,{method:'POST',body:{email,password}}),logout:()=>request(endpoints.logout,{method:'POST'}),catalog:()=>request(endpoints.catalog)});

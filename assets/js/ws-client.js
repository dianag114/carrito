import {API_BASE,endpoints} from './config.js';

export function controlChannel(id, onStatus = ()=>{}) {
  if(location.origin !== API_BASE) throw new Error('Abre la plataforma en el dominio HTTPS del servidor');
  if(!Number.isSafeInteger(Number(id)) || Number(id)<1) throw new Error('Unidad inválida');
  const socket=new WebSocket(endpoints.control(id));
  const pending=new Map();
  let ready=false;
  const fail=()=>{ready=false;for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('WSS cerrado; resultado no confirmado'));}pending.clear();};
  socket.addEventListener('open',()=>{ready=true;onStatus('Conectado');});
  socket.addEventListener('close',()=>{fail();onStatus('Desconectado');});
  socket.addEventListener('error',()=>onStatus('Error WSS'));
  socket.addEventListener('message',e=>{
    let data;try{data=JSON.parse(e.data);}catch{return;}
    const p=pending.get(data.request_id);if(!p)return;
    pending.delete(data.request_id);clearTimeout(p.timer);
    if(data.tipo==='error')p.reject(new Error(data.detalle));else p.resolve(data);
  });
  function request(message){
    if(!ready || socket.readyState!==WebSocket.OPEN)return Promise.reject(new Error('WSS no disponible'));
    const request_id=crypto.randomUUID();
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(request_id);reject(new Error('Sin respuesta WSS; no repetir automáticamente'));},5000);
      pending.set(request_id,{resolve,reject,timer});
      try{socket.send(JSON.stringify({...message,request_id}));}catch(e){clearTimeout(timer);pending.delete(request_id);reject(e);}
    });
  }
  return {catalog:()=>request({tipo:'catalogo'}),status:id=>request({tipo:'estado',id}),
    order:(command,csrf,key=crypto.randomUUID())=>request({tipo:'orden',id_comando:command,csrf,clave:key}),
    close:()=>{fail();socket.close();},isReady:()=>ready};
}

export function monitorChannel(id,onEvent,onStatus=()=>{}){
  if(location.origin!==API_BASE)throw new Error('Origen no autorizado');
  const socket=new WebSocket(endpoints.monitor(id));
  socket.onopen=()=>onStatus('Conectado');
  socket.onmessage=e=>{try{const data=JSON.parse(e.data);if (data.id_vehiculo == null || Number(data.id_vehiculo) === Number(id)) onEvent(data);}catch{}};
  socket.onerror=()=>onStatus('Error WSS');
  socket.onclose=()=>onStatus('Desconectado');
  return () => {
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    socket.close();
  };
}

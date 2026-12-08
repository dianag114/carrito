import * as THREE from 'three';
import {createTwinModel} from './twin-model.js';
export function mountTwin(host){
 const {root,boom,bucket}=createTwinModel();
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(35,1,.005,5),renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
 renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.shadowMap.enabled=true;
 const light=new THREE.DirectionalLight(0xffffff,3);light.position.set(.2,.35,.25);light.castShadow=true;scene.add(light,new THREE.HemisphereLight(0xc4d5ff,0x514052,2),root);
 const grid=new THREE.GridHelper(.8,32,0x6b4695,0x392d52);scene.add(grid);
 camera.position.set(.24,.16,.25);camera.lookAt(.025,.037,0);host.append(renderer.domElement);
 const initial={boom:boom.rotation.z,bucket:bucket.rotation.z};let command=9,until=0,last=performance.now(),frame;
 const resize=()=>{const w=host.clientWidth,h=host.clientHeight;if(w&&h){renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}};
 const ro=new ResizeObserver(resize);ro.observe(host);resize();
 function tick(t){const dt=Math.min((t-last)/1000,.05);last=t;if(t>until)command=9;
 const clamp=THREE.MathUtils.clamp;
 if(command===1||command===2){const delta=(command===1?1:-1)*dt*.035;root.position.x=clamp(root.position.x+Math.cos(root.rotation.y)*delta,-.22,.22);root.position.z=clamp(root.position.z-Math.sin(root.rotation.y)*delta,-.22,.22);}
 if(command===3||command===4)root.rotation.y+=(command===3?1:-1)*dt*1.4;
 if(command===5||command===6)boom.rotation.z=clamp(boom.rotation.z+(command===5?1:-1)*dt*.75,.25,1.25);
 if(command===7||command===8)bucket.rotation.z=clamp(bucket.rotation.z+(command===7?1:-1)*dt*1.1,-1.5,.5);
 camera.lookAt(root.position.x+.025,.037,root.position.z);renderer.render(scene,camera);frame=requestAnimationFrame(tick);}
 frame=requestAnimationFrame(tick);
 return {move(code,duration=200){command=Number(code);until=performance.now()+Math.min(1000,Math.max(0,duration));},stop(){command=9;until=0;},reset(){command=9;root.position.set(0,0,0);root.rotation.set(0,0,0);boom.rotation.z=initial.boom;bucket.rotation.z=initial.bucket;},dispose(){cancelAnimationFrame(frame);ro.disconnect();renderer.dispose();}};
}

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { createTwinModel } from './twin-model.js';

const rate = { travel: .035, yaw: 1.4, boom: .75, bucket: 1.1, turret: 1.8 };
const targetHeight = .040;

export function mountTwin(host) {
  const { root, turret, boom, stick, bucket } = createTwinModel();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, .003, 3);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.17;
  renderer.domElement.setAttribute('aria-label', 'Excavadora 970 TOP. Arrastra para rotar y desplaza o pellizca para acercar.');
  renderer.domElement.setAttribute('role', 'img');
  host.append(renderer.domElement);

  const key = new THREE.DirectionalLight(0xffe5ce, 3.6);
  const fill = new THREE.DirectionalLight(0x59e7fa, 2.4);
  const rim = new THREE.DirectionalLight(0xd781ff, 2.1);
  key.position.set(.18, .22, .15);
  fill.position.set(-.19, .11, .2);
  rim.position.set(-.1, .16, -.24);
  scene.add(key, fill, rim, new THREE.HemisphereLight(0xdeebff, 0x776681, 1.4), root);
  const grid = new THREE.GridHelper(.37, 28, 0x805ba4, 0x402e58);
  scene.add(grid);

  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.enablePan = false;
  orbit.maxPolarAngle = Math.PI * .49;
  orbit.minDistance = .095;
  orbit.maxDistance = .55;
  const offset = new THREE.Vector3(-.54, .42, .84).normalize();
  const target = new THREE.Vector3();
  let aspect = 1;

  function updateTarget() {
    target.copy(root.position);
    target.y += targetHeight;
    target.x += .026 * Math.cos(root.rotation.y);
    target.z -= .026 * Math.sin(root.rotation.y);
  }

  function resetView() {
    updateTarget();
    orbit.target.copy(target);
    const vertical = .145 / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const distance = Math.max(.195, vertical * .75, .164 / Math.max(aspect, .52));
    camera.position.copy(target).addScaledVector(offset, distance);
    orbit.update();
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    aspect = camera.aspect = width / height;
    camera.updateProjectionMatrix();
    resetView();
  }

  const base = { boom: boom.rotation.z, stick: stick.rotation.z, bucket: bucket.rotation.z };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  let last = performance.now();
  let frame;
  let movement = null;
  const deltaTarget = new THREE.Vector3();
  const clamp = THREE.MathUtils.clamp;

  function tick(time) {
    const end = movement ? Math.min(time, movement.until) : last;
    const dt = Math.max(0, Math.min((end - last) / 1000, .05));
    last = time;
    if (movement && dt) {
      const { code, speed, duration } = movement;
      if (code === 1 || code === 2) {
        const travel = (code === 1 ? 1 : -1) * dt * rate.travel * speed;
        root.position.x = clamp(root.position.x + Math.cos(root.rotation.y) * travel, -.125, .125);
        root.position.z = clamp(root.position.z - Math.sin(root.rotation.y) * travel, -.125, .125);
      }
      if (code === 3 || code === 4) root.rotation.y += (code === 3 ? 1 : -1) * dt * rate.yaw * speed;
      if (code === 5 || code === 6) boom.rotation.z = clamp(boom.rotation.z + (code === 5 ? 1 : -1) * dt * rate.boom, .43, 1.14);
      if (code === 7 || code === 8) bucket.rotation.z = clamp(bucket.rotation.z + (code === 7 ? 1 : -1) * dt * rate.bucket, -1.45, .38);
      if (code === 10 || code === 11) turret.rotation.y += (code === 10 ? 1 : -1) * dt * rate.turret;
      if (code >= 12 && code <= 14) {
        const angle = code === 14 ? Math.PI * 2 : code === 12 ? Math.PI / 2 : -Math.PI / 2;
        root.rotation.y += angle * dt * 1000 / duration;
      }
      if (code === 15 || code === 16) {
        const direction = code === 15 ? -1 : 1;
        stick.rotation.z = clamp(stick.rotation.z + direction * dt * .8, -1.9, -1.12);
        bucket.rotation.z = clamp(bucket.rotation.z + direction * dt * rate.bucket, -1.45, .38);
      }
    }
    if (movement && time >= movement.until) movement = null;
    updateTarget();
    deltaTarget.subVectors(target, orbit.target);
    camera.position.add(deltaTarget);
    orbit.target.copy(target);
    orbit.update();
    renderer.render(scene, camera);
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);

  return {
    move(code, duration = 400, speed = 1) {
      const now = performance.now();
      movement = code === 9 ? null : { code, speed, duration, until: now + duration };
      last = now;
    },
    stop() { movement = null; },
    resetView,
    resetPose() {
      movement = null;
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      turret.rotation.y = 0;
      boom.rotation.z = base.boom;
      stick.rotation.z = base.stick;
      bucket.rotation.z = base.bucket;
      resetView();
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      orbit.dispose();
      const materials = new Set();
      scene.traverse(object => {
        object.geometry?.dispose();
        if (object.material) materials.add(object.material);
      });
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

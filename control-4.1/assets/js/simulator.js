const initialPose = { x: 260, y: 114, heading: 0, turret: 0, reach: 0, bucket: 0 };
const fullTurn = 2 * Math.PI;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const motionDuration = {
  forward: 410, reverse: 410, tracksLeft: 410, tracksRight: 410,
  turretLeft: 440, turretRight: 440, turnLeft90: 640, turnRight90: 640, spin360: 1030,
  dig: 610, unload: 610,
};

export function motionTarget(pose, command) {
  switch (command) {
    case 'turnLeft90': return { heading: pose.heading - Math.PI / 2 };
    case 'turnRight90': return { heading: pose.heading + Math.PI / 2 };
    case 'spin360': return { heading: pose.heading + fullTurn };
    case 'dig': return { reach: 13, bucket: .85 };
    case 'unload': return { reach: -13, bucket: -.85 };
    default: return null;
  }
}

export function advancePose(pose, command, seconds, speed) {
  const distance = 145 * seconds * speed;
  const turn = 2.7 * seconds * speed;
  switch (command) {
    case 'forward':
    case 'reverse': {
      const step = command === 'forward' ? distance : -distance;
      pose.x = clamp(pose.x + Math.sin(pose.heading) * step, 42, 478);
      pose.y = clamp(pose.y - Math.cos(pose.heading) * step, 42, 180);
      break;
    }
    case 'tracksLeft': pose.heading = (pose.heading - turn) % fullTurn; break;
    case 'tracksRight': pose.heading = (pose.heading + turn) % fullTurn; break;
    case 'turretLeft': pose.turret = (pose.turret - turn) % fullTurn; break;
    case 'turretRight': pose.turret = (pose.turret + turn) % fullTurn; break;
  }
}

export function createSimulator(canvas) {
  const ctx = canvas.getContext('2d');
  let pose = { ...initialPose };
  let frame = null;
  let lights = false;
  let power = true;

  function block(x, y, w, h, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  }

  function line(x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function draw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.heading);

    for (const x of [-32, 17]) {
      block(x, -37, 15, 74, 6, '#41345c');
      for (let y = -29; y <= 30; y += 9) line(x + 3, y, x + 12, y, '#ad8ddd', 2);
      if (lights && power) {
        ctx.shadowColor = '#c2fb70';
        ctx.shadowBlur = 16;
        block(x + 3, -38, 9, 7, 2, '#edffc0');
        ctx.shadowBlur = 0;
      }
    }
    block(-17, -29, 34, 58, 7, '#7460ab');
    ctx.rotate(pose.turret);
    block(-20, -23, 40, 46, 7, '#ff9bd7');
    block(-18, -21, 36, 42, 6, '#9236c8');
    block(-15, -15, 15, 21, 5, '#49e7dc');
    block(4, 10, 10, 7, 3, power ? '#c2fb70' : '#513269');

    const wrist = -60 - pose.reach;
    line(7, -8, 7, wrist, '#3c215b', 13);
    line(7, -13, 7, wrist, '#d699ff', 8);
    ctx.translate(7, wrist);
    ctx.rotate(pose.bucket);
    block(-11, -13, 22, 14, 4, '#ff74cb');
    for (const x of [-7, 0, 7]) line(x, -9, x, -16, '#ffc3e8', 2);
    ctx.restore();
  }

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  function run(command, { duration, speed }) {
    stop();
    const target = motionTarget(pose, command);
    const start = { ...pose };
    const started = performance.now();
    let previous = started;

    function animate(time) {
      const elapsed = time - started;
      if (target) {
        const progress = clamp(elapsed / Math.max(1, duration - 35), 0, 1);
        const eased = progress * (2 - progress);
        for (const [key, value] of Object.entries(target)) pose[key] = start[key] + (value - start[key]) * eased;
      } else {
        advancePose(pose, command, (time - previous) / 1000, speed);
      }
      previous = time;
      draw();
      frame = !duration || elapsed < duration - 35 ? requestAnimationFrame(animate) : null;
    }

    frame = requestAnimationFrame(animate);
  }

  draw();
  return {
    run, stop,
    reset() {
      stop();
      pose = { ...initialPose };
      draw();
    },
    setAccessories(values) {
      lights = values.light;
      power = values.power;
      draw();
    },
  };
}

export function createMusic() {
  let context;
  let interval;
  let notes = [];

  function play() {
    const now = context.currentTime;
    notes = [392, 523, 659, 523, 440, 587, 698, 587].map((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = now + index * .18;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(.07, start + .025);
      gain.gain.exponentialRampToValueAtTime(.0001, start + .16);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + .17);
      return oscillator;
    });
  }

  return {
    start() {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return false;
      context ??= new Audio();
      context.resume().catch(() => {});
      play();
      interval = setInterval(play, 1500);
      return true;
    },
    stop() {
      clearInterval(interval);
      for (const note of notes) note.disconnect();
      notes = [];
    },
  };
}

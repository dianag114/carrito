export function createController({ apply, halt, onCommand, onDemo }) {
  let active = null;
  let timer;
  let demo = null;

  function clearMotion() {
    clearTimeout(timer);
    active = null;
    halt();
  }

  function finishDemo(status) {
    demo = null;
    onDemo(status);
  }

  function stop() {
    clearMotion();
    if (demo) finishDemo('cancelled');
    onCommand('stop');
  }

  function run(command, options = {}) {
    if (demo || active === command) return false;
    clearMotion();
    if (apply(command, options) === false) return false;
    onCommand(command);

    if (options.hold || options.duration) {
      active = command;
      if (!options.hold) timer = setTimeout(clearMotion, options.duration);
    }
    return true;
  }

  function startDemo(sequence) {
    if (demo) return false;
    clearMotion();
    demo = sequence;
    onDemo('started', sequence);
    let index = 0;

    function next() {
      clearMotion();
      const step = sequence.steps[index++];
      if (!step) {
        onCommand('stop');
        finishDemo('completed');
        return;
      }
      const [command, duration] = step;
      active = command;
      apply(command, { duration });
      onCommand(command);
      onDemo('step', sequence, index);
      timer = setTimeout(next, duration);
    }

    next();
    return true;
  }

  return {
    run,
    stop,
    startDemo,
    isDemoRunning: () => Boolean(demo),
  };
}

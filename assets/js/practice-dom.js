export function practiceDOM(root, bridge) {
  const nativeDocument = globalThis.document;
  const nativeWindow = globalThis.window;
  const register = (target, type, listener, options) => {
    target.addEventListener(type, event => {
      if (!bridge || bridge.active()) listener(event);
    }, options);
  };
  const document = {
    getElementById: id => root.getElementById(id),
    querySelector: selector => root.querySelector(selector),
    querySelectorAll: selector => root.querySelectorAll(selector),
    createElement: tag => nativeDocument.createElement(tag),
    get hidden() { return nativeDocument.hidden; },
    addEventListener: (...args) => register(nativeDocument, ...args),
  };
  const window = new Proxy(nativeWindow, {
    get(target, key) {
      if (key === 'addEventListener') return (...args) => register(target, ...args);
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' && !/^[A-Z]/.test(String(key)) ? value.bind(target) : value;
    },
  });
  const icons = () => nativeWindow.lucide?.createIcons({ root, attrs: { 'aria-hidden': 'true' } });
  return { document, window, icons };
}

const paths = {
  manual: 'control-4.1',
  vision: 'practica-5.1',
  sensor: 'practica-5.2',
  voice: 'practica-5.3',
};

const simulator = {
  manual: '.sim-board',
  vision: '[aria-labelledby="simulator-title"]',
  sensor: '.simulator',
};

const duplicateStatus = {
  manual: '.status-strip',
  vision: '.services, .hero-tags .purple, .send-setting',
  sensor: '.system-strip > div:not(:first-child)',
  voice: '.services, .hero-tags .hardware',
};

async function read(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('No se pudo cargar ' + url.pathname);
  return response.text();
}

function scopedCss(css, url) {
  return css
    .replace(/url\(\s*(['"]?)(\.\.?\/[^)'"]+)\1\s*\)/g, (_, quote, path) => 'url("' + new URL(path, url).href + '")')
    .replace(/:root\b/g, '.practice-page')
    .replace(/^html\s*\{[^}]*\}/gm, '')
    .replace(/^body(?=\s*\{)/gm, '.practice-page')
    .replace(/@media\s*(\(\s*(?:min|max)-width\s*:[^)]+\))/g, '@container $1')
    .concat('\n:host { display:block; container-type:inline-size; } .practice-page { min-width:0; min-height:0; } [id] { scroll-margin-top:var(--practice-scroll-offset, 0px); } [hidden] { display:none !important; }');
}

export async function mountPractice(method, element, bridge) {
  const base = new URL('../../' + paths[method] + '/', import.meta.url);
  const cssUrl = new URL('assets/css/styles.css', base);
  const [html, css, { mount }] = await Promise.all([
    read(new URL('index.html', base)),
    read(cssUrl),
    import(new URL('assets/js/app.js?embedded', base)),
  ]);
  const source = new DOMParser().parseFromString(html, 'text/html');
  for (const script of source.body.querySelectorAll('script')) script.remove();
  for (const image of source.body.querySelectorAll('[src]')) {
    image.setAttribute('src', new URL(image.getAttribute('src'), base).href);
  }

  // The original markup stays in its own shadow tree. FastAPI and the
  // digital twin are shared through the bridge.
  const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
  const bootstrap = document.createElement('link');
  bootstrap.rel = 'stylesheet';
  bootstrap.href = new URL('assets/css/bootstrap.min.css', base).href;
  const style = document.createElement('style');
  style.textContent = scopedCss(css, cssUrl);
  const page = document.createElement('div');
  page.className = 'practice-page';
  page.dataset.bsTheme = 'dark';
  page.append(...source.body.childNodes);
  if (simulator[method]) page.querySelector(simulator[method]).hidden = true;
  for (const status of page.querySelectorAll(duplicateStatus[method])) status.hidden = true;
  if (method === 'manual') {
    page.querySelector('#machine-title').textContent = 'Funciones del mando';
    page.querySelector('#machine-title + button').hidden = true;
    page.querySelector('#machine-title').closest('.panel').querySelector('.minor').hidden = true;
    style.textContent += '\n.joystick-panel { align-self:start; }';
    page.querySelector('#demo-context').textContent = 'Secuencias locales. Los giros programados, la torreta, la música y las luces son de simulación.';
  }
  if (method === 'vision') {
    const connection = page.querySelector('#connect-wss');
    connection.textContent = 'Ver unidad y estado';
    connection.disabled = false;
  }
  if (method === 'sensor') {
    style.textContent += '\n.system-strip { grid-template-columns: 1fr; }';
    const details = page.querySelector('.connection-details');
    details.querySelector('summary').textContent = 'Ver conexión compartida';
    for (const child of details.children) if (child.tagName !== 'SUMMARY') child.hidden = true;
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'button secondary';
    link.textContent = 'Ver unidad y estado';
    link.onclick = bridge.settings;
    details.append(link);
    page.querySelector('#connection-title + p').textContent = 'La unidad y la conexión se gestionan desde el tablero.';
  }
  root.replaceChildren(bootstrap, style, page);
  page.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const target = root.getElementById(link.getAttribute('href').slice(1));
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ block: 'start' });
  });
  return mount(root, bridge);
}

import { api, request } from './api-client.js';

const $ = id => document.getElementById(id);
const pathFor = (plural, id) => '/api/' + plural + '/' + encodeURIComponent(id);

function button(label, action) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.onclick = action;
  return element;
}

function labelInput(label, name, value, type = 'text') {
  const wrapper = document.createElement('label');
  const input = document.createElement('input');
  input.name = name;
  input.type = type;
  input.required = true;
  input.value = value ?? '';
  wrapper.append(label, input);
  return wrapper;
}

export function mountResources({ selected, user, refresh }) {
  const demoHost = $('user-demos');
  let loaded = 0;
  const write = (path, method, body) => {
    const csrf = user()?.csrf;
    if (!csrf) throw new Error('La sesión no incluye protección CSRF. Vuelve a iniciar sesión.');
    return request(path, { method, body, csrf });
  };

  async function action(target, operation, done) {
    target.textContent = 'Guardando…';
    try {
      await operation();
      target.textContent = 'Cambios guardados.';
      if (done) await done();
    } catch (error) {
      target.textContent = error.message;
    }
  }

  function submitForm(form, handler) {
    form.onsubmit = async event => {
      event.preventDefault();
      const submit = form.querySelector('[type=submit]');
      if (submit.disabled) return;
      submit.disabled = true;
      try { await handler(Object.fromEntries(new FormData(form))); }
      finally { submit.disabled = false; }
    };
  }

  function createForm(fields, callback) {
    const form = document.createElement('form');
    form.className = 'resource-form';
    const save = document.createElement('button');
    save.type = 'submit';
    save.textContent = 'Guardar';
    form.append(...fields, save);
    submitForm(form, callback);
    return form;
  }

  async function showMovements(host, demo, unit, generation) {
    const demoPath = pathFor('demos', demo.id_demo);
    try {
      const [commands, movements] = await Promise.all([
        api.commands(unit.id_vehiculo), request(demoPath + '/movimientos'),
      ]);
      if (generation !== loaded) return;
      const list = document.createElement('ol');
      for (const movement of movements) {
        const item = document.createElement('li');
        const command = commands.find(entry => Number(entry.id_comando) === Number(movement.id_comando));
        item.textContent = (movement.comando ?? command?.nombre ?? movement.id_comando) + ' · ' + movement.duracion_ms + ' ms ';
        item.append(button('Quitar', () => {
          if (!confirm('¿Quitar este movimiento de la demostración?')) return;
          void action($('demo-result'), () => write(pathFor('movimientos-demo', movement.id_demo_movimiento), 'DELETE'),
            () => showMovements(host, demo, unit, generation));
        }));
        list.append(item);
      }
      const options = document.createElement('select');
      options.name = 'id_comando';
      options.setAttribute('aria-label', 'Comando');
      options.required = true;
      for (const command of commands.filter(item => Number(item.activo) === 1)) {
        options.add(new Option(command.nombre ?? command.codigo, command.id_comando));
      }
      const fields = [
        options, labelInput('Orden', 'orden', (movements.at(-1)?.orden ?? 0) + 1, 'number'),
        labelInput('Duración (ms)', 'duracion_ms', 500, 'number'),
        labelInput('Pausa (ms)', 'pausa_ms', 300, 'number'),
      ];
      for (const field of fields.slice(1)) field.querySelector('input').min = '0';
      const form = createForm(fields, values => action($('demo-result'), () =>
        write(demoPath + '/movimientos', 'POST', Object.fromEntries(
          Object.entries(values).map(([key, value]) => [key, Number(value)]))),
      () => showMovements(host, demo, unit, generation)));
      form.querySelector('[type=submit]').textContent = 'Añadir movimiento';
      host.replaceChildren(list, form);
    } catch (error) {
      if (generation === loaded) host.textContent = error.message;
    }
  }

  async function demos() {
    const generation = ++loaded;
    const unit = selected();
    if (!unit || !user()) return;
    $('demo-form').hidden = false;
    $('unit-result').textContent = '';
    const form = $('unit-form');
    for (const key of ['nombre', 'modelo', 'descripcion', 'microcontrolador']) form.elements[key].value = unit[key] ?? '';
    demoHost.textContent = 'Consultando demostraciones…';
    try {
      const records = await request(pathFor('vehiculos', unit.id_vehiculo) + '/demos');
      if (generation !== loaded) return;
      demoHost.replaceChildren();
      if (!records.length) demoHost.textContent = 'Esta unidad aún no tiene demostraciones.';
      for (const demo of records) {
        if (demo.id_demo == null) continue;
        const article = document.createElement('article');
        const title = document.createElement('h3');
        title.textContent = demo.nombre;
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = 'Editar demostración y movimientos';
        const movements = document.createElement('div');
        details.append(summary, createForm([
          labelInput('Nombre', 'nombre', demo.nombre),
          labelInput('Descripción', 'descripcion', demo.descripcion),
        ], values => action($('demo-result'), () => write(pathFor('demos', demo.id_demo), 'PUT', values), demos)),
        movements, button('Eliminar demostración', () => {
          if (!confirm('¿Eliminar esta demostración?')) return;
          void action($('demo-result'), () => write(pathFor('demos', demo.id_demo), 'DELETE'), demos);
        }));
        details.addEventListener('toggle', () => {
          if (details.open && !movements.childNodes.length) void showMovements(movements, demo, unit, generation);
        });
        article.append(title, details);
        demoHost.append(article);
      }
    } catch (error) {
      if (generation === loaded) demoHost.textContent = error.message;
    }
  }

  submitForm($('unit-form'), async values => {
    if (user()?.rol !== 'ADMINISTRADOR' || !selected()) return;
    await action($('unit-result'), () => write(pathFor('vehiculos', selected().id_vehiculo), 'PUT', values), refresh);
  });

  submitForm($('demo-form'), async values => {
    if (!user() || !selected()) return;
    const form = $('demo-form');
    await action($('demo-result'), () => write('/api/demos', 'POST', {
      ...values, id_vehiculo: Number(selected().id_vehiculo),
    }), async () => {
      form.reset();
      await demos();
    });
  });

  return { demos };
}

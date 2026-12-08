import { api } from './api-client.js';
import { API_BASE } from './config.js';

const form = document.getElementById('login');
const message = document.getElementById('message');
const submit = document.getElementById('submit');
const credentials = document.getElementById('credentials');
const operationOrigin = location.origin === API_BASE;
credentials.hidden = credentials.disabled = !operationOrigin;

function showError(text) {
  message.textContent = text;
  message.hidden = false;
}

if (new URLSearchParams(location.search).get('sesion') === 'expirada') {
  showError('Tu sesión terminó. Inicia sesión de nuevo.');
}

async function openOperationSite() {
  const response = await fetch('/acceso-disponible', {
    method: 'HEAD', credentials: 'omit', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Acceso temporalmente no disponible');
  location.assign(new URL('/plataforma/', API_BASE).href);
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = true;
  message.hidden = true;
  try {
    if (!operationOrigin) {
      await openOperationSite();
      return;
    }
    await api.login(form.email.value.trim(), form.password.value);
    const user = await api.me();
    if (!['ADMINISTRADOR', 'USUARIO'].includes(user.rol)) {
      await api.logout().catch(() => {});
      showError('La cuenta no tiene acceso a la plataforma.');
      return;
    }
    location.assign('./dashboard.html');
  } catch (error) {
    showError(error.status === 401 ? 'No se pudo iniciar sesión. Verifica tus credenciales.' :
      error.status === 403 ? 'El servidor rechazó el inicio de sesión.' :
      error.status === 429 ? 'Demasiados intentos. Espera un momento antes de volver a ingresar.' :
      'El acceso con cuenta no está disponible por el momento.');
  } finally {
    form.password.value = '';
    submit.disabled = false;
  }
});

submit.disabled = false;
document.getElementById('guest').onclick = () => location.assign('./dashboard.html?guest=1');

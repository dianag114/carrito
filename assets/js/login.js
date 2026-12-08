import { api } from './api-client.js';

const form = document.getElementById('login');
const message = document.getElementById('message');
const submit = document.getElementById('submit');
if (new URLSearchParams(location.search).get('sesion') === 'expirada') {
  message.textContent = 'Tu sesión terminó. Inicia sesión de nuevo.';
  message.hidden = false;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = true;
  message.hidden = true;
  try {
    await api.login(form.email.value.trim(), form.password.value);
    const user = await api.me();
    if (!['ADMINISTRADOR', 'USUARIO'].includes(user.rol)) throw new Error('Rol sin acceso a la plataforma.');
    location.assign('./dashboard.html');
  } catch (error) {
    message.textContent = error.status === 401 ? 'No se pudo iniciar sesión. Verifica tus credenciales.' :
      error.status === 403 ? 'El servidor rechazó el inicio de sesión.' :
      'No se pudo establecer una sesión con el servidor.';
    message.hidden = false;
  } finally {
    form.password.value = '';
    submit.disabled = false;
  }
});

document.getElementById('guest').onclick = () => location.assign('./dashboard.html?guest=1');

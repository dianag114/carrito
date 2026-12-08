#!/usr/bin/env bash
# En EC2: sudo bash deploy/plataforma-ec2.sh [revision-git]
set -Eeuo pipefail

host=vehiculoo-iot.duckdns.org
storage=/var/www/vehiculo-iot-frontend
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)

if [[ $EUID != 0 || $# -gt 1 ]]; then
  printf 'Uso en EC2: sudo bash deploy/plataforma-ec2.sh [revision-git]\n' >&2
  exit 2
fi
for tool in curl flock git nginx python3; do
  command -v "$tool" >/dev/null || { printf 'Falta %s en EC2.\n' "$tool" >&2; exit 2; }
done

umask 077
scratch=$(mktemp -d)
vhost=''
config_pending=''
config_changed=0
link_changed=0
reload_requested=0
previous_release=''
stage=''
link_pending=''

cleanup() {
  local status=$?
  trap - EXIT
  set +e
  if ((status != 0)); then
    if ((link_changed)); then
      if [[ -n $previous_release ]]; then
        ln -s -- "$previous_release" "$link_pending" &&
          mv -Tf -- "$link_pending" "$storage/plataforma" ||
          printf 'No se pudo restaurar la versión anterior.\n' >&2
      else
        rm -f -- "$storage/plataforma"
      fi
    fi
    if ((config_changed)); then
      cp -a -- "$scratch/vhost-original" "$config_pending" &&
        mv -Tf -- "$config_pending" "$vhost" ||
        printf 'No se pudo restaurar la configuración de Nginx.\n' >&2
    fi
    if ((reload_requested)); then
      nginx -t && nginx -s reload || printf 'Comprueba la recarga de Nginx.\n' >&2
    fi
  fi
  [[ -z $stage ]] || rm -rf -- "$stage"
  [[ -z $config_pending ]] || rm -f -- "$config_pending"
  [[ -z $link_pending ]] || rm -f -- "$link_pending"
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Publica exclusivamente archivos de una revisión Git, sin leer el árbol de trabajo.
git_cmd=(git -C "$repo")
if [[ -n ${SUDO_USER:-} && $SUDO_USER != root ]]; then
  git_cmd=(runuser -u "$SUDO_USER" -- git -C "$repo")
fi
revision=$("${git_cmd[@]}" rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")

install -d -m 0755 -- "$storage" "$storage/releases"
exec 9>"$storage/.deploy.lock"
flock 9

local_https() {
  curl --noproxy '*' --resolve "$host:443:127.0.0.1" --max-time 8 --silent --show-error "$@"
}
local_https --fail "https://$host/health" -o "$scratch/health"
local_https --fail "https://$host/api/catalogo" -o "$scratch/catalogo"
nginx -T >"$scratch/nginx.conf"

# Encuentra el servidor TLS activo por server_name y modifica solo ese bloque.
python3 - "$scratch/nginx.conf" "$host" "$storage" "$scratch" <<'PYTHON'
import pathlib
import re
import sys

expanded, host, storage, scratch = sys.argv[1:]
scratch = pathlib.Path(scratch)
comment = r'#[^\n]*'
quoted = r'''"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*' '''.strip()
word = r'(?:\\.|\$\{[^}]+\}|[^\s{};#"\'\\])+'
tokens = re.compile(r'(?P<comment>' + comment + r')|' + quoted + r'|[{};]|' + word)
paths = re.findall(r'^# configuration file (/.+):\s*$', pathlib.Path(expanded).read_text(), re.M)
candidates = []

for path in dict.fromkeys(pathlib.Path(path).resolve() for path in paths):
    source = path.read_text()
    stack = []
    directive = []
    for match in tokens.finditer(source):
        if match.lastgroup == 'comment':
            continue
        value = match.group()
        if value == '{':
            stack.append((directive, match.end(), []))
            directive = []
        elif value == ';':
            if stack:
                stack[-1][2].append(directive)
            directive = []
        elif value == '}':
            header, start, directives = stack.pop()
            if stack:
                stack[-1][2].append(header)
            if header == ['server']:
                names = [name.strip('\'"') for d in directives if d[:1] == ['server_name'] for name in d[1:]]
                tls = any(d[:1] == ['listen'] and 'ssl' in d[1:] for d in directives)
                if host in names and tls:
                    candidates.append((path, source, start, match.start(), directives))
            directive = []
        else:
            directive.append(value)

if len(candidates) != 1:
    sys.exit(f'Se esperaba un servidor TLS activo para {host}; se encontraron {len(candidates)}.')
path, source, start, end, directives = candidates[0]
begin_marker = '    # BEGIN vehiculo-iot frontend'
end_marker = '    # END vehiculo-iot frontend'
nginx_block = '''    # BEGIN vehiculo-iot frontend
    location = /plataforma { return 308 /plataforma/; }
    location ^~ /plataforma/ {
        root STORAGE_ROOT;
        index index.html;
        autoindex off;
        expires epoch;
        try_files $uri $uri/ =404;
        default_type application/octet-stream;
        types {
            text/html html;
            text/css css;
            application/javascript js mjs;
            application/json json;
            application/wasm wasm;
            image/x-icon ico;
            image/png png;
            image/svg+xml svg;
            image/webp webp;
            font/woff2 woff2;
        }
    }
    # END vehiculo-iot frontend
'''.replace('STORAGE_ROOT', storage)
body = source[start:end]
if begin_marker in body and end_marker in body:
    if body.count(begin_marker) != 1 or body.count(end_marker) != 1:
        sys.exit('Hay más de un bloque administrado para /plataforma/.')
    first = start + body.index(begin_marker)
    last = start + body.index(end_marker) + len(end_marker)
    if source[last:last + 1] == '\n':
        last += 1
    updated = source[:first] + nginx_block + source[last:]
else:
    if begin_marker in body or end_marker in body or any(
        d[:1] == ['location'] and d[-1].strip('\'"') in {'/plataforma', '/plataforma/'}
        for d in directives
    ):
        sys.exit('Ya existe una configuración de /plataforma/ que este script no administra.')
    updated = source[:end] + '\n' + nginx_block + source[end:]

(scratch / 'vhost-path').write_text(str(path))
(scratch / 'vhost-new').write_text(updated)
PYTHON
vhost=$(cat -- "$scratch/vhost-path")

if [[ -L $storage/plataforma ]]; then
  previous_release=$(readlink -- "$storage/plataforma")
  [[ $previous_release == releases/* ]] || { printf 'Enlace /plataforma ajeno al despliegue.\n' >&2; exit 2; }
elif [[ -e $storage/plataforma ]]; then
  printf 'Ya existe un directorio /plataforma ajeno al despliegue.\n' >&2
  exit 2
fi

release="releases/$revision"
if [[ ! -d $storage/$release ]]; then
  stage=$(mktemp -d "$storage/releases/.stage.XXXXXXXX")
  "${git_cmd[@]}" archive "$revision" -- index.html dashboard.html assets control-4.1/index.html \
    control-4.1/assets monitoreo-4.2/index.html monitoreo-4.2/monitor.js \
    practica-5.1/index.html practica-5.1/assets \
    practica-5.2/index.html practica-5.2/assets practica-5.3/index.html practica-5.3/assets |
    tar -xf - -C "$stage" --no-same-owner --no-same-permissions
  if [[ -n $(find "$stage" ! -type d ! -type f -print -quit) ]]; then
    printf 'La revisión contiene recursos que no son archivos estáticos regulares.\n' >&2
    exit 2
  fi
  find "$stage" -type d -exec chmod 0755 {} +
  find "$stage" -type f -exec chmod 0644 {} +
  mv -T -- "$stage" "$storage/$release"
  stage=''
fi

if ! cmp -s -- "$vhost" "$scratch/vhost-new"; then
  cp -a -- "$vhost" "$scratch/vhost-original"
  config_pending=$(mktemp "$(dirname -- "$vhost")/.plataforma.XXXXXXXX")
  cp -a -- "$vhost" "$config_pending"
  cat "$scratch/vhost-new" >"$config_pending"
  mv -Tf -- "$config_pending" "$vhost"
  config_changed=1
  nginx -t
fi

if [[ $previous_release != "$release" ]]; then
  link_pending=$(mktemp "$storage/.plataforma.XXXXXXXX")
  rm -- "$link_pending"
  ln -s -- "$release" "$link_pending"
  mv -Tf -- "$link_pending" "$storage/plataforma"
  link_changed=1
fi
if ((config_changed)); then
  reload_requested=1
  nginx -s reload
fi

ready=0
for attempt in {1..10}; do
  if local_https --fail "https://$host/plataforma/" -o "$scratch/index" &&
    cmp -s -- "$storage/$release/index.html" "$scratch/index"; then
    ready=1
    break
  fi
  sleep 1
done
((ready))
local_https --fail "https://$host/plataforma/dashboard.html" -o "$scratch/dashboard"
cmp -- "$storage/$release/dashboard.html" "$scratch/dashboard"
module_type=$(local_https --head --fail -o /dev/null -w '%{content_type}' \
  "https://$host/plataforma/practica-5.1/assets/vendor/mediapipe/vision_bundle.mjs")
[[ $module_type == application/javascript* ]]
wasm_type=$(local_https --head --fail -o /dev/null -w '%{content_type}' \
  "https://$host/plataforma/practica-5.1/assets/vendor/mediapipe/wasm/vision_wasm_internal.wasm")
[[ $wasm_type == application/wasm* ]]
local_https --fail "https://$host/health" -o "$scratch/health-current"
local_https --fail "https://$host/api/catalogo" -o /dev/null
[[ $(local_https -o /dev/null -w '%{http_code}' "https://$host/api/me") == 401 ]]
printf 'Versión %s publicada en https://%s/plataforma/\n' "$revision" "$host"

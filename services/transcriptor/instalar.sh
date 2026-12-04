#!/usr/bin/env bash
# Instala (o actualiza) el transcriptor de audios de Martino en el VPS. No toca otros sitios.
# Uso, desde la carpeta del proyecto:  bash services/transcriptor/instalar.sh
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
API_ENV="$RAIZ/apps/api/.env"
MODELO="${WHISPER_MODELO:-small}"
cd "$AQUI"

echo "→ Revisando Python"
command -v python3 >/dev/null || { echo "✗ Falta python3"; exit 1; }
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' || { echo "✗ Hace falta Python 3.10 o más nuevo (hay $(python3 --version))"; exit 1; }

if [ ! -x .venv/bin/python ]; then
  echo "→ Creando el entorno de Python (.venv)"
  if ! python3 -m venv .venv; then
    rm -rf .venv
    echo "✗ No se pudo crear el entorno. En Ubuntu/Debian instalá el paquete y volvé a correr este script:"
    echo "    apt install -y python3-venv"
    exit 1
  fi
fi

echo "→ Instalando faster-whisper (la primera vez tarda unos minutos)"
.venv/bin/pip install -q --upgrade pip
.venv/bin/pip install -q -r requirements.txt

if [ ! -f "modelos/$MODELO/model.bin" ]; then
  echo "→ Bajando el modelo Whisper «$MODELO» (unos 500 MB)"
  mkdir -p modelos
  .venv/bin/python -c "from faster_whisper import download_model; download_model('$MODELO', output_dir='modelos/$MODELO')"
fi

if [ ! -f .env ]; then
  echo "→ Generando la clave entre la API y el transcriptor"
  TOKEN="$(python3 -c 'import secrets; print(secrets.token_hex(24))')"
  umask 077
  printf 'TRANSCRIPTOR_TOKEN=%s\nTRANSCRIPTOR_PUERTO=4021\nWHISPER_MODELO=%s\nWHISPER_HILOS=2\n' "$TOKEN" "$MODELO" > .env
fi
TOKEN="$(grep '^TRANSCRIPTOR_TOKEN=' .env | cut -d= -f2-)"
PUERTO="$(grep '^TRANSCRIPTOR_PUERTO=' .env | cut -d= -f2-)"

echo "→ Avisándole a la API dónde está el transcriptor"
touch "$API_ENV"
if grep -q '^TRANSCRIPTOR_URL=' "$API_ENV"; then
  sed -i "s#^TRANSCRIPTOR_URL=.*#TRANSCRIPTOR_URL=http://127.0.0.1:$PUERTO#" "$API_ENV"
else
  printf '\nTRANSCRIPTOR_URL=http://127.0.0.1:%s\n' "$PUERTO" >> "$API_ENV"
fi
if grep -q '^TRANSCRIPTOR_TOKEN=' "$API_ENV"; then
  sed -i "s#^TRANSCRIPTOR_TOKEN=.*#TRANSCRIPTOR_TOKEN=$TOKEN#" "$API_ENV"
else
  printf 'TRANSCRIPTOR_TOKEN=%s\n' "$TOKEN" >> "$API_ENV"
fi

echo "→ Arrancando el transcriptor (sólo el de Martino)"
if pm2 describe martino-transcriptor >/dev/null 2>&1; then
  pm2 restart martino-transcriptor --update-env
else
  pm2 start ecosystem.config.cjs
fi
pm2 save
pm2 restart martino-api --update-env

echo "→ Esperando a que cargue el modelo"
for i in $(seq 1 60); do
  if curl -fs "http://127.0.0.1:$PUERTO/salud" >/dev/null 2>&1; then
    echo "✓ Listo: $(curl -fs "http://127.0.0.1:$PUERTO/salud")"
    exit 0
  fi
  sleep 2
done
echo "✗ No respondió. Mirá: pm2 logs martino-transcriptor --lines 50"
exit 1

"""
Transcriptor de audios de Martino Gráfica: Whisper (faster-whisper) corriendo en el mismo servidor.

Sólo escucha en 127.0.0.1: lo usa la API de Martino, nunca se publica en Nginx.

  POST /transcribir?idioma=es   cuerpo = el archivo de audio tal cual (ogg, mp3, m4a, wav…)
                                encabezado Authorization: Bearer <TRANSCRIPTOR_TOKEN>
                                → {"text": "...", "duracion": 16.7, "segundos": 3.8}
  GET  /salud                   → {"ok": true, "modelo": "small", ...}

Variables (archivo .env de esta carpeta, lo crea instalar.sh):
  TRANSCRIPTOR_TOKEN   clave que tiene que mandar la API (obligatoria)
  TRANSCRIPTOR_PUERTO  puerto local (4021)
  WHISPER_MODELO       carpeta del modelo o nombre (small)
  WHISPER_HILOS        núcleos que puede usar al transcribir (2)
"""
import hmac
import json
import logging
import os
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

AQUI = os.path.dirname(os.path.abspath(__file__))
MAX_BYTES = 25 * 1024 * 1024
# Vocabulario del rubro: ayuda a que Whisper escriba bien las palabras del taller
CONTEXTO = (
    "Mensaje de un cliente a un taller de cartelería y gráfica en Villa Gesell, Argentina: "
    "calcos, ploteo, vinilo, lona, cartel, letras corpóreas, remeras, tarjetas, cubre patente, seña, transferencia."
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("transcriptor")


def leer_env(ruta):
    """Carga un .env simple (CLAVE=valor) sin pisar lo que ya venga del entorno"""
    if not os.path.exists(ruta):
        return
    with open(ruta, encoding="utf-8") as f:
        for linea in f:
            linea = linea.strip()
            if not linea or linea.startswith("#") or "=" not in linea:
                continue
            k, v = linea.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


leer_env(os.path.join(AQUI, ".env"))
TOKEN = os.environ.get("TRANSCRIPTOR_TOKEN", "").strip()
PUERTO = int(os.environ.get("TRANSCRIPTOR_PUERTO", "4021"))
MODELO = os.environ.get("WHISPER_MODELO", "small").strip()
HILOS = max(1, int(os.environ.get("WHISPER_HILOS", "2")))

if len(TOKEN) < 24:
    sys.exit("Falta TRANSCRIPTOR_TOKEN (mínimo 24 caracteres) en services/transcriptor/.env")

# Si hay una carpeta local con ese nombre, se usa esa (sin bajar nada)
ruta_local = os.path.join(AQUI, "modelos", MODELO)
fuente = ruta_local if os.path.isdir(ruta_local) else MODELO

from faster_whisper import WhisperModel  # noqa: E402  (se importa después de validar la configuración)

t0 = time.time()
modelo = WhisperModel(fuente, device="cpu", compute_type="int8", cpu_threads=HILOS)
log.info("Modelo %s listo en %.1f s (%d hilos)", fuente, time.time() - t0, HILOS)
# Un audio por vez: así no se come el procesador del servidor
turno = threading.Lock()


def transcribir(datos, idioma):
    with tempfile.NamedTemporaryFile(suffix=".audio") as tmp:
        tmp.write(datos)
        tmp.flush()
        with turno:
            t = time.time()
            segmentos, info = modelo.transcribe(tmp.name, language=idioma, beam_size=5, vad_filter=True, initial_prompt=CONTEXTO)
            texto = " ".join(s.text.strip() for s in segmentos).strip()
            return {"text": texto, "duracion": round(info.duration, 1), "segundos": round(time.time() - t, 1)}


class Manejador(BaseHTTPRequestHandler):
    server_version = "martino-transcriptor"

    def log_message(self, fmt, *args):
        pass

    def responder(self, codigo, cuerpo):
        datos = json.dumps(cuerpo, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(datos)))
        self.end_headers()
        self.wfile.write(datos)

    def do_GET(self):
        if urlparse(self.path).path == "/salud":
            return self.responder(200, {"ok": True, "modelo": MODELO, "hilos": HILOS})
        self.responder(404, {"error": "No existe"})

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/transcribir":
            return self.responder(404, {"error": "No existe"})
        dado = self.headers.get("Authorization", "")
        if not hmac.compare_digest(dado.encode(), f"Bearer {TOKEN}".encode()):
            return self.responder(401, {"error": "Clave inválida"})
        try:
            largo = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            largo = 0
        if largo <= 0:
            return self.responder(400, {"error": "Falta el audio"})
        if largo > MAX_BYTES:
            return self.responder(413, {"error": "El audio pesa más de 25 MB"})
        datos = self.rfile.read(largo)
        idioma = (parse_qs(url.query).get("idioma") or ["es"])[0][:5] or "es"
        try:
            r = transcribir(datos, idioma)
        except Exception as e:  # audio roto o formato que no se puede abrir
            log.warning("No se pudo transcribir (%d bytes): %s", largo, e)
            return self.responder(422, {"error": "No se pudo leer el audio"})
        log.info("Audio de %.1f s transcripto en %.1f s", r["duracion"], r["segundos"])
        self.responder(200, r)


if __name__ == "__main__":
    servidor = ThreadingHTTPServer(("127.0.0.1", PUERTO), Manejador)
    servidor.daemon_threads = True
    log.info("Transcriptor escuchando en http://127.0.0.1:%d", PUERTO)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass

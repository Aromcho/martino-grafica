# Flujo de n8n: mensajes y audios de WhatsApp → pedido sugerido

`martino-whatsapp-pedidos.json` recibe un mensaje de un cliente (texto o audio) y lo manda al panel de Martino. Si es un audio, el servidor de Martino lo pasa a texto con su propio Whisper (`services/transcriptor`): no se usa ningún servicio externo. La sugerencia aparece en **Pedidos → Sugerencias de WhatsApp** para que alguien del taller la apruebe.

Probado con n8n 2.50.6.

## Puesta en marcha

1. **Transcriptor en el servidor** (una sola vez; instala Python, faster-whisper y el modelo, y le pasa la dirección y la clave a la API):
   ```bash
   cd /root/martinografica && bash services/transcriptor/instalar.sh
   ```
2. **Clave de entrada** en `apps/api/.env` (larga y al azar, mínimo 24 caracteres; se genera con `openssl rand -hex 24`), y reiniciar la API:
   ```
   INTAKE_TOKEN=...
   ```
3. **En n8n**: Workflows → Import from file → `martino-whatsapp-pedidos.json`.
4. Crear dos credenciales de tipo **Header Auth** y elegirlas en los nodos que las piden:

   | Nodo | Name | Value |
   |---|---|---|
   | Llega un mensaje | `x-martino-clave` | una clave que inventes: la manda quien llama al flujo |
   | Mandar el audio a Martino / Mandar el texto a Martino | `Authorization` | `Bearer ` + el `INTAKE_TOKEN` del paso 2 |

5. Publicar (activar) el flujo. La dirección queda en el nodo «Llega un mensaje» (Production URL).

## Cómo se llama

Con un audio:

```bash
curl -X POST https://TU-N8N/webhook/martino-whatsapp \
  -H "x-martino-clave: LA-CLAVE" \
  -F "audio=@nota.ogg" -F "phone=2255 12-3456" -F "name=Nombre del contacto" \
  -F "id=id-del-mensaje" -F "always=true"
```

Con un texto:

```bash
curl -X POST https://TU-N8N/webhook/martino-whatsapp \
  -H "x-martino-clave: LA-CLAVE" -H "content-type: application/json" \
  -d '{"text":"Hola, necesito 100 calcos para el viernes","phone":"2255 12-3456","name":"Nombre","id":"id-del-mensaje"}'
```

- `id`: si llega dos veces el mismo, no se carga de nuevo (ni se vuelve a transcribir).
- `always`: con `true` la sugerencia se carga siempre. Sin eso, sólo entra lo que la IA ve como un pedido (y si Martino no tiene la clave de la IA, no entra nada).
- De los contactos excluidos en el panel no se guarda nada y su audio no se transcribe.

## Qué responde

El flujo devuelve lo que contestó Martino, con el mismo código:

- `200 {"ok":true,"created":true,"id":"…"}`: quedó la sugerencia.
- `200` con `created: false` y `skipped`: no se cargó (`repetido`, `no_es_pedido`, `sin_ia`, `contacto_excluido`).
- `422`: el audio no tiene voz o no se puede leer.
- `503`: el transcriptor no respondió (`pm2 logs martino-transcriptor`).

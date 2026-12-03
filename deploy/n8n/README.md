# Flujo de n8n: mensajes y audios de WhatsApp → pedido sugerido

`martino-whatsapp-pedidos.json` es un flujo de n8n que recibe un mensaje de un cliente (texto o audio), pasa el audio a texto con Groq (Whisper) y lo manda al panel de Martino. Ahí aparece en **Pedidos → Sugerencias de WhatsApp** para que alguien del taller lo apruebe.

Probado con n8n 2.50.6.

## Puesta en marcha

1. **En el servidor de Martino**, en `apps/api/.env`, cargar una clave larga y al azar (mínimo 24 caracteres) y reiniciar la API:
   ```
   INTAKE_TOKEN=...
   ```
   Para generarla: `openssl rand -hex 24`.
2. **En n8n**: Workflows → Import from file → `martino-whatsapp-pedidos.json`.
3. Crear tres credenciales de tipo **Header Auth** y elegirlas en los nodos que las piden:

   | Nodo | Name | Value |
   |---|---|---|
   | Llega un mensaje | `x-martino-clave` | una clave que inventes: la manda quien llama al flujo |
   | Pasar el audio a texto (Groq) | `Authorization` | `Bearer ` + la clave de Groq |
   | Mandar al panel de Martino | `Authorization` | `Bearer ` + el `INTAKE_TOKEN` del paso 1 |

4. Publicar (activar) el flujo. La dirección queda en el nodo «Llega un mensaje» (Production URL).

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

- `id`: si llega dos veces el mismo, no se carga de nuevo.
- `always`: con `true` la sugerencia se carga siempre. Sin eso, sólo entra lo que la IA ve como un pedido (y si Martino no tiene la clave de la IA cargada, no entra nada).
- De los contactos excluidos en el panel no se guarda nada.

## Qué responde

`{"ok":true,"created":true,"id":"…"}` cuando quedó la sugerencia. Si no la cargó, `created` es `false` y `skipped` dice por qué: `repetido`, `no_es_pedido`, `sin_ia` o `contacto_excluido`. Un audio sin voz responde 422.

# Martino Gráfica

Sitio web, cotizador y panel de gestión de **Martino Gráfica** (Villa Gesell): ploteo vehicular y de motos, cartelería, vidrieras, calcos, vinilo decorativo, remeras y gorras.

- **apps/web**: Next.js 16 (App Router) + Tailwind 4 + motion. La web pública y el panel `/admin`.
- **apps/api**: NestJS 11 + Drizzle + PostgreSQL. API, subida y optimización de fotos (sharp), pedidos y autenticación.
- **apps/api/seed**: todo el contenido relevado del Instagram (104 trabajos, 22 servicios, 8 rubros, 9 historias destacadas, 592 fotos).

## Requisitos (Windows)

1. **Node.js 20.18 o más nuevo** (recomendado 22 LTS): https://nodejs.org
2. **Docker Desktop**, para la base de datos: https://www.docker.com/products/docker-desktop. Abrilo una vez y esperá a que diga «Engine running».
3. Git (opcional).

> Sin Docker: instalá PostgreSQL 16, creá la base `martino` con usuario `martino` y contraseña `martino`, y cambiá el puerto en `DATABASE_URL` de `apps/api/.env` (5432 si es el estándar). Después corré `npm run setup` igual: el paso de Docker va a fallar, así que usá `npm run env`, `npm run db:migrate` y `npm run seed` por separado.

## Instalación

En PowerShell, dentro de la carpeta del proyecto:

```powershell
npm install
npm run setup
npm run dev
```

`npm run setup` hace todo de una vez:

1. crea `apps/api/.env` y `apps/web/.env.local` con secretos aleatorios (no pisa los que ya existen),
2. levanta PostgreSQL en Docker (puerto **5433**, para no chocar con otro Postgres),
3. aplica las migraciones,
4. carga el contenido y optimiza las 592 fotos (WebP en 480, 960 y 1600 px + placeholder borroso). Tarda 1 o 2 minutos.

Después:

- Web: http://localhost:3000
- Panel: http://localhost:3000/admin
- API y documentación: http://localhost:4000/api/docs

## Pedidos del taller

`/admin/pedidos` reemplaza la planilla «Agenda de pendientes»: el que atiende anota el pedido (cliente, qué pidió, para cuándo, total y seña), lo mueve por el tablero (A confirmar → Por hacer → En producción → Listo → Entregado) y le pasa al cliente un link de seguimiento (`/seguimiento/<código>`), que muestra la etapa, la fecha estimada y lo que resta abonar, nunca el teléfono ni las notas internas.

- Lo que llega desde la web (presupuestos, consultas y compras de la tienda) está en `/admin/consultas` y se pasa a pedido con un botón.
- Historial de la planilla: descartado a pedido del cliente. La importación se quitó y, al arrancar, la API borra los pedidos que hayan venido del Excel (`source = 'excel'`).

## Caja

`/admin/caja` muestra la plata que entró, día por día: las señas y los cobros que se anotan en cada pedido, separados por medio de pago (efectivo, transferencia, Mercado Pago, tarjeta), con el total de hoy, de la semana y del mes. Al abrir un día se ve cobro por cobro, con el pedido y lo que resta cobrar. Cada cobro dice qué fue: seña, pago a cuenta, saldo o pago total.

- «Descargar Excel» baja las mismas fechas en una planilla con dos hojas: el total de cada día y el detalle de los cobros.
- No hay nada que cargar aparte: sale de los cobros de los pedidos. Los días se cuentan con la hora del taller.
- API: `GET /api/admin/cash?from=AAAA-MM-DD&to=AAAA-MM-DD` y `GET /api/admin/cash.xlsx` (sin fechas: lo que va del mes).

## Pedidos por WhatsApp

**Bandeja de sugerencias (ya funciona).** En Pedidos hay una franja «Sugerencias de WhatsApp»: se pega el mensaje del cliente («Pegar mensaje»), queda una sugerencia y alguien del taller la aprueba, la corrige o la descarta. Al aprobarla pasa a ser un pedido con origen `whatsapp` y el texto del chat queda en las notas. Nada entra al tablero sin que una persona lo apruebe.

- Con `ANTHROPIC_API_KEY` en `apps/api/.env`, la IA (Claude, `claude-haiku-5-5` salvo que se cambie con `WA_AI_MODEL`) lee el mensaje y completa cliente, trabajo, fecha, total y seña. Sin la clave, o si la IA falla, la sugerencia se crea igual y se completa a mano.
- La seña que menciona el chat nunca se cobra sola: queda anotada, y se registra recién cuando alguien la carga.
- Las sugerencias sin confirmar que nadie tocó en 7 días salen de la bandeja.
- Rutas (panel): `GET/POST /api/admin/whatsapp/drafts`, `POST /api/admin/whatsapp/drafts/:id/approve | discard | restore`.
- Ajustes en el panel: Datos y ajustes → Pedidos por WhatsApp (contactos que no se leen, números del equipo, frase para confirmar, hora del resumen).

**Entrada para n8n u otro sistema.** `POST /api/intake/whatsapp` con `Authorization: Bearer <INTAKE_TOKEN>` recibe un mensaje en texto (`text`) o un audio (campo `audio`, multipart; hasta 25 MB), y opcionales `phone`, `contactName`, `externalId`, `always`. Sin `INTAKE_TOKEN` en el `.env` la ruta no existe. En `deploy/n8n/` hay un flujo de n8n listo para importar.

**Audios.** Se pasan a texto en el mismo servidor con Whisper (`services/transcriptor`, faster-whisper, modelo «small»), que sólo escucha en 127.0.0.1. Se instala con `bash services/transcriptor/instalar.sh`: crea su entorno de Python, baja el modelo (unos 500 MB), lo deja corriendo en PM2 como `martino-transcriptor` y carga `TRANSCRIPTOR_URL` y `TRANSCRIPTOR_TOKEN` en `apps/api/.env`. Transcribe un audio por vez con 2 núcleos. Si se carga `GROQ_API_KEY`, Groq queda de respaldo cuando el transcriptor no responde.

**Lectura automática (apagada por defecto).** Recibe los mensajes del WhatsApp del taller, los guarda por charla y, cuando la charla se calma (3 minutos sin mensajes nuevos), pasa los audios a texto, le da la charla a la IA y deja una sola sugerencia por charla en la bandeja (si ya hay una abierta, la actualiza). Lo que ya se aprobó o descartó no se vuelve a sugerir, y la IA recibe los pedidos abiertos de ese cliente para no repetirlos. Si el taller escribe la frase de confirmación, la sugerencia queda confirmada.

- `POST /api/webhooks/whatsapp` recibe los avisos del proveedor elegido con `WA_PROVIDER`:
  - `ycloud`: `whatsapp.inbound_message.received` (lo que escribe el cliente) y `whatsapp.smb.message.echoes` (lo que el taller responde desde el celular). Sólo entra lo que viene firmado (`YCloud-Signature`) con `YCLOUD_WEBHOOK_SECRET`; los audios se bajan con `YCLOUD_API_KEY`. En YCloud: Developer → Webhooks → agregar `https://<dominio>/api/webhooks/whatsapp` con esos dos eventos.
  - `meta` (por defecto): formato de la Cloud API, campos `messages` y `smb_message_echoes`, firmado con `WA_APP_SECRET`.
  - Sin el secreto en el `.env`, la ruta no existe.
- Aunque estén las credenciales, no se guarda nada hasta encenderlo: `PUT /api/admin/whatsapp/settings` con `{ "enabled": true }`. Ahí mismo se cargan los contactos que no se leen (`excludedNumbers`), los números del equipo (`staffNumbers`) y los días que se conservan los mensajes (`retentionDays`, 30 por defecto).
- Se guardan textos, audios, fotos, videos y archivos por charla (`wa_conversations`, `wa_messages`). Reacciones, stickers y ubicaciones se descartan. Los mensajes vencidos se borran solos.
- `GET /api/admin/whatsapp/status` dice si está conectado y cuándo entró el último mensaje.
- Para sumar otro proveedor: una clase que cumpla `WhatsappProvider` (`apps/api/src/whatsapp/providers`).

## Usuario del panel

El email inicial es `admin@martinografica.com.ar`. La contraseña aleatoria se genera durante `npm run setup` y queda guardada en `apps/api/.env` como `ADMIN_PASSWORD`. Cambiala al entrar (Panel → Datos y ajustes → Tu contraseña). Desde **Usuarios** se crean editores: cargan contenido y atienden pedidos, pero no cambian datos del negocio ni usuarios.


## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | API y web en modo desarrollo (se recargan solas) |
| `npm run build` | Compila API y web para producción |
| `npm start` | Corre lo compilado (API :4000, web :3000) |
| `npm run setup` | Primera instalación completa |
| `npm run seed:reset` | Borra el contenido y lo vuelve a cargar desde el seed (no toca los pedidos) |
| `npm run db:down` | Apaga la base de Docker (los datos quedan guardados) |
| `npm run typecheck` | Revisa tipos de API y web |

## Cómo está armado

- **Revalidación al instante**: cada vez que el panel guarda algo, la API avisa a Next (`/revalidate`, con secreto compartido) qué etiquetas refrescar (`business`, `catalog`, `works`, `content`). La web muestra el cambio en el siguiente pedido, sin esperar.
- **Cotizador** (`/cotizar`): servicio, medida con vista previa a escala, cantidad con escalas de precio, material, terminación, diseño con hasta 5 archivos de 25 MB, entrega y datos. Guarda el pedido en el panel y abre WhatsApp con el mensaje armado. Acepta `?servicio=slug&cantidad=N&trabajo=slug`.
- **Archivos de clientes**: se guardan en `apps/api/private` (no son públicos) y se descargan sólo desde el panel con sesión.
- **Fotos del panel**: se suben a `apps/api/uploads`, se optimizan y quedan en la biblioteca de medios.
- **Horarios**: no están publicados en Instagram. Mientras no se carguen (Panel → Horarios), la web dice «Horarios a confirmar» y ofrece consultar por WhatsApp. Al cargarlos aparece «Abierto ahora / Cerrado» y se publican en los datos estructurados para Google.
- **SEO**: metadatos por página, Open Graph, JSON-LD (`LocalBusiness`, `Product`, `CreativeWork`, `BreadcrumbList`, `OfferCatalog`), `sitemap.xml`, `robots.txt`, manifest e íconos.

## Estructura

```
apps/
  api/            NestJS: src/{auth,catalog,works,content,quotes,business,media,stats,search,...}
    drizzle/      migraciones SQL
    seed/         content.json + fotos del relevamiento
  web/            Next.js: src/app/(site) (web), src/app/admin (panel), src/components
deploy/           Nginx, PM2, deploy.sh, backup.sh y guía para el VPS
docker-compose.yml        Postgres de desarrollo (5433)
docker-compose.prod.yml   Postgres de producción (127.0.0.1:5435)
```

## Producción

Ver [deploy/DEPLOY.md](deploy/DEPLOY.md): VPS de Hostinger con Nginx y Certbot, sin tocar los sitios que ya están.

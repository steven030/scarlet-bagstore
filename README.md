# Scarlet Bag Store

Tienda online de Scarlet Bag Store — *Glamour en cada detalle*.

Sitio estático (HTML, CSS y JavaScript, sin dependencias) publicado con GitHub Pages.

## Cómo funciona

- Catálogo de carteras con favoritos (♡).
- Bolsa de compras: agregar, cambiar cantidades y quitar. Se guarda en el navegador de la clienta.
- El pedido se envía por **WhatsApp** con el detalle de productos, nombre, zona de entrega y forma de pago.

## Cómo editar la tienda

Todo lo que cambia seguido está en **`config.js`**:

- `whatsapp`: tu número con código de país, sin `+` ni espacios (ej. `59171234567`). **Sin este número, el botón de pedido no funciona.**
- `productos`: nombre, precio (en Bs.), descripción y foto de cada cartera.
- `pagos`, `envios`, `barraSuperior`: textos de envío y pago.

Las fotos van en la carpeta `img/`. Para cambiar una, sube la nueva imagen y escribe su nombre en `config.js`.

Después de guardar los cambios en GitHub, la página se actualiza sola en 1 o 2 minutos.

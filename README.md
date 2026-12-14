# Scarlet Bag Store ♡

Tienda online de Scarlet Bag Store — *Glamour en cada detalle*.
Sitio estático publicado con GitHub Pages, sin servidor ni base de datos.

- **Tienda:** `https://steven030.github.io/scarlet-bagstore/`
- **Panel para administrar:** `https://steven030.github.io/scarlet-bagstore/admin.html`

## Qué tiene la tienda

- Catálogo con categorías, búsqueda, orden por precio o novedades y favoritas (♡).
- Ficha de cada cartera con varias fotos, colores, cantidad y stock.
- Etiquetas automáticas: «Nuevo», ofertas con porcentaje de descuento, «¡Quedan N!» y «Agotado».
- Bolsa de compras que se guarda en el navegador de la clienta.
- Pedido por **WhatsApp** con el detalle de productos, colores, total, ciudad, dirección y forma de pago.
- Enlace directo a cada cartera para compartir (`#producto-…`).
- Preguntas frecuentes, envíos, pagos y contacto.

## Cómo agregar o editar productos

1. Entra a `admin.html` (el enlace de arriba).
2. La primera vez, crea un token de GitHub (el panel explica cómo, paso a paso) y pégalo.
3. Agrega, edita, oculta, ordena o elimina productos. Las fotos se reducen solas antes de subirse.
4. En la pestaña **Tienda** cambia tu WhatsApp, textos, formas de pago, ciudades, categorías y preguntas frecuentes.
5. Presiona **Publicar en la tienda**. En 1 o 2 minutos la página muestra los cambios.

El token solo se guarda en tu navegador. Cualquiera puede abrir `admin.html`, pero sin tu token no puede cambiar nada.

## Productos en Supabase

La tienda lee los productos de **Supabase** (tabla `productos`, fotos en el bucket público `Fotos`).
La conexión está en `data/store.json` → `supabase` (URL del proyecto y clave pública *publishable*, que solo permite leer).

- Editar productos: Supabase → **Table Editor → productos**.
- Fotos: súbelas al bucket **Fotos** y en la columna `fotos` escribe solo el nombre del archivo (`{bandolera.jpg}`) o el enlace completo.
- `activo = false` oculta un producto; `orden` define el orden en la tienda.
- Si Supabase no responde, la tienda usa `data/products.json` como respaldo.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html`, `css/tienda.css`, `js/tienda.js` | La tienda |
| `admin.html`, `js/admin.js` | El panel de administración |
| `data/products.json` | Los productos (lo escribe el panel) |
| `data/store.json` | Datos de la tienda (lo escribe el panel) |
| `img/productos/` | Fotos de los productos |

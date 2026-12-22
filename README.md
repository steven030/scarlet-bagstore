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

1. Entra a `admin.html` con tu **correo y contraseña de Supabase**.
2. **Productos → + Agregar producto:** sube las fotos, escribe nombre, categoría, precio, descripción y colores, y presiona **Guardar producto**. Aparece en la tienda al instante.
3. También puedes editar, ocultar, duplicar, ordenar (↑ ↓) o eliminar.
4. **Tienda:** cambia WhatsApp, textos, formas de pago, sectores, categorías y preguntas frecuentes, y presiona **Guardar**.

La configuración de permisos está en `supabase/configurar-panel.sql` (se ejecuta una sola vez).

## Productos en Supabase

La tienda lee los productos de **Supabase** (tabla `productos`, fotos en el bucket público `Fotos`).
La conexión está en `data/store.json` → `supabase` (URL del proyecto y clave pública *publishable*, que solo permite leer).

- Editar productos: Supabase → **Table Editor → productos**.
- Fotos: súbelas al bucket **Fotos** y en la columna `fotos` escribe solo el nombre del archivo (`{bandolera.jpg}`) o el enlace completo.
- `activo = false` oculta un producto; `orden` define el orden en la tienda.
- Si Supabase no responde, la tienda usa `data/products.json` como respaldo.

## Páginas para Google

Cada cartera tiene su propia página en `carteras/<nombre>/`. Las crea `node seo/generar.mjs` a partir de Supabase, junto con `sitemap.xml`, `robots.txt` y las partes de `index.html` marcadas con `<!-- seo:… -->`. **No las edites a mano.**
GitHub las actualiza cada día; para hacerlo al momento: **Actions → Actualizar páginas → Run workflow**.
Si cambias el nombre de una cartera, cambia también la dirección de su página.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html`, `css/tienda.css`, `js/tienda.js` | La tienda |
| `admin.html`, `js/admin.js` | El panel de administración (Supabase) |
| `supabase/configurar-panel.sql` | Permisos de la administradora |
| `data/products.json` | Los productos (lo escribe el panel) |
| `data/store.json` | Datos de la tienda (lo escribe el panel) |
| `img/productos/` | Fotos de los productos |

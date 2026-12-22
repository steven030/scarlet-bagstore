// Scarlet Bag Store — genera lo que Google lee sin ejecutar JavaScript:
//   carteras/<nombre>/index.html (una página por cartera), sitemap.xml, robots.txt
//   y el contenido inicial de index.html.
// Uso:  node seo/generar.mjs                  (lee los productos de Supabase)
//       node seo/generar.mjs productos.json   (lee las filas de la tabla desde un archivo)
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const SITIO = 'https://' + readFileSync('CNAME', 'utf8').trim();
const S = JSON.parse(readFileSync('data/store.json', 'utf8'));
const sb = S.supabase, base = sb.url.replace(/\/+$/, '');

async function leer(ruta) {
  const r = await fetch(`${base}/rest/v1/${ruta}`, { headers: { apikey: sb.key }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Supabase respondió ${r.status} en ${ruta}`);
  return r.json();
}
let filas;
if (process.argv[2]) filas = JSON.parse(readFileSync(process.argv[2], 'utf8'));
else {
  filas = await leer(`${sb.tabla}?select=*&order=orden.asc,id.asc`);
  const aj = await leer('ajustes?select=datos&id=eq.1');
  if (aj[0]?.datos) Object.assign(S, aj[0].datos, { supabase: sb });
}
filas = filas.filter(p => p.activo !== false && p.nombre);
// Si la lectura sale vacía, mejor no tocar nada que borrar todas las páginas.
if (!filas.length) throw new Error('No llegó ningún producto; no se cambia nada.');

/* ---------- utilidades ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const lista = v => Array.isArray(v) ? v.filter(Boolean) : [];
const json = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const conPrecio = p => p.precio !== null && p.precio !== undefined && p.precio !== '';
const dinero = n => `${S.moneda} ${Number(n).toLocaleString('es-DO', { maximumFractionDigits: 2 })}`;
const precio = p => !conPrecio(p) ? '<span class="price">Consultar precio</span>'
  : `<span class="price">${dinero(p.precio)}</span>` + (Number(p.precio_antes) > Number(p.precio) ? `<span class="old">${dinero(p.precio_antes)}</span>` : '');
const foto = f => /^https?:\/\//.test(f) ? f : /^img\//.test(f) ? `${SITIO}/${f}`
  : `${base}/storage/v1/object/public/${sb.bucket}/${f.replace(new RegExp(`^/?(${sb.bucket}/)?`), '').split('/').map(encodeURIComponent).join('/')}`;
const recortar = (t, n) => t.length <= n ? t : t.slice(0, t.lastIndexOf(' ', n - 1)) + '…';
const wa = String(S.whatsapp || '').replace(/\D/g, '');

const usados = new Set();
const P = filas.map(p => {
  let s = slug(p.nombre) || 'cartera'; if (usados.has(s)) s += '-' + p.id; usados.add(s);
  const porColor = Object.entries(p.color_fotos || {});
  return { ...p, slug: s, url: `${SITIO}/carteras/${s}/`, colores: lista(p.colores), detalles: lista(p.detalles),
    fotos: lista(p.fotos).map((f, i) => {
      const color = porColor.find(([, v]) => v === f)?.[0];
      return { src: foto(f), alt: `${p.nombre}${color ? ` color ${color.toLowerCase()}` : `, foto ${i + 1}`}` };
    }) };
});

/* ---------- una página por cartera ---------- */
const css = readFileSync('index.html', 'utf8').match(/css\/tienda\.css\?v=\d+/)[0];
const tarjeta = (p, raiz) => `<article class="card">
        <a class="ph" href="${raiz}carteras/${p.slug}/">${p.fotos[0] ? `<img src="${esc(p.fotos[0].src)}" alt="${esc(p.fotos[0].alt)}" loading="lazy">` : ''}</a>
        <div class="info">${p.categoria ? `<span class="cat">${esc(p.categoria)}</span>` : ''}
          <h3><a href="${raiz}carteras/${p.slug}/">${esc(p.nombre)}</a></h3>
          <div class="prices">${precio(p)}</div></div>
      </article>`;

function pagina(p) {
  const titulo = `${p.nombre} · Cartera de mujer en Santo Domingo | Scarlet`;
  const colores = p.colores.length ? `Colores: ${p.colores.join(', ')}.` : '';
  const desc = recortar([`${p.nombre}.`, p.descripcion, colores, 'Pide por WhatsApp en República Dominicana.'].filter(Boolean).join(' '), 158);
  const agotado = p.stock === 0;
  const migas = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Carteras', item: SITIO + '/' },
    { '@type': 'ListItem', position: 2, name: p.nombre, item: p.url }] };
  // Google exige precio en los datos de producto: sin precio no se incluyen.
  const producto = conPrecio(p) && { '@context': 'https://schema.org', '@type': 'Product', name: p.nombre,
    description: p.descripcion || p.nombre, image: p.fotos.map(f => f.src), sku: String(p.id), category: p.categoria || undefined,
    offers: { '@type': 'Offer', url: p.url, price: Number(p.precio), priceCurrency: 'DOP',
      availability: `https://schema.org/${agotado ? 'OutOfStock' : 'InStock'}`, seller: { '@type': 'Organization', name: S.nombre } } };
  const mensaje = encodeURIComponent(`¡Hola Scarlet! ♡ Me interesa la cartera ${p.nombre}: ${p.url}`);
  const otras = P.filter(o => o !== p).slice(0, 4);
  return `<!DOCTYPE html>
<html lang="es-DO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${p.url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(S.nombre)}">
<meta property="og:locale" content="es_DO">
<meta property="og:url" content="${p.url}">
<meta property="og:title" content="${esc(p.nombre)} · ${esc(S.nombre)}">
<meta property="og:description" content="${esc(desc)}">
${p.fotos[0] ? `<meta property="og:image" content="${esc(p.fotos[0].src)}">\n` : ''}<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#ffe4ec">
<link rel="icon" type="image/png" sizes="32x32" href="../../img/icons/favicon-32.png">
<link rel="apple-touch-icon" href="../../img/icons/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&family=Pinyon+Script&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../../${css}">
${json(migas)}${producto ? '\n' + json(producto) : ''}
</head>
<body>
<p class="topbar">♡ ${esc(S.barraSuperior)} ♡</p>
<header class="head"><div class="wrap">
  <a class="logo" href="../../"><span class="script">Scarlet</span><small>BAG STORE</small></a>
  <a class="bagbtn vertodas" href="../../#carteras">Ver todas</a>
</div></header>
<main class="wrap">
  <nav class="migas" aria-label="Ruta"><a href="../../">Carteras</a> › <span aria-current="page">${esc(p.nombre)}</span></nav>
  <article class="pagprod">
    <div class="pagfotos">
      ${p.fotos.map((f, i) => `<img src="${esc(f.src)}" alt="${esc(f.alt)}"${i ? ' loading="lazy"' : ' fetchpriority="high"'}>`).join('\n      ')}
    </div>
    <div class="ficha-txt">
      ${p.categoria ? `<span class="cat">${esc(p.categoria)}</span>` : ''}
      <h1>${esc(p.nombre)}</h1>
      <div class="prices">${precio(p)}${agotado ? ' <span class="stock">Agotado</span>' : ''}</div>
      <p>${esc(p.descripcion)}</p>
      ${p.detalles.length ? `<ul>${p.detalles.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
      ${p.colores.length ? `<p><strong>Colores:</strong> ${esc(p.colores.join(', '))}</p>` : ''}
      ${agotado ? '' : `<a class="btn block" href="../../#producto-${esc(p.id)}">${p.colores.length > 1 ? 'Elegir color y pedir' : 'Pedir esta cartera'}</a>`}
      ${wa ? `<a class="btn line block" href="https://wa.me/${wa}?text=${mensaje}" target="_blank" rel="noopener">Preguntar por WhatsApp</a>` : ''}
      <p class="note">${esc(S.envios)}</p>
      ${lista(S.pagos).length ? `<p class="note"><strong>Formas de pago:</strong> ${esc(S.pagos.join(', '))}.</p>` : ''}
    </div>
  </article>
  ${otras.length ? `<section><div class="sec-h"><h2>Otras <span class="script">carteras</span></h2></div>
    <div class="grid">
      ${otras.map(o => tarjeta(o, '../../')).join('\n      ')}
    </div></section>` : ''}
</main>
<footer><div class="wrap">
  <span class="script">Scarlet</span>
  <span>${esc(S.slogan)} ♡</span>
  <div class="links"><a href="../../#ayuda">Ayuda</a>${S.instagram ? `<a href="https://www.instagram.com/${encodeURIComponent(S.instagram)}/" target="_blank" rel="noopener">Instagram</a>` : ''}</div>
</div></footer>
</body>
</html>
`;
}

/* ---------- portada ---------- */
let html = readFileSync('index.html', 'utf8');
function bloque(nombre, contenido) {
  const re = new RegExp(`(<!-- seo:${nombre} -->)[\\s\\S]*?(<!-- /seo:${nombre} -->)`);
  if (!re.test(html)) throw new Error(`Falta la marca seo:${nombre} en index.html`);
  html = html.replace(re, (_, a, b) => a + contenido + b);
}
const portada = P.find(p => p.fotos[0]);
const ig = S.instagram && `https://www.instagram.com/${encodeURIComponent(S.instagram)}/`;
bloque('datos', `
${portada ? `<meta property="og:image" content="${esc(portada.fotos[0].src)}">\n` : ''}${json({ '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebSite', name: S.nombre, url: SITIO + '/', inLanguage: 'es-DO' },
  { '@type': 'OnlineStore', name: S.nombre, slogan: S.slogan, url: SITIO + '/', logo: `${SITIO}/img/icons/icon-512.png`,
    telephone: wa ? '+' + wa : undefined, sameAs: ig ? [ig] : undefined,
    address: { '@type': 'PostalAddress', addressLocality: 'Santo Domingo', addressCountry: 'DO' },
    areaServed: { '@type': 'Country', name: 'República Dominicana' } }] })}
<script>window.PAGINAS=${JSON.stringify(Object.fromEntries(P.map(p => [p.id, p.slug])))}</script>
`);
bloque('barra', `♡ ${esc(S.barraSuperior)} ♡`);
bloque('carteras', P.map(p => tarjeta(p, '')).join('\n'));
bloque('envios', esc(S.envios));
bloque('pagos', esc(lista(S.pagos).join(', ')) + '.');
bloque('contacto', (wa ? 'WhatsApp +' + wa : '') + (wa && ig ? ' o ' : '') + (ig ? `<a href="${ig}" target="_blank" rel="noopener">@${esc(S.instagram)}</a>` : ''));
bloque('faq', lista(S.faq).map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join(''));

/* ---------- escribir ---------- */
const paginas = P.map(p => [p.slug, pagina(p)]);
rmSync('carteras', { recursive: true, force: true });
for (const [s, h] of paginas) { mkdirSync(`carteras/${s}`, { recursive: true }); writeFileSync(`carteras/${s}/index.html`, h); }
writeFileSync('index.html', html);
writeFileSync('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[SITIO + '/', ...P.map(p => p.url)].map(u => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`);
writeFileSync('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITIO}/sitemap.xml\n`);
console.log(`Listo: ${P.length} carteras.`);

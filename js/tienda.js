/* Scarlet Bag Store — tienda */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => (S.moneda || 'RD$') + ' ' + Number(n).toLocaleString('es-DO', { maximumFractionDigits: 2 });
  const hasPrice = p => typeof p.precio === 'number' && p.precio >= 0;
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch (e) { return d } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} };
  const heart = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.3-9-8.5C1.6 8.4 3.5 5 6.8 5c2 0 3.6 1.2 4.4 2.6h1.6C13.6 6.2 15.2 5 17.2 5c3.3 0 5.2 3.4 3.8 6.5C19 15.7 12 20 12 20z"/></svg>';

  // página propia de cada cartera (la lista la escribe seo/generar.mjs en index.html)
  const pagina = p => { const s = (window.PAGINAS || {})[p.id]; return s ? 'carteras/' + s + '/' : '#producto-' + encodeURIComponent(p.id) };

  let S = {}, P = [];
  let bag = load('scarlet-bag-v2', []);          // [{id, color, qty}]
  let favs = load('scarlet-favs', {});
  const ui = { cat: 'todas', q: '', sort: 'destacados', favOnly: false };

  function toast(t) {
    document.querySelectorAll('.toast').forEach(x => x.remove());
    const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = t;
    document.body.append(d); setTimeout(() => d.remove(), 2400);
  }
  const getJSON = u => fetch(u + '?v=' + Date.now(), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(u); return r.json() });

  /* ---------- carga ---------- */
  /* Productos desde Supabase (si está configurado en data/store.json) */
  async function fromSupabase(cfg) {
    const base = cfg.url.replace(/\/+$/, '');
    const bucket = cfg.bucket || 'fotos';
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
    const r = await fetch(`${base}/rest/v1/${cfg.tabla || 'productos'}?select=*&order=orden.asc,id.asc`, { headers: { apikey: cfg.key }, signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) throw new Error('Supabase ' + r.status);
    const arr = v => Array.isArray(v) ? v.filter(Boolean) : (v ? String(v).split(/[\n,]/).map(x => x.trim()).filter(Boolean) : []);
    // una foto puede ser un enlace completo o solo el nombre del archivo en el bucket
    const foto = raw => {
      let f = String(raw).trim().replace(/^["']|["']$/g, '');
      // enlace de página de GitHub (…/blob/…) → enlace directo a la imagen
      const gh = f.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
      if (gh) return `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3].split('?')[0]}`;
      // enlace de Supabase que no es público (…/object/sign/… o /authenticated/) → público
      f = f.replace(/\/storage\/v1\/object\/(sign|authenticated)\/([^?]+).*$/, '/storage/v1/object/public/$2');
      if (/^https?:\/\//.test(f)) return f;
      if (/^(img|\.\/img)\//.test(f)) return f.replace(/^\.\//, '');           // foto guardada en la web
      f = f.replace(new RegExp('^/?(' + bucket + '/)?'), '');                       // "fotos/x.jpg" → "x.jpg"
      return `${base}/storage/v1/object/public/${bucket}/${f.split('/').map(encodeURIComponent).join('/')}`;
    };
    const num = v => v === null || v === undefined || v === '' ? null : Number(v);
    return (await r.json()).map(f => ({
      id: String(f.id), nombre: f.nombre || '', descripcion: f.descripcion || '', categoria: f.categoria || '',
      precio: num(f.precio), precioAntes: num(f.precio_antes),
      fotos: [...arr(f.fotos), ...arr(f.img)].map(foto),
      stockColores: Object.fromEntries(Object.entries(f.stock_colores && typeof f.stock_colores === 'object' ? f.stock_colores : {}).filter(([, v]) => typeof v === 'number').map(([c, v]) => [c, Math.max(0, Math.floor(v))])),
      colorFotos: Object.fromEntries(Object.entries(f.color_fotos && typeof f.color_fotos === 'object' ? f.color_fotos : {}).filter(([, v]) => v).map(([c, v]) => [c, foto(v)])),
      colores: arr(f.colores), detalles: arr(f.detalles),
      stock: num(f.stock), nuevo: !!f.nuevo, destacado: !!f.destacado, activo: f.activo !== false
    }));
  }

  async function init() {
    try {
      S = await getJSON('data/store.json');
      if (S.supabase && S.supabase.url && S.supabase.key) {
        const sb = S.supabase;
        // datos de la tienda guardados desde el panel (tabla «ajustes»)
        const ajustes = fetch(`${sb.url.replace(/\/+$/, '')}/rest/v1/ajustes?select=datos&id=eq.1`, { headers: { apikey: sb.key } })
          .then(r => r.ok ? r.json() : []).then(rows => { if (rows && rows[0] && rows[0].datos) Object.assign(S, rows[0].datos, { supabase: sb }) }).catch(() => {});
        try { [P] = await Promise.all([fromSupabase(sb), ajustes]) }
        catch (e) { console.warn('No se pudo leer Supabase, uso data/products.json', e); P = (await getJSON('data/products.json')).productos || [] }
      } else P = (await getJSON('data/products.json')).productos || [];
      P = P.filter(x => x.activo !== false);
    } catch (e) {
      if (!$('#grid .card')) $('#grid').innerHTML = '<p class="empty">No pudimos cargar las carteras. Recarga la página en un momento.</p>';
      return;
    }
    bag = bag.filter(l => P.some(p => p.id === l.id) && !colorOut(P.find(p => p.id === l.id), l.color));
    paintStore(); paintChips(); paintGrid(); paintBag(); paintCount();
    openFromHash();
  }

  function paintStore() {
    if (S.barraSuperior) $('#topbar').textContent = '♡ ' + S.barraSuperior + ' ♡';
    if (S.heroTexto) $('#heroTexto').textContent = S.heroTexto;
    if (S.slogan) $('#sloganFoot').textContent = S.slogan;
    $('#year').textContent = new Date().getFullYear();
    $('#txtEnvio').textContent = S.envios || '';
    $('#txtPago').textContent = (S.pagos || []).join(', ') + '.';
    const ig = S.instagram ? 'https://www.instagram.com/' + encodeURIComponent(S.instagram) + '/' : null;
    document.querySelectorAll('.ig').forEach(a => { if (ig) a.href = ig; else a.hidden = true });
    if (S.instagram) $('#igHero').textContent = '@' + S.instagram;
    $('#txtContacto').innerHTML = (S.whatsapp ? 'WhatsApp +' + esc(S.whatsapp) : '') + (S.whatsapp && ig ? ' o ' : '') + (ig ? `<a href="${ig}" target="_blank" rel="noopener">@${esc(S.instagram)}</a>` : '');
    $('#fCity').innerHTML = (S.ciudades || []).map(c => `<option>${esc(c)}</option>`).join('');
    $('#fCity').closest('label').hidden = !(S.ciudades || []).length;
    // forma de pago: lista desplegable con nombres cortos; la aclaración (entre paréntesis) se muestra debajo
    const payParts = c => { const m = String(c).match(/^(.*?)\s*\((.+)\)\s*$/); return m ? [m[1], m[2]] : [String(c), ''] };
    const pagos = S.pagos || [];
    $('#fPay').innerHTML = (pagos.length > 1 ? '<option value="" disabled selected>Elige una forma de pago</option>' : '')
      + pagos.map(c => `<option value="${esc(c)}">${esc(payParts(c)[0])}</option>`).join('');
    const showPayNote = () => { const d = payParts($('#fPay').value)[1]; $('#payNote').textContent = d ? 'ⓘ ' + d.charAt(0).toUpperCase() + d.slice(1) + '.' : ''; $('#payNote').hidden = !d };
    $('#fPay').addEventListener('change', () => { showPayNote(); $('#err').textContent = '' });
    $('#fPay').closest('label').hidden = !pagos.length;
    showPayNote();
    $('#faqList').innerHTML = (S.faq || []).map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');
    $('#ayuda').hidden = !(S.faq || []).length;
    const n = P.length; $('#modelos').textContent = n + (n === 1 ? ' modelo' : ' modelos') + ' · stock limitado';
  }

  /* ---------- catálogo ---------- */
  function paintChips() {
    const used = new Set(P.map(p => p.categoria).filter(Boolean));
    const cats = [...(S.categorias || []).filter(c => used.has(c)), ...[...used].filter(c => !(S.categorias || []).includes(c))];
    const opts = [['todas', 'Todas'], ...cats.map(c => [c, c])];
    $('#chips').innerHTML = opts.map(([v, l]) => `<button class="chip" type="button" data-cat="${esc(v)}" aria-pressed="${ui.cat === v && !ui.favOnly}">${esc(l)}</button>`).join('')
      + `<button class="chip" type="button" data-favs aria-pressed="${ui.favOnly}">♡ Favoritas</button>`;
  }
  $('#chips').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('favs' in b.dataset) { ui.favOnly = !ui.favOnly; if (ui.favOnly) ui.cat = 'todas' }
    else { ui.cat = b.dataset.cat; ui.favOnly = false }
    paintChips(); paintGrid();
  });
  $('#sort').addEventListener('change', e => { ui.sort = e.target.value; paintGrid() });
  // atajo oculto: escribir «admin» en el buscador abre el panel de administración
  const goAdmin = () => { $('#q').value = ''; location.href = 'admin.html' };
  let aT; $('#q').addEventListener('input', e => { clearTimeout(aT); if (e.target.value.trim().toLowerCase() === 'admin') aT = setTimeout(goAdmin, 600) });
  $('#q').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim().toLowerCase() === 'admin') { e.preventDefault(); goAdmin() } });
  let qT; $('#q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { ui.q = e.target.value.trim(); if (ui.q.toLowerCase() === 'admin') return; paintGrid(); if (ui.q) document.getElementById('carteras').scrollIntoView({ behavior: 'smooth' }) }, 200) });

  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  function visible() {
    const q = norm(ui.q);
    let list = P.filter(p => (ui.cat === 'todas' || p.categoria === ui.cat) && (!ui.favOnly || favs[p.id])
      && (!q || norm([p.nombre, p.descripcion, p.categoria, ...(p.colores || [])].join(' ')).includes(q)));
    const idx = p => P.indexOf(p);
    const pr = (p, dir) => hasPrice(p) ? p.precio : (dir > 0 ? Infinity : -Infinity);
    const sorts = {
      destacados: (a, b) => (b.destacado ? 1 : 0) - (a.destacado ? 1 : 0) || stockOut(a) - stockOut(b) || idx(a) - idx(b),
      nuevos: (a, b) => (b.nuevo ? 1 : 0) - (a.nuevo ? 1 : 0) || idx(b) - idx(a),
      'precio-asc': (a, b) => pr(a, 1) - pr(b, 1),
      'precio-desc': (a, b) => pr(b, -1) - pr(a, -1)
    };
    return list.sort(sorts[ui.sort]);
  }
  const stockOut = p => p.stock === 0 ? 1 : 0;
  const inBag = id => bag.filter(l => l.id === id).reduce((s, l) => s + l.qty, 0);
  const inBagColor = (id, c) => bag.filter(l => l.id === id && l.color === c).reduce((s, l) => s + l.qty, 0);
  // stock por color: undefined = la cartera no usa stock por color; null = ese color sin control; número = unidades
  const perColor = p => !!(p.stockColores && Object.keys(p.stockColores).length && (p.colores || []).length);
  const colorStock = (p, c) => !perColor(p) ? undefined : (typeof p.stockColores[c] === 'number' ? p.stockColores[c] : null);
  const colorOut = (p, c) => colorStock(p, c) === 0;
  function priceHtml(p) {
    if (!hasPrice(p)) return '<span class="price">Consultar precio</span>';
    return `<span class="price">${money(p.precio)}</span>` + (p.precioAntes > p.precio ? `<span class="old">${money(p.precioAntes)}</span>` : '');
  }
  function badgesHtml(p) {
    const b = [];
    if (p.stock === 0) b.push('<span class="badge out">Agotado</span>');
    else {
      if (hasPrice(p) && p.precioAntes > p.precio) b.push(`<span class="badge sale">-${Math.round((1 - p.precio / p.precioAntes) * 100)}%</span>`);
      if (p.nuevo) b.push('<span class="badge">Nuevo</span>');
      if (typeof p.stock === 'number' && p.stock > 0 && p.stock <= 3) b.push(`<span class="badge">¡Quedan ${p.stock}!</span>`);
    }
    return b.length ? `<span class="badges">${b.join('')}</span>` : '';
  }
  function paintGrid() {
    const list = visible();
    if (!list.length) {
      $('#grid').innerHTML = `<p class="empty">${ui.favOnly ? 'Todavía no marcaste favoritas. Toca el ♡ de una cartera para guardarla.' : ui.q ? 'No encontramos carteras con «' + esc(ui.q) + '».' : 'Pronto tendremos carteras en esta categoría.'}</p>`;
      return;
    }
    $('#grid').innerHTML = list.map(p => {
      const out = p.stock === 0, multi = (p.colores || []).length > 1, n = inBag(p.id);
      const f = p.fotos || [];
      return `<article class="card${out ? ' out' : ''}">
        <div style="position:relative">
          <button class="ph" type="button" data-open="${esc(p.id)}" aria-label="Ver ${esc(p.nombre)}">
            ${f[0] ? `<img src="${esc(f[0])}" alt="${esc(p.nombre)}" loading="lazy">` : ''}${f[1] ? `<img class="alt" src="${esc(f[1])}" alt="" loading="lazy">` : ''}${badgesHtml(p)}
          </button>
          <button class="fav" type="button" data-fav="${esc(p.id)}" aria-pressed="${!!favs[p.id]}" aria-label="Guardar ${esc(p.nombre)} en favoritas">${heart}</button>
        </div>
        <div class="info">
          ${p.categoria ? `<span class="cat">${esc(p.categoria)}</span>` : ''}
          <h3><a href="${esc(pagina(p))}" data-open="${esc(p.id)}">${esc(p.nombre)}</a></h3>
          <div class="prices">${priceHtml(p)}</div>
        </div>
        ${out ? '<button class="btn" type="button" disabled>Agotado</button>'
          : multi ? `<button class="btn line" type="button" data-open="${esc(p.id)}">Elegir color</button>`
          : `<button class="btn ${n ? 'added' : ''}" type="button" data-add="${esc(p.id)}">${n ? 'En tu bolsa ♡ (' + n + ')' : 'Agregar a la bolsa'}</button>`}
      </article>`;
    }).join('');
  }
  $('#grid').addEventListener('click', e => {
    const o = e.target.closest('[data-open]'), f = e.target.closest('[data-fav]'), a = e.target.closest('[data-add]');
    if (f) {
      const id = f.dataset.fav; if (favs[id]) delete favs[id]; else favs[id] = 1;
      f.setAttribute('aria-pressed', !!favs[id]); save('scarlet-favs', favs);
      toast(favs[id] ? 'Guardada en favoritas ♡' : 'Quitada de favoritas');
      if (ui.favOnly) paintGrid();
    } else if (a) {
      const p = P.find(x => x.id === a.dataset.add); addToBag(p, (p.colores || [])[0] || '', 1);
    } else if (o) {
      if (o.tagName === 'A') { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault() }   // permite abrir en otra pestaña
      openFicha(o.dataset.open);
    }
  });

  /* ---------- ficha ---------- */
  const fd = $('#ficha'); let cur = null, curColor = '', curQty = 1;
  if (typeof fd.showModal !== 'function') {          // Safari antiguo sin <dialog>
    fd.showModal = () => { fd.setAttribute('open', ''); fd.classList.add('dlg-fb'); document.body.style.overflow = 'hidden' };
    fd.close = () => { if (!fd.hasAttribute('open')) return; fd.removeAttribute('open'); fd.classList.remove('dlg-fb'); document.body.style.overflow = ''; fd.dispatchEvent(new Event('close')) };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fd.close() });
  }
  const isOpen = () => fd.hasAttribute('open');
  function maxFor(p, color) {
    if (perColor(p)) { const v = colorStock(p, color); return v === null ? 99 : Math.max(0, v - inBagColor(p.id, color)) }
    if (typeof p.stock !== 'number') return 99; return Math.max(0, p.stock - inBag(p.id));
  }
  // posición de la foto que corresponde a un color (asignada en el panel; si no hay ninguna asignada,
  // y hay tantas fotos como colores, el 1.er color usa la 1.ª foto, el 2.º la 2.ª, etc.)
  function photoForColor(p, color) {
    const fotos = p.fotos || [], cs = p.colores || [], map = p.colorFotos || {};
    if (map[color]) { const i = fotos.indexOf(map[color]); if (i >= 0) return i }
    if (!Object.keys(map).length && cs.length > 1 && fotos.length >= cs.length) return cs.indexOf(color);
    return -1;
  }
  function openFicha(id) {
    const p = P.find(x => x.id === id); if (!p) return;
    cur = p; curColor = (p.colores || []).find(c => !colorOut(p, c)) || (p.colores || [])[0] || ''; curQty = 1;
    $('#fCat').textContent = p.categoria || '';
    $('#fTitle').textContent = p.nombre;
    $('#fPrices').innerHTML = priceHtml(p);
    $('#fDesc').textContent = p.descripcion || '';
    $('#fDet').innerHTML = (p.detalles || []).map(d => `<li>${esc(d)}</li>`).join('');
    $('#fDet').hidden = !(p.detalles || []).length;
    const fotos = p.fotos || [];
    $('#fThumbs').innerHTML = fotos.length > 1 ? fotos.map((f, i) => `<button type="button" data-i="${i}" aria-label="Foto ${i + 1}" aria-current="${i === 0}"><img src="${esc(f)}" alt=""></button>`).join('') : '';
    const cs = p.colores || [];
    $('#fColorsBox').hidden = !cs.length;
    $('#fColors').innerHTML = cs.map(c => { const on = c === curColor, o = colorOut(p, c); return `<button class="chip${o ? ' out' : ''}" type="button" role="radio" aria-checked="${on}" aria-pressed="${on}" data-c="${esc(c)}">${esc(c)}${o ? '<small> · agotado</small>' : ''}</button>` }).join('');
    showPhoto(Math.max(0, photoForColor(p, curColor)));
    paintQty();
    if (!isOpen()) fd.showModal();
    history.replaceState(null, '', '#producto-' + p.id);
  }
  function showPhoto(i) {
    const f = (cur.fotos || [])[i];
    if ($('#fImg').getAttribute('src') !== f) { $('#fImg').classList.remove('swap'); void $('#fImg').offsetWidth; $('#fImg').classList.add('swap') }
    $('#fImg').src = f || ''; $('#fImg').alt = cur.nombre + (f ? ', foto ' + (i + 1) : '');
    $('#fImg').hidden = !f;
    $('#fThumbs').querySelectorAll('button').forEach(b => b.setAttribute('aria-current', +b.dataset.i === i));
  }
  function paintQty() {
    const max = maxFor(cur, curColor), pc = perColor(cur), cs = colorStock(cur, curColor);
    const agotado = pc ? cs === 0 : cur.stock === 0, out = agotado || max === 0;
    curQty = Math.min(Math.max(1, curQty), Math.max(1, max));
    $('#fQty').textContent = curQty;
    $('#fMinus').disabled = curQty <= 1; $('#fPlus').disabled = curQty >= max;
    const conLimite = pc ? typeof cs === 'number' : typeof cur.stock === 'number';
    $('#fStock').textContent = agotado ? (pc ? `Agotado en ${curColor}` : 'Agotado')
      : conLimite ? (max ? (pc ? `Disponibles en ${curColor}: ${max}` : `Disponibles: ${max}`) : 'Ya tienes todas las disponibles en tu bolsa') : '';
    $('#fAdd').disabled = out;
    $('#fAdd').textContent = agotado ? (pc ? `Agotado en ${curColor}` : 'Agotado') : 'Agregar a la bolsa';
  }
  $('#fThumbs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showPhoto(+b.dataset.i) });
  $('#fColors').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; curColor = b.dataset.c;
    $('#fColors').querySelectorAll('button').forEach(x => { const on = x === b; x.setAttribute('aria-checked', on); x.setAttribute('aria-pressed', on) });
    curQty = 1; paintQty();
    const i = photoForColor(cur, curColor);
    if (i >= 0) { showPhoto(i); const t = $('#fThumbs').querySelector(`[data-i="${i}"]`); if (t && t.scrollIntoView) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
  });
  $('#fMinus').addEventListener('click', () => { curQty--; paintQty() });
  $('#fPlus').addEventListener('click', () => { curQty++; paintQty() });
  $('#fAdd').addEventListener('click', () => { addToBag(cur, curColor, curQty); fd.close() });
  $('#fClose').addEventListener('click', () => fd.close());
  fd.addEventListener('click', e => { if (e.target === fd) fd.close() });
  fd.addEventListener('close', () => { if (location.hash.startsWith('#producto-')) history.replaceState(null, '', location.pathname + location.search) });
  $('#fShare').addEventListener('click', async () => {
    const url = new URL(pagina(cur), location.origin + location.pathname).href;
    try { if (navigator.share) await navigator.share({ title: cur.nombre, url }); else { await navigator.clipboard.writeText(url); toast('Enlace copiado ♡') } }
    catch (e) { if (e.name !== 'AbortError') toast(url) }
  });
  function openFromHash() { const m = location.hash.match(/^#producto-(.+)$/); if (m) openFicha(decodeURIComponent(m[1])) }
  addEventListener('hashchange', openFromHash);

  /* ---------- bolsa ---------- */
  function addToBag(p, color, qty) {
    if (p.stock === 0 || colorOut(p, color)) return;
    const max = maxFor(p, color);
    if (max <= 0) { toast('Ya tienes todas las unidades disponibles' + (perColor(p) ? ' en ' + color : '')); return }
    qty = Math.min(qty, max);
    const l = bag.find(x => x.id === p.id && x.color === color);
    if (l) l.qty += qty; else bag.push({ id: p.id, color, qty });
    save('scarlet-bag-v2', bag); paintBag(); paintGrid(); paintCount(true);
    toast(p.nombre + (color && (p.colores || []).length > 1 ? ' (' + color + ')' : '') + ' se agregó a tu bolsa ♡');
  }
  function paintCount(pop) {
    const c = $('#count'); c.textContent = bag.reduce((s, l) => s + l.qty, 0);
    if (pop) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop') }
  }
  function totalText() {
    const noPrice = bag.some(l => !hasPrice(P.find(p => p.id === l.id)));
    const t = bag.reduce((s, l) => { const p = P.find(x => x.id === l.id); return s + (hasPrice(p) ? p.precio * l.qty : 0) }, 0);
    return noPrice ? (t ? money(t) + ' + a consultar' : 'A consultar') : money(t);
  }
  function paintBag() {
    $('#items').innerHTML = bag.length ? bag.map((l, i) => {
      const p = P.find(x => x.id === l.id), canMore = maxFor(p, l.color) > 0;
      const ci = photoForColor(p, l.color);
      return `<div class="li"><img src="${esc((p.fotos || [])[ci >= 0 ? ci : 0] || '')}" alt="">
        <div><b>${esc(p.nombre)}</b><span class="note">${l.color && (p.colores || []).length > 1 ? esc(l.color) + ' · ' : ''}${hasPrice(p) ? money(p.precio * l.qty) : 'Precio a consultar'}</span>
          <div class="qty"><button type="button" data-dec="${i}" aria-label="Quitar una">−</button><span>${l.qty}</span><button type="button" data-inc="${i}" aria-label="Agregar una" ${canMore ? '' : 'disabled'}>+</button></div></div>
        <button class="rm" type="button" data-rm="${i}">Quitar</button></div>`;
    }).join('') : '<p class="empty">Tu bolsa está vacía.<br>¡Elige tu cartera favorita! ♡</p>';
    $('#total').textContent = totalText();
    $('#checkout').hidden = !bag.length;
  }
  $('#items').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.inc) bag[+b.dataset.inc].qty++;
    if (b.dataset.dec) { const l = bag[+b.dataset.dec]; l.qty--; if (l.qty < 1) bag.splice(+b.dataset.dec, 1) }
    if (b.dataset.rm) bag.splice(+b.dataset.rm, 1);
    save('scarlet-bag-v2', bag); paintBag(); paintGrid(); paintCount();
  });
  let lastFocus = null;
  function openBag() { lastFocus = document.activeElement; $('#drawer').classList.add('on'); $('#shade').classList.add('on'); $('#openBag').setAttribute('aria-expanded', 'true'); document.body.style.overflow = 'hidden'; setTimeout(() => $('#closeBag').focus(), 50) }
  function closeBag() { $('#drawer').classList.remove('on'); $('#shade').classList.remove('on'); $('#openBag').setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; lastFocus && lastFocus.focus() }
  $('#openBag').addEventListener('click', openBag);
  $('#closeBag').addEventListener('click', closeBag);
  $('#shade').addEventListener('click', closeBag);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#drawer').classList.contains('on')) closeBag() });

  $('#checkout').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#fName').value.trim(), city = $('#fCity').value, addr = $('#fAddr').value.trim();
    if (!name) { $('#err').textContent = 'Escribe tu nombre.'; $('#fName').focus(); return }
    const pago = $('#fPay').value;
    if ((S.pagos || []).length && !pago) { $('#err').textContent = 'Elige una forma de pago.'; $('#fPay').focus(); return }
    if (!S.whatsapp) { $('#err').textContent = 'La tienda todavía no configuró su WhatsApp. Escríbenos por Instagram.'; return }
    $('#err').textContent = '';
    const lines = bag.map(l => { const p = P.find(x => x.id === l.id); return `• ${p.nombre}${l.color ? ' (' + l.color + ')' : ''} x${l.qty}${hasPrice(p) ? ' — ' + money(p.precio * l.qty) : ''}` });
    const note = $('#fNote').value.trim();
    const msg = `¡Hola ${S.nombre || 'Scarlet'}! ♡ Quiero hacer un pedido:\n\n${lines.join('\n')}\n\nTotal: ${totalText()}\nNombre: ${name}\nEntrega: ${[city, addr].filter(Boolean).join(', ')}\nPago: ${pago || '-'}` + (note ? `\nNota: ${note}` : '');
    const url = 'https://wa.me/' + String(S.whatsapp).replace(/\D/g, '') + '?text=' + encodeURIComponent(msg);
    const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (touch) { location.href = url; return }                // celular: abre la app de WhatsApp
    const w = window.open(url, '_blank');                     // computadora: WhatsApp Web en otra pestaña
    if (w) w.opener = null; else location.href = url;         // si el navegador bloquea la pestaña
  });

  // si una foto no carga, se muestra un fondo rosa con corazón en vez del ícono roto
  document.addEventListener('error', e => {
    const img = e.target;
    if (img.tagName !== 'IMG' || img.dataset.failed) return;
    img.dataset.failed = '1'; console.warn('No cargó la foto:', img.src);
    img.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 50'%3E%3Crect width='40' height='50' fill='%23ffe4ec'/%3E%3Cpath d='M20 32s-7-4.4-9-8.4C9.6 20.5 11.5 17 14.8 17c2 0 3.6 1.2 4.4 2.6h1.6c.8-1.4 2.4-2.6 4.4-2.6 3.3 0 5.2 3.5 3.8 6.6-2 4-9 8.4-9 8.4z' fill='%23f9c9d6'/%3E%3C/svg%3E";
  }, true);

  addEventListener('scroll', () => $('#head').classList.toggle('scrolled', scrollY > 10), { passive: true });
  init();
})();

/* Scarlet Bag Store — panel de administración con Supabase
   Inicio de sesión con correo y contraseña (Supabase Auth).
   Productos en la tabla «productos», fotos en el bucket de Storage y datos de la tienda en la tabla «ajustes». */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
  const SKEY = 'scarlet-sb-session';

  let CFG = null;        // {url, key, tabla, bucket}
  let session = null;    // {access_token, refresh_token, expires_at, email}
  let productos = [];
  let store = {};        // datos de la tienda (data/store.json + tabla ajustes)

  /* ---------- utilidades ---------- */
  function setStatus(t, ok) { const s = $('#status'); s.textContent = t || ''; s.className = 'status ' + (t ? (ok ? 'ok' : 'bad') : '') }
  const money = n => (store.moneda || 'RD$') + ' ' + Number(n).toLocaleString('es-DO', { maximumFractionDigits: 2 });
  function slug(s) { return String(s || 'cartera').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'cartera' }
  function imgUrl(f) {
    f = String(f || '').trim();
    if (/^https?:\/\//.test(f)) return f;
    if (/^(\.\/)?img\//.test(f)) return f.replace(/^\.\//, '');
    f = f.replace(new RegExp('^/?(' + CFG.bucket + '/)?'), '');
    return `${CFG.url}/storage/v1/object/public/${encodeURIComponent(CFG.bucket)}/${f.split('/').map(encodeURIComponent).join('/')}`;
  }
  function friendly(e) {
    const m = String(e && e.message || '');
    if (e instanceof TypeError) return 'No hay conexión con Supabase. Revisa tu internet e inténtalo de nuevo.';
    if ((e && e.code === 'invalid_credentials') || /invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
    if ((e && e.code === 'email_not_confirmed') || /email not confirmed/i.test(m)) return 'Este correo todavía no está confirmado. En Supabase → Authentication → Users, créalo con «Auto Confirm User».';
    if ((e && e.sinPermiso) || /row-level security|permission denied|Unauthorized/i.test(m) || (e && e.code === '42501')) return 'Tu usuario no tiene permiso de administradora. Revisa que tu correo esté en la tabla «admins» y que hayas ejecutado el SQL de permisos.';
    const col = m.match(/could not find the '([^']+)' column/i);
    if (col) return `Falta la columna «${col[1]}» en la tabla de productos. Ejecuta en Supabase → SQL Editor: alter table productos add column if not exists ${col[1]} jsonb default '{}'::jsonb;`;
    if ((e && (e.code === '42P01' || e.code === 'PGRST205')) || /does not exist|could not find the table/i.test(m)) return 'Falta una tabla en Supabase (' + m + '). Ejecuta el SQL de configuración.';
    if ((e && e.status === 413) || /too large|exceeded/i.test(m)) return 'La foto es demasiado grande.';
    if (e && e.authLost) return 'Tu sesión venció. Vuelve a entrar.';
    return 'Error: ' + (m || 'desconocido');
  }

  /* ---------- sesión ---------- */
  async function authReq(grant, body) {
    const r = await fetch(`${CFG.url}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: CFG.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || j.msg || j.message || ('HTTP ' + r.status)); e.status = r.status; e.code = j.error_code || j.error; throw e }
    return j;
  }
  function setSession(j) {
    session = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, email: (j.user && j.user.email) || (session && session.email) || '' };
    try { localStorage.setItem(SKEY, JSON.stringify(session)) } catch (e) {}
  }
  async function token() {
    if (!session) throw Object.assign(new Error('sin sesión'), { authLost: true });
    if (Date.now() > session.expires_at - 60000) {
      try { setSession(await authReq('refresh_token', { refresh_token: session.refresh_token })) }
      catch (e) { showLogin('Tu sesión venció. Vuelve a entrar.'); throw Object.assign(new Error('sesión vencida'), { authLost: true }) }
    }
    return session.access_token;
  }
  async function headers(extra) { return { apikey: CFG.key, Authorization: 'Bearer ' + await token(), ...(extra || {}) } }

  /* ---------- base de datos (PostgREST) ---------- */
  async function db(path, { method = 'GET', body, prefer } = {}, retry = true) {
    const h = await headers(body !== undefined ? { 'Content-Type': 'application/json' } : {});
    if (prefer) h.Prefer = prefer;
    const r = await fetch(`${CFG.url}/rest/v1/${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null } catch (e) {}
    if (r.status === 401 && retry && /jwt expired/i.test(t)) { session.expires_at = 0; return db(path, { method, body, prefer }, false) }
    if (!r.ok) { const e = new Error((j && (j.message || j.msg)) || ('HTTP ' + r.status)); e.status = r.status; e.code = j && j.code; throw e }
    return j;
  }
  // con seguridad por filas, un cambio sin permiso no da error: simplemente no afecta ninguna fila
  const mustAffect = rows => { if (!Array.isArray(rows) || !rows.length) throw Object.assign(new Error('sin permiso'), { sinPermiso: true }); return rows };

  /* ---------- fotos (Storage) ---------- */
  const objPath = p => p.split('/').map(encodeURIComponent).join('/');
  async function upload(path, blob) {
    const r = await fetch(`${CFG.url}/storage/v1/object/${encodeURIComponent(CFG.bucket)}/${objPath(path)}`, {
      method: 'POST', headers: await headers({ 'Content-Type': blob.type || 'image/jpeg', 'x-upsert': 'false', 'cache-control': 'max-age=31536000' }), body: blob
    });
    if (!r.ok) { let j = {}; try { j = await r.json() } catch (e) {} const e = new Error(j.message || j.error || ('HTTP ' + r.status)); e.status = +j.statusCode || r.status; throw e }
  }
  async function removeFiles(paths) {
    paths = paths.filter(p => p && !/^https?:|^(\.\/)?img\//.test(p));
    if (!paths.length) return;
    try { await fetch(`${CFG.url}/storage/v1/object/${encodeURIComponent(CFG.bucket)}`, { method: 'DELETE', headers: await headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: paths }) }) } catch (e) {}
  }
  async function shrink(file, max = 1400) {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('No se pudo preparar la foto')), 'image/jpeg', 0.85));
  }

  /* ---------- arranque ---------- */
  async function start() {
    try {
      const r = await fetch('data/store.json?v=' + Date.now(), { cache: 'no-store' });
      store = await r.json();
      const sb = store.supabase || {};
      if (!sb.url || !sb.key) throw new Error('falta la conexión con Supabase en data/store.json');
      CFG = { url: sb.url.replace(/\/+$/, ''), key: sb.key, tabla: sb.tabla || 'productos', bucket: sb.bucket || 'fotos' };
    } catch (e) { $('#boot').textContent = 'No se pudo cargar la configuración: ' + e.message; return }
    try { session = JSON.parse(localStorage.getItem(SKEY) || 'null') } catch (e) { session = null }
    $('#boot').hidden = true;
    if (session) { try { await enter() } catch (e) { showLogin(friendly(e)) } }
    else showLogin();
  }
  function showLogin(msg) {
    session = null; try { localStorage.removeItem(SKEY) } catch (e) {}
    $('#login').hidden = false; $('#tabs').hidden = true; $('#logout').hidden = true; $('#who').textContent = '';
    $('#tabProductos').hidden = true; $('#tabTienda').hidden = true;
    $('#lErr').textContent = msg || ''; setStatus('');
  }
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('#lEmail').value.trim(), password = $('#lPass').value;
    if (!email || !password) { $('#lErr').textContent = 'Escribe tu correo y tu contraseña.'; return }
    $('#lBtn').disabled = true; $('#lBtn').textContent = 'Entrando…'; $('#lErr').textContent = '';
    try { setSession(await authReq('password', { email, password })); await enter(); $('#lPass').value = '' }
    catch (err) { showLogin(friendly(err)) }
    $('#lBtn').disabled = false; $('#lBtn').textContent = 'Entrar';
  });
  async function enter() {
    const admins = await db('admins?select=email');   // solo devuelve tu fila si eres administradora
    if (!admins || !admins.length) { const em = session && session.email; showLogin(`La cuenta ${em || ''} no está registrada como administradora. Agrega tu correo a la tabla «admins».`); return }
    $('#login').hidden = true; $('#tabs').hidden = false; $('#logout').hidden = false; $('#who').textContent = session.email;
    showTab('productos');
    await Promise.all([loadProducts(), loadStore()]);
  }
  $('#logout').addEventListener('click', async () => {
    try { await fetch(`${CFG.url}/auth/v1/logout`, { method: 'POST', headers: await headers() }) } catch (e) {}
    showLogin();
  });

  /* ---------- pestañas ---------- */
  function showTab(t) {
    $('#tabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
    $('#tabProductos').hidden = t !== 'productos'; $('#tabTienda').hidden = t !== 'tienda'; setStatus('');
  }
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab) });
  function confirmInline(btn, text) {
    if (btn.dataset.armed) { delete btn.dataset.armed; return true }
    const old = btn.textContent; btn.dataset.armed = '1'; btn.textContent = text; btn.classList.add('confirm');
    setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = old; btn.classList.remove('confirm') } }, 3500);
    return false;
  }

  /* ---------- productos ---------- */
  async function loadProducts() {
    $('#plist').innerHTML = '<p class="muted">Cargando productos…</p>';
    try { productos = await db(`${CFG.tabla}?select=*&order=orden.asc,id.asc`) || []; paintList() }
    catch (e) { $('#plist').innerHTML = `<p class="err">${esc(friendly(e))}</p>` }
  }
  function paintList() {
    const ps = productos;
    const agot = ps.filter(p => p.stock === 0).length, uds = ps.reduce((s, p) => s + (typeof p.stock === 'number' ? p.stock : 0), 0);
    $('#pCount').textContent = ps.length + (ps.length === 1 ? ' producto' : ' productos') + ' · ' + ps.filter(p => p.activo !== false).length + ' visibles'
      + ' · ' + uds + (uds === 1 ? ' unidad' : ' unidades') + ' en stock' + (agot ? ' · ' + agot + (agot === 1 ? ' agotada' : ' agotadas') : '');
    $('#plist').innerHTML = ps.length ? ps.map((p, i) => {
      const f = (p.fotos || [])[0] || p.img;
      return `<div class="prow ${p.activo === false ? 'off' : ''}">
        ${f ? `<img src="${esc(imgUrl(f))}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
        <div><b>${esc(p.nombre)}</b>
          <div class="meta">${esc(p.categoria || 'Sin categoría')} · ${p.precio !== null && p.precio !== undefined ? money(p.precio) : 'Consultar precio'}${(p.colores || []).length ? ' · ' + esc(p.colores.join(', ')) : ''}${p.activo === false ? ' · Oculto' : ''}</div>
          ${stockCtl(p, i)}</div>
        <div class="acts">
          <button class="sbtn" type="button" data-act="up" data-i="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="sbtn" type="button" data-act="down" data-i="${i}" aria-label="Bajar" ${i === ps.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="sbtn ${p.stock === 0 ? '' : 'danger'}" type="button" data-act="out" data-i="${i}">${p.stock === 0 ? 'Hay stock' : (multiColor(p) ? 'Agotar todos' : 'Agotado')}</button>
          <button class="sbtn" type="button" data-act="vis" data-i="${i}">${p.activo === false ? 'Mostrar' : 'Ocultar'}</button>
          <button class="sbtn" type="button" data-act="dup" data-i="${i}">Duplicar</button>
          <button class="sbtn" type="button" data-act="edit" data-i="${i}">Editar</button>
          <button class="sbtn danger" type="button" data-act="del" data-i="${i}">Eliminar</button>
        </div></div>`;
    }).join('') : '<p class="muted">Todavía no hay productos. Agrega el primero ♡</p>';
  }
  const multiColor = p => (p.colores || []).length >= 2;
  const colorMap = p => (p.stock_colores && typeof p.stock_colores === 'object') ? p.stock_colores : {};
  // total a partir del stock de cada color: si algún color no tiene número, la cartera queda «sin control» (null)
  function totalFrom(colores, map) {
    const keys = colores.filter(c => typeof map[c] === 'number');
    if (!keys.length || keys.length < colores.length) return keys.length ? null : undefined;
    return keys.reduce((s, c) => s + map[c], 0);
  }
  function stockCtl(p, i) {
    if (!multiColor(p)) return `<div class="stockctl">
            <span>Stock</span>
            <button type="button" data-st="-1" data-i="${i}" aria-label="Restar una unidad de ${esc(p.nombre)}" ${!(p.stock > 0) ? 'disabled' : ''}>−</button>
            <input type="number" min="0" step="1" inputmode="numeric" data-sti="${i}" value="${typeof p.stock === 'number' ? p.stock : ''}" placeholder="—" aria-label="Stock de ${esc(p.nombre)}">
            <button type="button" data-st="1" data-i="${i}" aria-label="Sumar una unidad de ${esc(p.nombre)}">+</button>
            <span class="stockmsg" data-stm="${i}">${stockLabel(p.stock)}</span>
          </div>`;
    const m = colorMap(p), sel = p.colores[0];
    drafts[p.id] = { sel, map: { ...m } };
    return `<div class="stockctl percolor" data-pci="${i}">
            <label class="csel">Stock de <select data-csel="${i}" aria-label="Elegir color de ${esc(p.nombre)}">${p.colores.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></label>
            <span class="cstep">
              <button type="button" data-cstep="-1" data-i="${i}" aria-label="Restar una unidad" ${!(m[sel] > 0) ? 'disabled' : ''}>−</button>
              <input type="number" min="0" step="1" inputmode="numeric" data-cval="${i}" value="${typeof m[sel] === 'number' ? m[sel] : ''}" placeholder="—" aria-label="Unidades del color elegido">
              <button type="button" data-cstep="1" data-i="${i}" aria-label="Sumar una unidad">+</button>
            </span>
            <button type="button" class="sbtn csave" data-csave="${i}" disabled>Guardar</button>
            <div class="csum" data-csum="${i}">${colorSummary(p.colores, m)}</div>
            <span class="stockmsg" data-stm="${i}">${totalLabel(p)}</span>
          </div>`;
  }
  const drafts = {};   // cambios de stock por color aún sin guardar, por producto
  function colorSummary(colores, m) {
    return colores.map(c => { const v = m[c]; const t = `${esc(c)}: <b>${typeof v === 'number' ? v : '—'}</b>`; return v === 0 ? `<span class="agot">${t}</span>` : t }).join(' · ');
  }
  function paintDraft(i, dirty) {
    const p = productos[i], d = drafts[p.id], v = d.map[d.sel], box = $(`[data-pci="${i}"]`);
    box.querySelector('[data-cval]').value = typeof v === 'number' ? v : '';
    box.querySelector('[data-cstep="-1"]').disabled = !(v > 0);
    box.querySelector('[data-csum]').innerHTML = colorSummary(p.colores, d.map);
    box.querySelector('[data-csave]').disabled = !dirty;
    box.classList.toggle('dirty', !!dirty);
    if (dirty) box.querySelector('[data-stm]').innerHTML = '<span class="pocas">Cambios sin guardar</span>';
  }
  const isDirty = p => JSON.stringify(drafts[p.id].map) !== JSON.stringify(colorMap(p));
  $('#plist').addEventListener('change', e => {
    const sel = e.target.closest('[data-csel]');
    if (sel) { const i = +sel.dataset.csel; drafts[productos[i].id].sel = sel.value; paintDraft(i, isDirty(productos[i])); }
  });
  $('#plist').addEventListener('input', e => {
    const inp = e.target.closest('[data-cval]'); if (!inp) return;
    const i = +inp.dataset.cval, d = drafts[productos[i].id], v = inp.value.trim();
    if (v === '') delete d.map[d.sel]; else d.map[d.sel] = Math.max(0, Math.floor(Number(v)) || 0);
    const box = $(`[data-pci="${i}"]`);
    box.querySelector('[data-csum]').innerHTML = colorSummary(productos[i].colores, d.map);
    box.querySelector('[data-cstep="-1"]').disabled = !(d.map[d.sel] > 0);
    box.querySelector('[data-csave]').disabled = !isDirty(productos[i]); box.classList.toggle('dirty', isDirty(productos[i]));
    box.querySelector('[data-stm]').innerHTML = isDirty(productos[i]) ? '<span class="pocas">Cambios sin guardar</span>' : totalLabel(productos[i]);
  });
  $('#plist').addEventListener('keydown', e => { if (e.target.matches('[data-cval]') && e.key === 'Enter') { e.preventDefault(); $(`[data-csave="${e.target.dataset.cval}"]`).click() } });
  $('#plist').addEventListener('click', async e => {
    const st = e.target.closest('[data-cstep]'), sv = e.target.closest('[data-csave]');
    if (!st && !sv) return;
    e.stopImmediatePropagation();
    if (st) {
      const i = +st.dataset.i, d = drafts[productos[i].id], cur = d.map[d.sel];
      d.map[d.sel] = Math.max(0, (typeof cur === 'number' ? cur : 0) + +st.dataset.cstep);
      paintDraft(i, isDirty(productos[i])); return;
    }
    const i = +sv.dataset.csave, p = productos[i], d = drafts[p.id];
    sv.disabled = true; sv.textContent = 'Guardando…';
    const map = {}; p.colores.forEach(c => { if (typeof d.map[c] === 'number') map[c] = d.map[c] });
    const t = totalFrom(p.colores, map), total = t === undefined ? null : t;
    try {
      mustAffect(await db(`${CFG.tabla}?id=eq.${p.id}`, { method: 'PATCH', body: { stock_colores: map, stock: total }, prefer: 'return=representation' }));
      p.stock_colores = map; p.stock = total; d.map = { ...map };
      paintDraft(i, false);
      $(`[data-stm="${i}"]`).innerHTML = totalLabel(p) + ' <span class="ok">✓ guardado</span>';
      const out = sv.closest('.prow').querySelector('[data-act="out"]'); out.textContent = p.stock === 0 ? 'Hay stock' : 'Agotar todos'; out.classList.toggle('danger', p.stock !== 0);
      paintCount();
    } catch (err) { setStatus(friendly(err)); sv.disabled = false }
    sv.textContent = 'Guardar';
  }, true);
  function totalLabel(p) {
    const m = colorMap(p), agot = (p.colores || []).filter(c => m[c] === 0);
    const base = typeof p.stock === 'number' ? `Total: <b>${p.stock}</b>` : 'Total: sin control';
    return base + (p.stock === 0 ? ' · <b class="agot">Agotado</b>' : agot.length ? ` · <b class="agot">Agotado en ${esc(agot.join(', '))}</b>` : '');
  }
  async function saveStock(p) {
    try {
      const body = multiColor(p) ? { stock_colores: colorMap(p), stock: p.stock } : { stock: p.stock };
      mustAffect(await db(`${CFG.tabla}?id=eq.${p.id}`, { method: 'PATCH', body, prefer: 'return=representation' }));
      const i = productos.indexOf(p), m = $(`[data-stm="${i}"]`);
      if (m) m.innerHTML = (multiColor(p) ? totalLabel(p) : stockLabel(p.stock)) + ' <span class="ok">✓ guardado</span>';
      paintCount();
    } catch (e) { setStatus(friendly(e)); await loadProducts() }
  }
  function stockLabel(s) { return s === 0 ? '<b class="agot">Agotado</b>' : typeof s === 'number' ? (s <= 3 ? `<b class="pocas">¡Quedan ${s}!</b>` : 'Disponible') : 'Sin control' }
  // guardar stock desde la lista (con − / + o escribiendo el número)
  const stockTimers = {};
  function setStockLocal(i, val) {
    const p = productos[i]; p.stock = val;
    const row = $(`[data-sti="${i}"]`).closest('.prow');
    $(`[data-sti="${i}"]`).value = val === null ? '' : val;
    row.querySelector('[data-st="-1"]').disabled = !(val > 0);
    row.querySelector('[data-stm]').innerHTML = stockLabel(val) + ' <span class="muted">· guardando…</span>';
    const out = row.querySelector('[data-act="out"]'); out.textContent = val === 0 ? 'Hay stock' : 'Agotado'; out.classList.toggle('danger', val !== 0);
    clearTimeout(stockTimers[p.id]);
    stockTimers[p.id] = setTimeout(() => saveStock(p), 600);
  }
  function paintCount() {
    const ps = productos, agot = ps.filter(p => p.stock === 0).length, uds = ps.reduce((s, p) => s + (typeof p.stock === 'number' ? p.stock : 0), 0);
    $('#pCount').textContent = ps.length + (ps.length === 1 ? ' producto' : ' productos') + ' · ' + ps.filter(p => p.activo !== false).length + ' visibles'
      + ' · ' + uds + (uds === 1 ? ' unidad' : ' unidades') + ' en stock' + (agot ? ' · ' + agot + (agot === 1 ? ' agotada' : ' agotadas') : '');
  }
  $('#plist').addEventListener('click', e => {
    const b = e.target.closest('[data-st]'); if (!b) return;
    e.stopImmediatePropagation();
    const i = +b.dataset.i, cur = productos[i].stock;
    setStockLocal(i, Math.max(0, (typeof cur === 'number' ? cur : 0) + +b.dataset.st));
  }, true);
  $('#plist').addEventListener('change', e => {
    const inp = e.target.closest('[data-sti]'); if (!inp) return;
    const v = inp.value.trim(); setStockLocal(+inp.dataset.sti, v === '' ? null : Math.max(0, Math.floor(Number(v)) || 0));
  });
  $('#plist').addEventListener('keydown', e => { if (e.target.matches('[data-sti]') && e.key === 'Enter') { e.preventDefault(); e.target.blur() } });
  const unusedOwnPhotos = (paths, exceptId) => paths.filter(f => /^productos\//.test(f) && !productos.some(p => p.id !== exceptId && (p.fotos || []).includes(f)));
  function rowFrom(p) {
    const keys = ['nombre', 'descripcion', 'categoria', 'precio', 'precio_antes', 'fotos', 'colores', 'detalles', 'stock', 'nuevo', 'destacado', 'activo', 'orden', 'color_fotos', 'stock_colores'];
    const o = {}; keys.forEach(k => { if (k in p) o[k] = p[k] }); return o;
  }

  $('#plist').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = +b.dataset.i, p = productos[i];
    if (b.dataset.act === 'edit') return openEditor(p);
    if (b.dataset.act === 'del' && !confirmInline(b, '¿Eliminar?')) return;
    $('#plist').querySelectorAll('button').forEach(x => x.disabled = true); setStatus('');
    try {
      switch (b.dataset.act) {
        case 'up': case 'down': {
          const arr = [...productos], j = b.dataset.act === 'up' ? i - 1 : i + 1;[arr[i], arr[j]] = [arr[j], arr[i]];
          for (let k = 0; k < arr.length; k++) if (arr[k].orden !== k + 1) mustAffect(await db(`${CFG.tabla}?id=eq.${arr[k].id}`, { method: 'PATCH', body: { orden: k + 1 }, prefer: 'return=representation' }));
          break;
        }
        case 'out': {
          if (multiColor(p) && Object.keys(colorMap(p)).length) {
            const agotar = p.stock !== 0, m = {};
            p.colores.forEach(c => { if (agotar) m[c] = 0 });
            mustAffect(await db(`${CFG.tabla}?id=eq.${p.id}`, { method: 'PATCH', body: { stock_colores: m, stock: agotar ? 0 : null }, prefer: 'return=representation' }));
            setStatus(agotar ? `«${p.nombre}» quedó agotada en todos sus colores.` : `«${p.nombre}» vuelve a estar disponible en todos los colores (sin control de unidades). Usa + para poner cuántas hay de cada color.`, true);
            break;
          }
          if (p.stock === 0) { mustAffect(await db(`${CFG.tabla}?id=eq.${p.id}`, { method: 'PATCH', body: { stock: null }, prefer: 'return=representation' })); setStatus(`«${p.nombre}» vuelve a estar disponible. Si quieres controlar cuántas quedan, edítala y pon el stock.`, true) }
          else { mustAffect(await db(`${CFG.tabla}?id=eq.${p.id}`, { method: 'PATCH', body: { stock: 0 }, prefer: 'return=representation' })); setStatus(`«${p.nombre}» ahora dice «Agotado» en la tienda.`, true) }
          break;
        }
        case 'vis': mustAffect(await db(`${CFG.tabla}?id=eq.${p.id}`, { method: 'PATCH', body: { activo: p.activo === false }, prefer: 'return=representation' })); break;
        case 'dup': {
          const c = rowFrom(p); c.nombre = p.nombre + ' (copia)'; c.activo = false;
          mustAffect(await db(CFG.tabla, { method: 'POST', body: c, prefer: 'return=representation' }));
          setStatus('Se creó una copia oculta. Edítala y márcala como visible cuando esté lista.', true); break;
        }
        case 'del': {
          mustAffect(await db(`${CFG.tabla}?id=eq.${p.id}`, { method: 'DELETE', prefer: 'return=representation' }));
          await removeFiles(unusedOwnPhotos(p.fotos || [], p.id));
          setStatus(`«${p.nombre}» se eliminó.`, true); break;
        }
      }
    } catch (err) { setStatus(friendly(err)) }
    await loadProducts();
  });

  /* ---------- editor ---------- */
  const ed = $('#ed');
  let edItem = null, edFotos = [], edNuevas = [], uploading = 0, edColorDe = {}, edStockCol = {};   // edColorDe: foto → color
  function openEditor(p) {
    edItem = p || null; edFotos = [...((p && p.fotos) || [])]; edNuevas = [];
    edColorDe = {}; Object.entries((p && p.color_fotos) || {}).forEach(([c, f]) => { if (f && !edColorDe[f]) edColorDe[f] = c });
    const v = x => x === null || x === undefined ? '' : x;
    $('#edTitle').textContent = p ? 'Editar producto' : 'Nuevo producto';
    $('#eNombre').value = p ? v(p.nombre) : '';
    $('#eCategoria').value = p ? v(p.categoria) : '';
    $('#catList').innerHTML = [...new Set([...(store.categorias || []), ...productos.map(x => x.categoria).filter(Boolean)])].map(c => `<option value="${esc(c)}">`).join('');
    $('#ePrecio').value = p ? v(p.precio) : '';
    $('#ePrecioAntes').value = p ? v(p.precio_antes) : '';
    $('#eStock').value = p ? v(p.stock) : '';
    edStockCol = { ...((p && p.stock_colores) || {}) };
    $('#eDescripcion').value = p ? v(p.descripcion) : '';
    $('#eColores').value = ((p && p.colores) || []).join('\n');
    $('#eDetalles').value = ((p && p.detalles) || []).join('\n');
    $('#eActivo').checked = !p || p.activo !== false; $('#eDestacado').checked = !!(p && p.destacado); $('#eNuevo').checked = !!(p && p.nuevo);
    $('#eErr').textContent = ''; $('#edSave').disabled = false;
    paintPhotos(); paintColorStock(); ed.showModal(); (p ? $('#eNombre') : $('#ePhotos .drop')).focus();
  }
  function paintPhotos() {
    const cs = lines($('#eColores').value);
    $('#ePhotos').innerHTML = edFotos.map((f, i) => `
      <div class="phwrap"><div class="photo"><img src="${esc(imgUrl(f))}" alt="Foto ${i + 1}">${i === 0 ? '<span class="first">Principal</span>' : ''}
        <div class="pa"><button type="button" data-pm="${i}" data-d="-1" aria-label="Mover a la izquierda" ${i === 0 ? 'disabled' : ''}>←</button>
        <button type="button" data-px="${i}" aria-label="Quitar foto">✕</button>
        <button type="button" data-pm="${i}" data-d="1" aria-label="Mover a la derecha" ${i === edFotos.length - 1 ? 'disabled' : ''}>→</button></div></div>
        ${cs.length ? `<select class="phcolor" data-pc="${esc(f)}" aria-label="Color de la foto ${i + 1}"><option value="">Color: —</option>${cs.map(c => `<option value="${esc(c)}"${edColorDe[f] === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}</div>`).join('')
      + (uploading ? `<div class="uploading" aria-live="polite">Subiendo ${uploading} foto${uploading > 1 ? 's' : ''}…</div>` : '')
      + `<label class="drop" tabindex="0" role="button" aria-label="Agregar fotos">+ Agregar fotos<br><span class="hint">o arrástralas aquí</span></label>`;
  }
  $('#ePhotos').addEventListener('change', e => { const s = e.target.closest('[data-pc]'); if (s) { if (s.value) edColorDe[s.dataset.pc] = s.value; else delete edColorDe[s.dataset.pc] } });
  let colT; $('#eColores').addEventListener('input', () => { clearTimeout(colT); colT = setTimeout(() => { paintPhotos(); paintColorStock() }, 400) });
  function paintColorStock() {
    const cs = lines($('#eColores').value), box = $('#eColorStock');
    box.hidden = cs.length < 2;
    $('#eColorStockList').innerHTML = cs.map(c => `<label class="cst"><em>${esc(c)}</em><input type="number" min="0" step="1" inputmode="numeric" data-esc="${esc(c)}" value="${typeof edStockCol[c] === 'number' ? edStockCol[c] : ''}" placeholder="—"></label>`).join('');
    syncMainStock();
  }
  function syncMainStock() {
    const cs = lines($('#eColores').value), useCol = cs.length >= 2 && cs.some(c => typeof edStockCol[c] === 'number');
    $('#eStock').disabled = useCol;
    if (useCol) { const t = totalFrom(cs, edStockCol); $('#eStock').value = typeof t === 'number' ? t : ''; $('#eStock').placeholder = 'Se calcula por color' }
    else $('#eStock').placeholder = 'Vacío = sin control';
    $('#eStockHint').textContent = useCol ? 'Es la suma del stock de cada color.' : 'Con 0 aparece «Agotado» en la tienda.';
  }
  $('#eColorStockList').addEventListener('input', e => {
    const inp = e.target.closest('[data-esc]'); if (!inp) return;
    const v = inp.value.trim(); if (v === '') delete edStockCol[inp.dataset.esc]; else edStockCol[inp.dataset.esc] = Math.max(0, Math.floor(Number(v)) || 0);
    syncMainStock();
  });
  $('#ePhotos').addEventListener('click', e => {
    const m = e.target.closest('[data-pm]'), x = e.target.closest('[data-px]');
    if (m) { const i = +m.dataset.pm, j = i + +m.dataset.d;[edFotos[i], edFotos[j]] = [edFotos[j], edFotos[i]]; paintPhotos() }
    else if (x) { delete edColorDe[edFotos[+x.dataset.px]]; edFotos.splice(+x.dataset.px, 1); paintPhotos() }
    else if (e.target.closest('.drop')) $('#eFile').click();
  });
  $('#ePhotos').addEventListener('keydown', e => { if (e.target.classList.contains('drop') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('#eFile').click() } });
  $('#ePhotos').addEventListener('dragover', e => { e.preventDefault(); const d = $('#ePhotos .drop'); d && d.classList.add('over') });
  $('#ePhotos').addEventListener('dragleave', () => { const d = $('#ePhotos .drop'); d && d.classList.remove('over') });
  $('#ePhotos').addEventListener('drop', e => { e.preventDefault(); addFiles(e.dataTransfer.files) });
  $('#eFile').addEventListener('change', e => { addFiles(e.target.files); e.target.value = '' });

  async function addFiles(files) {
    const list = [...files].filter(f => /^image\//.test(f.type));
    if (!list.length) { $('#eErr').textContent = 'Elige fotos en formato JPG, PNG o WEBP.'; return }
    $('#eErr').textContent = ''; uploading += list.length; paintPhotos(); $('#edSave').disabled = true;
    const base = slug($('#eNombre').value);
    for (const f of list) {
      try {
        const blob = await shrink(f);
        const path = `productos/${base}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.jpg`;
        await upload(path, blob);
        edFotos.push(path); edNuevas.push(path);
      } catch (err) { $('#eErr').textContent = `No se pudo subir «${f.name}». ` + friendly(err) }
      uploading--; paintPhotos();
    }
    $('#edSave').disabled = uploading > 0;
  }
  const num = v => v === '' ? null : Math.max(0, Number(v));
  function stockColores() {   // {color: unidades} solo para los colores actuales
    const cs = lines($('#eColores').value), out = {};
    if (cs.length >= 2) cs.forEach(c => { if (typeof edStockCol[c] === 'number') out[c] = edStockCol[c] });
    return out;
  }
  function colorFotos() {   // {color: foto} solo con colores que siguen en la lista
    const cs = lines($('#eColores').value), out = {};
    edFotos.forEach(f => { const c = edColorDe[f]; if (c && cs.includes(c) && !out[c]) out[c] = f });
    return out;
  }
  $('#edForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (uploading) return;
    const nombre = $('#eNombre').value.trim();
    if (!nombre) { $('#eErr').textContent = 'La cartera necesita un nombre.'; $('#eNombre').focus(); return }
    const precio = num($('#ePrecio').value), antes = num($('#ePrecioAntes').value);
    if (antes !== null && (precio === null || antes <= precio)) { $('#eErr').textContent = 'El «precio antes» debe ser mayor que el precio actual.'; return }
    const stockV = $('#eStock').value;
    const row = {
      nombre, categoria: $('#eCategoria').value.trim() || null, precio, precio_antes: antes,
      descripcion: $('#eDescripcion').value.trim() || null, colores: lines($('#eColores').value), detalles: lines($('#eDetalles').value),
      fotos: edFotos, stock: stockV === '' ? null : Math.floor(Number(stockV)),
      stock_colores: stockColores(),
      color_fotos: colorFotos(),
      nuevo: $('#eNuevo').checked, destacado: $('#eDestacado').checked, activo: $('#eActivo').checked
    };
    if (Object.keys(row.stock_colores).length) { const t = totalFrom(row.colores, row.stock_colores); row.stock = t === undefined ? null : t }
    $('#edSave').disabled = true; $('#edSave').textContent = 'Guardando…'; $('#eErr').textContent = '';
    try {
      if (edItem) {
        mustAffect(await db(`${CFG.tabla}?id=eq.${edItem.id}`, { method: 'PATCH', body: row, prefer: 'return=representation' }));
        await removeFiles(unusedOwnPhotos((edItem.fotos || []).filter(f => !edFotos.includes(f)), edItem.id));
      } else {
        row.orden = productos.length ? Math.min(...productos.map(p => p.orden || 0)) - 1 : 1;   // las nuevas aparecen primero
        mustAffect(await db(CFG.tabla, { method: 'POST', body: row, prefer: 'return=representation' }));
      }
      edNuevas = []; ed.close();
      setStatus(`«${nombre}» se guardó y ya aparece en la tienda ♡`, true);
      await loadProducts();
    } catch (err) { $('#eErr').textContent = friendly(err) }
    $('#edSave').disabled = false; $('#edSave').textContent = 'Guardar producto';
  });
  async function cancelEditor() {
    const sobrantes = edNuevas; edNuevas = []; ed.close();
    await removeFiles(sobrantes);   // fotos que se subieron pero no se guardaron
  }
  $('#edClose').addEventListener('click', cancelEditor); $('#edCancel').addEventListener('click', cancelEditor);
  ed.addEventListener('cancel', e => { e.preventDefault(); cancelEditor() });
  $('#newP').addEventListener('click', () => openEditor(null));

  /* ---------- datos de la tienda (tabla «ajustes») ---------- */
  const SF = ['nombre', 'slogan', 'heroTexto', 'moneda', 'whatsapp', 'instagram', 'barraSuperior', 'envios'];
  const SL = ['pagos', 'ciudades', 'categorias'];
  const cap = s => s[0].toUpperCase() + s.slice(1);
  async function loadStore() {
    try { const rows = await db('ajustes?select=datos&id=eq.1'); if (rows && rows[0] && rows[0].datos) Object.assign(store, rows[0].datos) }
    catch (e) { $('#storeMsg').textContent = friendly(e) }
    paintStoreForm();
  }
  function paintStoreForm() {
    SF.forEach(k => $('#s' + cap(k)).value = store[k] || '');
    SL.forEach(k => $('#s' + cap(k)).value = (store[k] || []).join('\n'));
    paintFaq();
  }
  function paintFaq() {
    $('#faqEd').innerHTML = (store.faq || []).map((f, i) => `<div class="faqrow">
      <label class="field">Pregunta<input data-fq="${i}" value="${esc(f.q)}"></label>
      <label class="field">Respuesta<textarea data-fa="${i}">${esc(f.a)}</textarea></label>
      <button class="sbtn danger" type="button" data-fdel="${i}">Quitar pregunta</button></div>`).join('');
  }
  $('#storeForm').addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.fq) store.faq[+t.dataset.fq].q = t.value;
    else if (t.dataset.fa) store.faq[+t.dataset.fa].a = t.value;
    else if (t.id && t.id[0] === 's') { const k = t.id.slice(1), key = k[0].toLowerCase() + k.slice(1); if (SL.includes(key)) store[key] = lines(t.value); else if (SF.includes(key)) store[key] = key === 'whatsapp' ? t.value.replace(/\D/g, '') : t.value.trim() }
    $('#storeMsg').textContent = 'Cambios sin guardar';
  });
  $('#sWhatsapp').addEventListener('blur', e => { e.target.value = store.whatsapp || '' });
  $('#faqEd').addEventListener('click', e => { const b = e.target.closest('[data-fdel]'); if (b && confirmInline(b, '¿Quitar?')) { store.faq.splice(+b.dataset.fdel, 1); paintFaq(); $('#storeMsg').textContent = 'Cambios sin guardar' } });
  $('#addFaq').addEventListener('click', () => { (store.faq = store.faq || []).push({ q: '', a: '' }); paintFaq(); $('#faqEd .faqrow:last-child input').focus() });
  $('#storeForm').addEventListener('submit', async e => {
    e.preventDefault();
    const b = $('#saveStore'); b.disabled = true; b.textContent = 'Guardando…';
    const datos = {}; [...SF, ...SL].forEach(k => datos[k] = store[k]);
    datos.faq = (store.faq || []).filter(f => f.q.trim() && f.a.trim());
    try {
      mustAffect(await db('ajustes', { method: 'POST', body: { id: 1, datos, actualizado: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=representation' }));
      store.faq = datos.faq; paintFaq();
      $('#storeMsg').textContent = '¡Guardado! Ya se ve en la tienda ♡';
    } catch (err) { $('#storeMsg').textContent = friendly(err) }
    b.disabled = false; b.textContent = 'Guardar datos de la tienda';
  });

  start();
})();

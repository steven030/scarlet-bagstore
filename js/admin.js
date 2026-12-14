/* Scarlet Bag Store — panel de administración
   Guarda los cambios en el repositorio de GitHub con un solo commit (Git Data API). */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => ((data && data.store.moneda) || 'RD$') + ' ' + Number(n).toLocaleString('es-DO', { maximumFractionDigits: 2 });
  const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
  const KEY = 'scarlet-admin';

  let cfg = null;               // {owner, repo, branch, token}
  let data = null;              // {store, productos}
  let original = '';            // JSON publicado
  let pending = {};             // ruta -> base64 de fotos nuevas
  let previews = {};            // ruta -> objectURL de fotos nuevas
  let publishedPaths = new Set();

  /* ---------- GitHub ---------- */
  async function api(path, opt = {}) {
    const r = await fetch('https://api.github.com' + path, {
      ...opt,
      headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opt.body ? { 'Content-Type': 'application/json' } : {}), ...(opt.headers || {}) }
    });
    if (!r.ok) { let m = ''; try { m = (await r.json()).message } catch (e) {} const err = new Error(m || ('HTTP ' + r.status)); err.status = r.status; throw err }
    return r.status === 204 ? null : (opt.raw ? r.text() : r.json());
  }
  const R = () => `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
  const readFile = path => api(`${R()}/contents/${path}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`, { raw: true, headers: { Accept: 'application/vnd.github.raw+json' } });
  const imgUrl = p => previews[p] || (/^https?:/.test(p) ? p : `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${p}`);

  function friendly(e) {
    if (e.status === 401) return 'El token no es válido o ya venció. Crea uno nuevo.';
    if (e.status === 403) return 'El token no tiene permiso de escritura. Revisa que «Contents» esté en «Read and write».';
    if (e.status === 404) return 'No encontré el repositorio, o el token no tiene acceso a él.';
    if (e.status === 409 || e.status === 422) return 'GitHub rechazó el cambio (' + e.message + '). Recarga el panel e inténtalo de nuevo.';
    if (e instanceof TypeError) return 'Sin conexión con GitHub. Revisa tu internet.';
    return 'Error: ' + e.message;
  }

  /* ---------- sesión ---------- */
  function guessRepo() {
    const h = location.hostname, seg = location.pathname.split('/').filter(Boolean);
    if (h.endsWith('.github.io')) return { owner: h.split('.')[0], repo: seg[0] && !seg[0].endsWith('.html') ? seg[0] : h };
    return { owner: 'steven030', repo: 'scarlet-bagstore' };
  }
  function savedCfg() { try { return JSON.parse(localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || 'null') } catch (e) { return null } }
  function storeCfg(c, remember) { try { (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(c)); (remember ? sessionStorage : localStorage).removeItem(KEY) } catch (e) {} }

  const g = guessRepo(), sc = savedCfg();
  $('#lOwner').value = sc?.owner || g.owner; $('#lRepo').value = sc?.repo || g.repo;
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const c = { owner: $('#lOwner').value.trim(), repo: $('#lRepo').value.trim(), token: $('#lToken').value.trim() };
    if (!c.owner || !c.repo || !c.token) { $('#lErr').textContent = 'Completa los tres campos.'; return }
    await connect(c, $('#lRemember').checked);
  });
  async function connect(c, remember) {
    $('#lErr').textContent = ''; $('#lBtn').disabled = true; $('#lBtn').textContent = 'Conectando…';
    cfg = c;
    try {
      const repo = await api(R());
      if (repo.permissions && !repo.permissions.push) throw Object.assign(new Error('sin permiso'), { status: 403 });
      cfg.branch = repo.default_branch;
      storeCfg(cfg, remember);
      await loadData();
      $('#login').hidden = true; $('#tabs').hidden = false; $('#logout').hidden = false;
      showTab('productos');
    } catch (err) {
      cfg = null; $('#lErr').textContent = friendly(err); $('#login').hidden = false;
    }
    $('#lBtn').disabled = false; $('#lBtn').textContent = 'Entrar';
  }
  $('#logout').addEventListener('click', () => {
    if (dirty() && !confirmInline($('#logout'), '¿Salir sin publicar?')) return;
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY) } catch (e) {}
    location.reload();
  });
  if (sc && sc.token) connect(sc, !!localStorage.getItem(KEY));

  /* ---------- datos ---------- */
  async function loadData() {
    const [s, p] = await Promise.all([readFile('data/store.json'), readFile('data/products.json')]);
    data = { store: JSON.parse(s), productos: JSON.parse(p).productos || [] };
    original = snapshot(); pending = {}; Object.values(previews).forEach(URL.revokeObjectURL); previews = {};
    publishedPaths = new Set(data.productos.flatMap(x => x.fotos || []));
    paintList(); paintStoreForm(); paintBar();
  }
  const snapshot = () => JSON.stringify(data);
  const dirty = () => data && (snapshot() !== original || Object.keys(pending).length > 0);
  function paintBar() { $('#pubbar').classList.toggle('on', !!dirty()) }
  addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = '' } });

  function setStatus(t, ok) { const s = $('#status'); s.textContent = t; s.className = 'status ' + (t ? (ok ? 'ok' : 'bad') : '') }

  /* ---------- pestañas ---------- */
  function showTab(t) {
    $('#tabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
    $('#tabProductos').hidden = t !== 'productos'; $('#tabTienda').hidden = t !== 'tienda';
  }
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab) });

  /* confirmación en la misma página (sin ventanas emergentes) */
  function confirmInline(btn, text) {
    if (btn.dataset.armed) { delete btn.dataset.armed; return true }
    const old = btn.textContent; btn.dataset.armed = '1'; btn.textContent = text; btn.classList.add('confirm');
    setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = old; btn.classList.remove('confirm') } }, 3500);
    return false;
  }

  /* ---------- lista de productos ---------- */
  function paintList() {
    const sb = data.store.supabase;
    if (sb && sb.url) {
      const ref = (sb.url.match(/https:\/\/([^.]+)\.supabase\.co/) || [])[1] || '';
      $('#newP').hidden = true;
      $('#pCount').textContent = 'Tus productos ahora están en Supabase';
      $('#plist').innerHTML = `<div class="prow" style="grid-template-columns:1fr"><div>
        <b>Los productos se editan en Supabase ♡</b>
        <p class="meta" style="margin:6px 0 12px">Agrega, edita o elimina carteras en la tabla <b>${esc(sb.tabla || 'productos')}</b>, y sube las fotos al bucket <b>${esc(sb.bucket || 'fotos')}</b>. La tienda muestra los cambios al instante.</p>
        <div class="acts" style="justify-content:flex-start">
          <a class="btn" style="min-height:44px" href="https://supabase.com/dashboard/project/${encodeURIComponent(ref)}/editor" target="_blank" rel="noopener">Abrir tabla de productos ↗</a>
          <a class="btn line" style="min-height:44px" href="https://supabase.com/dashboard/project/${encodeURIComponent(ref)}/storage/buckets" target="_blank" rel="noopener">Abrir fotos ↗</a>
        </div></div></div>`;
      return;
    }
    const ps = data.productos;
    $('#pCount').textContent = ps.length + (ps.length === 1 ? ' producto' : ' productos') + ' · ' + ps.filter(p => p.activo !== false).length + ' visibles';
    $('#plist').innerHTML = ps.length ? ps.map((p, i) => `
      <div class="prow ${p.activo === false ? 'off' : ''}">
        ${(p.fotos || [])[0] ? `<img src="${esc(imgUrl(p.fotos[0]))}" alt="">` : '<span class="noimg"></span>'}
        <div><b>${esc(p.nombre)}</b>
          <div class="meta">${esc(p.categoria || 'Sin categoría')} · ${typeof p.precio === 'number' ? money(p.precio) : 'Consultar precio'}${typeof p.stock === 'number' ? ' · Stock: ' + p.stock : ''}${p.activo === false ? ' · Oculto' : ''}${p.destacado ? ' · ★' : ''}</div></div>
        <div class="acts">
          <button class="sbtn" type="button" data-act="up" data-i="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="sbtn" type="button" data-act="down" data-i="${i}" aria-label="Bajar" ${i === ps.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="sbtn" type="button" data-act="vis" data-i="${i}">${p.activo === false ? 'Mostrar' : 'Ocultar'}</button>
          <button class="sbtn" type="button" data-act="dup" data-i="${i}">Duplicar</button>
          <button class="sbtn" type="button" data-act="edit" data-i="${i}">Editar</button>
          <button class="sbtn danger" type="button" data-act="del" data-i="${i}">Eliminar</button>
        </div>
      </div>`).join('') : '<p class="muted">Todavía no hay productos. Agrega el primero ♡</p>';
  }
  $('#plist').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = +b.dataset.i, ps = data.productos;
    switch (b.dataset.act) {
      case 'up': [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]]; break;
      case 'down': [ps[i + 1], ps[i]] = [ps[i], ps[i + 1]]; break;
      case 'vis': ps[i].activo = ps[i].activo === false; break;
      case 'dup': { const c = JSON.parse(JSON.stringify(ps[i])); c.id = newId(c.nombre); c.nombre += ' (copia)'; c.activo = false; ps.splice(i + 1, 0, c); break }
      case 'edit': openEditor(i); return;
      case 'del': if (!confirmInline(b, '¿Eliminar?')) return; dropUnused(ps[i].fotos || [], i); ps.splice(i, 1); break;
    }
    paintList(); paintBar();
  });
  $('#newP').addEventListener('click', () => openEditor(-1));
  function newId(name) {
    const base = String(name || 'producto').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'producto';
    let id = base, n = 2; while (data.productos.some(p => p.id === id)) id = base + '-' + n++;
    return id;
  }
  // fotos nuevas que ya nadie usa se descartan antes de subirlas
  function dropUnused(paths, exceptIndex) {
    for (const f of paths) {
      const used = data.productos.some((p, j) => j !== exceptIndex && (p.fotos || []).includes(f));
      if (!used && pending[f]) { delete pending[f]; URL.revokeObjectURL(previews[f]); delete previews[f] }
    }
  }

  /* ---------- editor ---------- */
  const ed = $('#ed'); let edIndex = -1, edFotos = [];
  function openEditor(i) {
    edIndex = i;
    const p = i >= 0 ? data.productos[i] : { activo: true, fotos: [] };
    $('#edTitle').textContent = i >= 0 ? 'Editar producto' : 'Nuevo producto';
    $('#eNombre').value = p.nombre || '';
    $('#eCategoria').value = p.categoria || '';
    $('#catList').innerHTML = [...new Set([...(data.store.categorias || []), ...data.productos.map(x => x.categoria).filter(Boolean)])].map(c => `<option value="${esc(c)}">`).join('');
    $('#ePrecio').value = p.precio ?? ''; $('#ePrecioAntes').value = p.precioAntes ?? ''; $('#eStock').value = p.stock ?? '';
    $('#eDescripcion').value = p.descripcion || '';
    $('#eDetalles').value = (p.detalles || []).join('\n'); $('#eColores').value = (p.colores || []).join('\n');
    $('#eActivo').checked = p.activo !== false; $('#eDestacado').checked = !!p.destacado; $('#eNuevo').checked = !!p.nuevo;
    edFotos = [...(p.fotos || [])]; $('#eErr').textContent = '';
    paintPhotos(); ed.showModal(); $('#eNombre').focus();
  }
  function paintPhotos() {
    $('#ePhotos').innerHTML = edFotos.map((f, i) => `
      <div class="photo"><img src="${esc(imgUrl(f))}" alt="Foto ${i + 1}">${i === 0 ? '<span class="first">Principal</span>' : ''}
        <div class="pa"><button type="button" data-pm="${i}" data-d="-1" aria-label="Mover a la izquierda" ${i === 0 ? 'disabled' : ''}>←</button>
        <button type="button" data-px="${i}" aria-label="Quitar foto">✕</button>
        <button type="button" data-pm="${i}" data-d="1" aria-label="Mover a la derecha" ${i === edFotos.length - 1 ? 'disabled' : ''}>→</button></div></div>`).join('')
      + `<label class="drop" id="drop" tabindex="0" role="button" aria-label="Agregar fotos">+ Agregar fotos<br><span class="hint">o arrástralas aquí</span></label>`;
  }
  $('#ePhotos').addEventListener('click', e => {
    const m = e.target.closest('[data-pm]'), x = e.target.closest('[data-px]');
    if (m) { const i = +m.dataset.pm, j = i + +m.dataset.d;[edFotos[i], edFotos[j]] = [edFotos[j], edFotos[i]]; paintPhotos() }
    else if (x) { edFotos.splice(+x.dataset.px, 1); paintPhotos() }
    else if (e.target.closest('#drop')) $('#eFile').click();
  });
  $('#ePhotos').addEventListener('keydown', e => { if (e.target.id === 'drop' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('#eFile').click() } });
  $('#ePhotos').addEventListener('dragover', e => { e.preventDefault(); $('#drop')?.classList.add('over') });
  $('#ePhotos').addEventListener('dragleave', () => $('#drop')?.classList.remove('over'));
  $('#ePhotos').addEventListener('drop', e => { e.preventDefault(); addFiles(e.dataTransfer.files) });
  $('#eFile').addEventListener('change', e => { addFiles(e.target.files); e.target.value = '' });

  async function addFiles(files) {
    const list = [...files].filter(f => /^image\//.test(f.type));
    if (!list.length) { $('#eErr').textContent = 'Elige fotos en formato JPG, PNG o WEBP.'; return }
    $('#eErr').textContent = 'Preparando fotos…';
    const slug = newId($('#eNombre').value || 'foto').replace(/-\d+$/, '');
    for (const f of list) {
      try {
        const { b64, url } = await shrink(f);
        const path = `img/productos/${slug}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.jpg`;
        pending[path] = b64; previews[path] = url; edFotos.push(path);
      } catch (err) { $('#eErr').textContent = `No pude leer «${f.name}». Usa una foto JPG o PNG.`; paintPhotos(); return }
    }
    $('#eErr').textContent = ''; paintPhotos();
  }
  async function shrink(file, max = 1400) {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('toBlob')), 'image/jpeg', 0.85));
    const b64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob) });
    return { b64, url: URL.createObjectURL(blob) };
  }
  const num = v => v === '' ? null : Math.max(0, Number(v));
  $('#edForm').addEventListener('submit', e => {
    e.preventDefault();
    const nombre = $('#eNombre').value.trim();
    if (!nombre) { $('#eErr').textContent = 'El producto necesita un nombre.'; $('#eNombre').focus(); return }
    const precio = num($('#ePrecio').value), antes = num($('#ePrecioAntes').value), stock = $('#eStock').value === '' ? null : Math.floor(num($('#eStock').value));
    if (antes !== null && (precio === null || antes <= precio)) { $('#eErr').textContent = 'El «precio antes» debe ser mayor que el precio actual.'; $('#ePrecioAntes').focus(); return }
    const prev = edIndex >= 0 ? data.productos[edIndex] : null;
    const p = {
      id: prev ? prev.id : newId(nombre), nombre, categoria: $('#eCategoria').value.trim(),
      precio, precioAntes: antes, descripcion: $('#eDescripcion').value.trim(),
      detalles: lines($('#eDetalles').value), colores: lines($('#eColores').value), fotos: edFotos,
      stock, nuevo: $('#eNuevo').checked, destacado: $('#eDestacado').checked, activo: $('#eActivo').checked
    };
    if (prev) { dropUnused((prev.fotos || []).filter(f => !edFotos.includes(f)), edIndex); data.productos[edIndex] = p }
    else data.productos.unshift(p);
    if (p.categoria && !(data.store.categorias || []).includes(p.categoria)) { data.store.categorias = [...(data.store.categorias || []), p.categoria]; paintStoreForm() }
    ed.close(); paintList(); paintBar(); setStatus('');
  });
  function cancelEditor() {
    const keep = new Set(data.productos.flatMap(p => p.fotos || []));
    for (const f of edFotos) if (pending[f] && !keep.has(f)) { delete pending[f]; URL.revokeObjectURL(previews[f]); delete previews[f] }
    ed.close();
  }
  $('#edClose').addEventListener('click', cancelEditor); $('#edCancel').addEventListener('click', cancelEditor);
  ed.addEventListener('cancel', e => { e.preventDefault(); cancelEditor() });

  /* ---------- datos de la tienda ---------- */
  const SF = ['nombre', 'slogan', 'heroTexto', 'moneda', 'whatsapp', 'instagram', 'barraSuperior', 'envios'];
  const SL = ['pagos', 'ciudades', 'categorias'];
  const cap = s => s[0].toUpperCase() + s.slice(1);
  function paintStoreForm() {
    const s = data.store;
    SF.forEach(k => $('#s' + cap(k)).value = s[k] || '');
    SL.forEach(k => $('#s' + cap(k)).value = (s[k] || []).join('\n'));
    paintFaq();
  }
  function paintFaq() {
    $('#faqEd').innerHTML = (data.store.faq || []).map((f, i) => `<div class="faqrow">
      <label class="field">Pregunta<input data-fq="${i}" value="${esc(f.q)}"></label>
      <label class="field">Respuesta<textarea data-fa="${i}">${esc(f.a)}</textarea></label>
      <button class="sbtn danger" type="button" data-fdel="${i}">Quitar pregunta</button></div>`).join('');
  }
  $('#storeForm').addEventListener('input', e => {
    const t = e.target, s = data.store;
    if (t.dataset.fq) s.faq[+t.dataset.fq].q = t.value;
    else if (t.dataset.fa) s.faq[+t.dataset.fa].a = t.value;
    else { const k = t.id.slice(1); const key = k[0].toLowerCase() + k.slice(1); if (SL.includes(key)) s[key] = lines(t.value); else if (SF.includes(key)) s[key] = key === 'whatsapp' ? t.value.replace(/\D/g, '') : t.value.trim() }
    paintBar();
  });
  $('#sWhatsapp').addEventListener('blur', e => { e.target.value = data.store.whatsapp || '' });
  $('#faqEd').addEventListener('click', e => { const b = e.target.closest('[data-fdel]'); if (b && confirmInline(b, '¿Quitar?')) { data.store.faq.splice(+b.dataset.fdel, 1); paintFaq(); paintBar() } });
  $('#addFaq').addEventListener('click', () => { (data.store.faq = data.store.faq || []).push({ q: '', a: '' }); paintFaq(); paintBar(); $('#faqEd .faqrow:last-child input').focus() });
  $('#storeForm').addEventListener('submit', e => e.preventDefault());

  /* ---------- publicar ---------- */
  $('#discard').addEventListener('click', async () => {
    if (!confirmInline($('#discard'), '¿Seguro? Descartar')) return;
    $('#discard').classList.remove('confirm'); $('#discard').textContent = 'Descartar';
    try { await loadData(); setStatus('Cambios descartados.', true) } catch (e) { setStatus(friendly(e)) }
  });
  $('#publish').addEventListener('click', publish);
  async function publish() {
    const b = $('#publish'); b.disabled = true; b.textContent = 'Publicando…'; setStatus('');
    try {
      data.store.faq = (data.store.faq || []).filter(f => f.q.trim() && f.a.trim());
      const used = new Set(data.productos.flatMap(p => p.fotos || []));
      const ref = await api(`${R()}/git/ref/heads/${encodeURIComponent(cfg.branch)}`);
      const base = ref.object.sha;
      const commit = await api(`${R()}/git/commits/${base}`);
      const tree = [];
      const imgs = Object.keys(pending).filter(p => used.has(p));
      let n = 0;
      for (const path of imgs) {
        $('#pubTxt').textContent = `Subiendo fotos ${++n} de ${imgs.length}…`;
        const blob = await api(`${R()}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: pending[path], encoding: 'base64' }) });
        tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
      }
      // fotos de productos que ya no se usan se borran del repositorio
      for (const path of publishedPaths) if (!used.has(path) && path.startsWith('img/productos/')) tree.push({ path, mode: '100644', type: 'blob', sha: null });
      tree.push({ path: 'data/products.json', mode: '100644', type: 'blob', content: JSON.stringify({ productos: data.productos }, null, 2) + '\n' });
      tree.push({ path: 'data/store.json', mode: '100644', type: 'blob', content: JSON.stringify(data.store, null, 2) + '\n' });
      $('#pubTxt').textContent = 'Guardando cambios…';
      const nt = await api(`${R()}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: commit.tree.sha, tree }) });
      const nc = await api(`${R()}/git/commits`, { method: 'POST', body: JSON.stringify({ message: 'Actualizar tienda desde el panel', tree: nt.sha, parents: [base] }) });
      await api(`${R()}/git/refs/heads/${encodeURIComponent(cfg.branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: nc.sha }) });
      for (const p of imgs) delete pending[p];
      for (const p of Object.keys(pending)) delete pending[p];
      publishedPaths = used; original = snapshot();
      paintList(); paintFaq(); paintBar();
      setStatus('¡Publicado! ♡ La tienda se actualiza en 1 o 2 minutos.', true);
    } catch (e) { setStatus(friendly(e)) }
    b.disabled = false; b.textContent = 'Publicar en la tienda'; $('#pubTxt').textContent = 'Tienes cambios sin publicar';
  }
})();

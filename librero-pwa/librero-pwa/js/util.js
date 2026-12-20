/* Utilidades comunes: DOM, texto, iconos, resaltado, limpieza de HTML */
(function () {
  const LT = (window.LT = window.LT || {});

  LT.hot = { draft: null, scope: 'part', filter: 'all' };

  LT.el = function (tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'dataset') Object.assign(e.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) {
      if (c == null || c === false) continue;
      e.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return e;
  };

  LT.uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  LT.fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  LT.debounce = (fn, ms) => {
    let t;
    const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
    d.cancel = () => clearTimeout(t);
    return d;
  };
  LT.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  LT.hueOf = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

  LT.TYPES = { idea: 'Idea clave', apply: 'Aplicar', quote: 'Subrayado' };
  LT.TYPE_ORDER = ['idea', 'apply', 'quote'];
  LT.LANGS = { es: 'Español', en: 'English', other: 'Otro idioma' };

  LT.errMsg = (e) => {
    const c = e && e.code;
    const m = {
      too_large: 'El archivo supera el límite de 32 MB.',
      unsupported_type: 'Este tipo de archivo no se puede guardar aquí.',
      quota_or_state: 'No queda espacio de almacenamiento para esta app.',
      rate_limited: 'Demasiadas operaciones seguidas. Espera unos segundos y reinténtalo.',
      store_unavailable: 'El servicio no responde ahora mismo. Reinténtalo en un momento.',
      quota_exceeded: 'Se alcanzó el límite de la base de datos.',
      invalid_argument: 'No se pudo guardar: los datos no son válidos.',
      revoked: 'Se perdió la conexión con tus datos. Recarga la página.',
      not_granted: 'No tienes permiso para hacer esto.'
    };
    return m[c] || (e && e.message) || 'Algo ha fallado.';
  };

  let toastTimer;
  LT.toast = (msg, bad) => {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = ''; }, bad ? 5000 : 2200);
  };

  const loaded = {};
  LT.loadScript = (url) => {
    if (!loaded[url]) {
      loaded[url] = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = url;
        s.onload = res;
        s.onerror = () => { delete loaded[url]; rej(new Error('No se pudo cargar una librería necesaria. Revisa tu conexión.')); };
        document.head.append(s);
      });
    }
    return loaded[url];
  };

  /* Iconos de trazo */
  const ICONS = {
    back: 'M15 18l-6-6 6-6', next: 'M9 18l6-6-6-6', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
    edit: 'M4 20h4L19 9l-4-4L4 16v4z', close: 'M6 6l12 12M18 6L6 18',
    shuffle: 'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
    search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.5-4.5',
    gear: 'M5 12m-1 0a1 1 0 102 0a1 1 0 10-2 0M12 12m-1 0a1 1 0 102 0a1 1 0 10-2 0M19 12m-1 0a1 1 0 102 0a1 1 0 10-2 0',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    sync: 'M21 12a9 9 0 01-15.5 6.2L3 16M3 12a9 9 0 0115.5-6.2L21 8M21 3v5h-5M3 21v-5h5',
    book: 'M4 5a2 2 0 012-2h13v15H6a2 2 0 00-2 2V5zM4 20a2 2 0 002 2h13v-4'
  };
  LT.icon = (name, size) => {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', size || 18);
    s.setAttribute('height', size || 18);
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', ICONS[name]);
    s.append(p);
    return s;
  };

  /* Resaltado de citas dentro de un texto (tolera saltos de línea y espacios distintos) */
  LT.clearHighlights = (root) => {
    root.querySelectorAll('mark.lt-hl').forEach((m) => {
      const p = m.parentNode;
      while (m.firstChild) p.insertBefore(m.firstChild, m);
      p.removeChild(m);
      p.normalize();
    });
  };
  LT.applyHighlight = (root, quote, noteId) => {
    const target = String(quote || '').replace(/\s+/g, '');
    if (target.length < 4) return false;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    const map = [];
    let compact = '';
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue;
      nodes.push(n);
      for (let i = 0; i < t.length; i++) {
        if (!/\s/.test(t[i])) { map.push([nodes.length - 1, i]); compact += t[i]; }
      }
    }
    const at = compact.indexOf(target);
    if (at < 0) return false;
    const a = map[at];
    const b = map[at + target.length - 1];
    const ranges = [];
    for (let k = a[0]; k <= b[0]; k++) {
      const node = nodes[k];
      const s = k === a[0] ? a[1] : 0;
      const e = k === b[0] ? b[1] + 1 : node.nodeValue.length;
      if (e > s) ranges.push([node, s, e]);
    }
    for (const [node, s, e] of ranges.reverse()) {
      const r = document.createRange();
      r.setStart(node, s);
      r.setEnd(node, e);
      const m = document.createElement('mark');
      m.className = 'lt-hl';
      m.dataset.note = noteId;
      r.surroundContents(m);
    }
    return true;
  };

  /* Limpieza de HTML de libros: solo etiquetas de texto, sin scripts ni estilos propios */
  const ALLOWED = new Set(('p div span h1 h2 h3 h4 h5 h6 em i strong b u s sup sub br hr blockquote ul ol li dl dt dd table thead tbody tfoot tr td th caption img a pre code figure figcaption small cite q abbr section article aside header footer').split(' '));
  const DROP = new Set(('script style link meta iframe object embed form input button textarea select option audio video source base canvas noscript template svg math head title').split(' '));
  LT.cleanNodes = (parent, opts) => {
    const frag = document.createDocumentFragment();
    (function walk(src, out) {
      for (const n of Array.from(src.childNodes)) {
        if (n.nodeType === 3) { out.appendChild(document.createTextNode(n.nodeValue)); continue; }
        if (n.nodeType !== 1) continue;
        const tag = (n.localName || '').toLowerCase();
        if (DROP.has(tag)) continue;
        if (!ALLOWED.has(tag)) { walk(n, out); continue; }
        if (tag === 'img') {
          const url = opts.img(n.getAttribute('src') || '', n);
          if (!url) continue;
          const im = document.createElement('img');
          im.setAttribute(opts.imgAttr || 'src', url);
          im.setAttribute('alt', n.getAttribute('alt') || '');
          out.appendChild(im);
          continue;
        }
        const e = document.createElement(tag);
        if (tag === 'a') {
          const h = n.getAttribute('href') || '';
          if (/^https?:\/\//i.test(h)) { e.setAttribute('href', h); e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener noreferrer'); }
        } else if (tag === 'td' || tag === 'th') {
          for (const a of ['colspan', 'rowspan']) if (/^\d{1,2}$/.test(n.getAttribute(a) || '')) e.setAttribute(a, n.getAttribute(a));
        }
        walk(n, e);
        out.appendChild(e);
      }
    })(parent, frag);
    return frag;
  };
  /* Índice: lista de capítulos/secciones sobre el lector. items: [{title, n, level, count}] */
  LT.makeToc = (reader, getItems) => {
    const el = LT.el;
    const box = el('div', { class: 'toc', hidden: true, role: 'dialog', 'aria-label': 'Índice' });
    const btn = el('button', { class: 'ib', type: 'button', 'aria-label': 'Índice', 'aria-expanded': 'false', onclick: () => toggle() }, LT.icon('list', 20));
    const close = () => { box.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    function render() {
      const items = getItems();
      const cur = reader.n;
      let active = -1;
      items.forEach((it, i) => { if (it.n <= cur) active = i; });
      if (!items.length) { box.replaceChildren(el('p', { class: 'toc-empty', text: 'Este libro no tiene índice.' })); return; }
      const list = el('ol', { class: 'toc-list' }, ...items.map((it, i) => el('li', {},
        el('button', { type: 'button', class: 'toc-item' + (i === active ? ' on' : ''), style: 'padding-left:' + (12 + (it.level || 0) * 16) + 'px', onclick: () => { close(); reader.goTo(it.n); } },
          el('span', { class: 'toc-t', text: it.title }),
          it.count ? el('span', { class: 'toc-c', text: String(it.count) }) : null))));
      box.replaceChildren(el('div', { class: 'toc-h' }, el('strong', { text: 'Índice' }), el('button', { class: 'ib', type: 'button', 'aria-label': 'Cerrar índice', onclick: close }, LT.icon('close', 18))), list);
      const on = list.querySelector('.on');
      if (on) requestAnimationFrame(() => on.scrollIntoView({ block: 'center' }));
    }
    function toggle() {
      const show = box.hidden;
      if (show) { render(); }
      box.hidden = !show;
      btn.setAttribute('aria-expanded', String(show));
    }
    return { box, btn, close };
  };
  LT.blobOnly = (src, n) => { const id = n && n.getAttribute('data-blob'); return id && /^[A-Za-z0-9]+$/.test(id) ? id : null; };
})();

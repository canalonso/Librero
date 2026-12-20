/* ePub: importación (se convierte a capítulos de texto limpio) y lector por capítulos */
(function () {
  const LT = window.LT;
  const JSZIP = 'vendor/jszip.min.js';
  const IMG_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

  const byTag = (doc, name) => Array.from(doc.getElementsByTagNameNS('*', name));
  const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
  function resolve(base, href) {
    href = String(href || '').split('#')[0];
    try { href = decodeURIComponent(href); } catch (e) { /* tal cual */ }
    const out = [];
    for (const s of (dirOf(base) + href).split('/')) {
      if (s === '..') out.pop(); else if (s !== '.' && s !== '') out.push(s);
    }
    return out.join('/');
  }

  /* Devuelve { title, author, language, chapters:[{title, html}], imageIds:[] } */
  LT.importEpub = async function (file, progress) {
    await LT.loadScript(JSZIP);
    const zip = await window.JSZip.loadAsync(file);
    const text = async (path) => { const f = zip.file(path); return f ? f.async('string') : null; };
    const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');

    const containerTxt = await text('META-INF/container.xml');
    if (!containerTxt) throw new Error('Este archivo no parece un ePub válido.');
    const rf = byTag(xml(containerTxt), 'rootfile')[0];
    const opfPath = rf && rf.getAttribute('full-path');
    const opfTxt = opfPath && (await text(opfPath));
    if (!opfTxt) throw new Error('No encuentro el índice del ePub.');
    const opf = xml(opfTxt);

    const meta = (n) => { const x = byTag(opf, n)[0]; return x ? x.textContent.trim() : ''; };
    const manifest = new Map();
    byTag(opf, 'item').forEach((it) => manifest.set(it.getAttribute('id'), {
      path: resolve(opfPath, it.getAttribute('href')), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || ''
    }));
    const spine = byTag(opf, 'itemref').map((r) => manifest.get(r.getAttribute('idref'))).filter(Boolean)
      .filter((m) => /x?html/.test(m.type));

    /* Índice (toc) */
    const tocLabel = new Map();
    const navItem = Array.from(manifest.values()).find((m) => /(^|\s)nav(\s|$)/.test(m.props));
    const spineEl = byTag(opf, 'spine')[0];
    const ncxItem = (spineEl && manifest.get(spineEl.getAttribute('toc'))) || Array.from(manifest.values()).find((m) => /ncx/.test(m.type));
    try {
      if (navItem) {
        const doc = new DOMParser().parseFromString(await text(navItem.path), 'text/html');
        const nav = doc.querySelector('nav[epub\\:type="toc"]') || doc.querySelector('nav');
        if (nav) nav.querySelectorAll('a[href]').forEach((a) => {
          const p = resolve(navItem.path, a.getAttribute('href'));
          const t = a.textContent.replace(/\s+/g, ' ').trim();
          if (t && !tocLabel.has(p)) tocLabel.set(p, t);
        });
      }
      if (!tocLabel.size && ncxItem) {
        const doc = xml(await text(ncxItem.path));
        byTag(doc, 'navPoint').forEach((np) => {
          const lab = byTag(np, 'text')[0];
          const con = byTag(np, 'content')[0];
          if (!lab || !con) return;
          const p = resolve(ncxItem.path, con.getAttribute('src'));
          const t = lab.textContent.replace(/\s+/g, ' ').trim();
          if (t && !tocLabel.has(p)) tocLabel.set(p, t);
        });
      }
    } catch (e) { /* sin índice: usaremos los títulos del texto */ }

    /* Imágenes: se suben una vez y se enlazan por id */
    const imgCache = new Map();
    const imageIds = [];
    let imgDone = 0;
    const ensureImage = (path) => {
      if (!imgCache.has(path)) {
        imgCache.set(path, (async () => {
          const ext = path.split('.').pop().toLowerCase();
          const f = zip.file(path);
          if (!IMG_TYPES[ext] || !f) return null;
          const blob = await f.async('blob');
          if (!blob.size || blob.size > 12 * 1024 * 1024) return null;
          try {
            const r = await LT.store.upload(new Blob([blob], { type: IMG_TYPES[ext] }), IMG_TYPES[ext]);
            imageIds.push(r.id);
            progress && progress('Subiendo imágenes (' + (++imgDone) + ')…');
            return r.id;
          } catch (e) { return null; }
        })());
      }
      return imgCache.get(path);
    };

    const chapters = [];
    let i = 0;
    for (const item of spine) {
      i++;
      progress && progress('Preparando el texto (' + i + ' de ' + spine.length + ')…');
      const raw = await text(item.path);
      if (!raw) continue;
      let doc = new DOMParser().parseFromString(raw, 'application/xhtml+xml');
      if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(raw, 'text/html');
      const body = doc.getElementsByTagName('body')[0] || doc.documentElement;
      const frag = LT.cleanNodes(body, { imgAttr: 'data-src', img: (src) => (src ? resolve(item.path, src) : null) });
      const box = document.createElement('div');
      box.appendChild(frag);
      for (const im of Array.from(box.querySelectorAll('img'))) {
        const id = await ensureImage(im.getAttribute('data-src'));
        im.removeAttribute('data-src');
        if (id) im.setAttribute('data-blob', id); else im.remove();
      }
      const plain = box.textContent.replace(/\s+/g, ' ').trim();
      if (!plain && !box.querySelector('img')) continue;
      const head = box.querySelector('h1,h2,h3');
      const headText = head ? head.textContent.replace(/\s+/g, ' ').trim() : '';
      const label = tocLabel.get(item.path) || headText;
      if (!label && chapters.length) { chapters[chapters.length - 1].html += box.innerHTML; continue; }
      chapters.push({ title: (label || 'Sección ' + (chapters.length + 1)).slice(0, 90), html: box.innerHTML });
    }
    if (!chapters.length) throw new Error('No he encontrado texto legible en este ePub.');
    return { title: meta('title'), author: meta('creator'), language: meta('language'), chapters, imageIds };
  };

  LT.EpubReader = class {
    constructor(book, opts) {
      this.book = book; this.opts = opts;
      this.kind = 'epub'; this.n = 1; this.total = 0; this.chapters = [];
      this.build();
    }

    build() {
      const el = LT.el;
      this.article = el('article', { class: 'epub-chapter' });
      this.nextWrap = el('div', { class: 'epub-next' });
      this.scroll = el('div', { class: 'reader-scroll', tabindex: '0' }, this.article, this.nextWrap);
      this.select = el('select', { class: 'ch-select', 'aria-label': 'Capítulo', onchange: () => this.goTo(parseInt(this.select.value, 10)) });
      this.prevBtn = el('button', { class: 'ib', type: 'button', 'aria-label': 'Capítulo anterior', onclick: () => this.goTo(this.n - 1) }, LT.icon('back', 22));
      this.nextBtn = el('button', { class: 'ib', type: 'button', 'aria-label': 'Capítulo siguiente', onclick: () => this.goTo(this.n + 1) }, LT.icon('next', 22));
      this.bar = el('div', { class: 'reader-bar' }, this.prevBtn, this.select, this.nextBtn,
        el('button', { class: 'ib ib-text', type: 'button', 'aria-label': 'Letra más pequeña', onclick: () => this.setSize(-1) }, 'A−'),
        el('button', { class: 'ib ib-text', type: 'button', 'aria-label': 'Letra más grande', onclick: () => this.setSize(1) }, 'A+'),
        (this.toc = LT.makeToc(this, () => this.tocItems())).btn,
        this.aspectBtn = el('button', { class: 'ib ib-text', type: 'button', 'aria-label': 'Interlineado y ancho', 'aria-expanded': 'false', onclick: () => this.toggleAspect() }, 'Aa'));
      this.root = el('div', { class: 'reader reader--epub' }, this.scroll, this.bar);
      this.aspect = this.buildAspect();
      this.root.insertBefore(this.aspect, this.bar);
      this.root.insertBefore(this.toc.box, this.bar);
      this.contentEl = this.article;
      let fs = 18;
      try { fs = parseInt(localStorage.getItem('lt-fs'), 10) || 18; } catch (e) { /* sin almacenamiento */ }
      this.fs = fs;
      this.root.style.setProperty('--epub-fs', fs + 'px');
      this.onScroll = LT.debounce(() => this.opts.onChange(this.pos()), 400);
      this.scroll.addEventListener('scroll', this.onScroll, { passive: true });
    }

    tocItems() {
      const counts = new Map();
      LT.store.notesOf(this.book.id).forEach((x) => { if (x.loc) counts.set(x.loc.n, (counts.get(x.loc.n) || 0) + 1); });
      return this.chapters.map((c, i) => ({ title: c.title, n: i + 1, level: 0, count: counts.get(i + 1) || 0 }));
    }

    fracAtRange(range) {
      const max = this.scroll.scrollHeight - this.scroll.clientHeight;
      if (max <= 0) return 0;
      const y = range.getBoundingClientRect().top - this.scroll.getBoundingClientRect().top + this.scroll.scrollTop;
      return Math.round(Math.min(1, Math.max(0, y / max)) * 1000) / 1000;
    }

    goToMark(m) {
      const n = m.n || 1;
      if (n !== this.n) this.goTo(n, { frac: m.frac || 0 });
      requestAnimationFrame(() => {
        if (m.quote && LT.scrollToText(this.article, m.quote, this.scroll)) return;
        const max = this.scroll.scrollHeight - this.scroll.clientHeight;
        this.scroll.scrollTop = (m.frac || 0) * max;
      });
      requestAnimationFrame(() => requestAnimationFrame(() => this.opts.onChange(this.pos())));
    }

    buildAspect() {
      const el = LT.el;
      const LH = [['Compacto', '1.45'], ['Normal', '1.7'], ['Amplio', '2']];
      const W = [['Estrecho', '30rem'], ['Medio', '40rem'], ['Ancho', '52rem'], ['Todo', 'none']];
      const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
      const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* nada */ } };
      const group = (title, opts, key, varName, def) => {
        let cur = get(key, def);
        if (!opts.some((o) => o[1] === cur)) cur = def;
        const btns = opts.map(([t, v]) => el('button', { type: 'button', 'aria-pressed': String(v === cur), onclick: () => {
          btns.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][1] === v)));
          this.root.style.setProperty(varName, v);
          set(key, v);
        } }, t));
        this.root.style.setProperty(varName, cur);
        return [el('h3', { text: title }), el('div', { class: 'seg' }, ...btns)];
      };
      const box = el('div', { class: 'aspect', hidden: true, role: 'dialog', 'aria-label': 'Aspecto del texto' });
      box.append(...group('Interlineado', LH, 'lt-lh', '--epub-lh', '1.7'), ...group('Ancho del texto', W, 'lt-w', '--epub-w', '40rem'));
      return box;
    }

    toggleAspect() {
      const show = this.aspect.hidden;
      if (show) this.toc.close();
      this.aspect.hidden = !show;
      this.aspectBtn.setAttribute('aria-expanded', String(show));
    }

    setSize(d) {
      this.fs = Math.max(14, Math.min(28, this.fs + d * 2));
      this.root.style.setProperty('--epub-fs', this.fs + 'px');
      try { localStorage.setItem('lt-fs', String(this.fs)); } catch (e) { /* nada */ }
    }

    async open(startN, frac) {
      const blob = await LT.store.blob(this.book.assetId);
      if (!blob) throw new Error('Este libro aún no está en este dispositivo. Conéctate a internet una vez para descargarlo.');
      const data = JSON.parse(await blob.text());
      this.chapters = data.chapters || [];
      this.total = this.chapters.length;
      this.chapterTitles = this.chapters.map((c) => c.title);
      this.select.replaceChildren(...this.chapters.map((c, i) => LT.el('option', { value: String(i + 1), text: (i + 1) + '. ' + c.title })));
      this.goTo(startN || 1, { frac: frac || 0, silent: true, force: true });
    }

    pos() {
      const max = this.scroll.scrollHeight - this.scroll.clientHeight;
      return { n: this.n, frac: max > 0 ? Math.min(1, Math.max(0, this.scroll.scrollTop / max)) : 0 };
    }
    label(n) { return 'Capítulo ' + (n || this.n); }

    goTo(n, o) {
      o = o || {};
      n = Math.max(1, Math.min(this.total, Math.round(n) || 1));
      if (n === this.n && !o.force) return;
      this.n = n;
      this.select.value = String(n);
      this.prevBtn.disabled = n <= 1;
      this.nextBtn.disabled = n >= this.total;
      const doc = new DOMParser().parseFromString(this.chapters[n - 1].html, 'text/html');
      this.article.replaceChildren(LT.cleanNodes(doc.body, { img: LT.blobOnly, imgAttr: 'data-blob' }));
      this.article.querySelectorAll('img[data-blob]').forEach(async (im) => { const u = await LT.store.objectUrl(im.getAttribute('data-blob')); if (u && im.isConnected) im.src = u; });
      this.nextWrap.replaceChildren();
      if (n < this.total) {
        this.nextWrap.append(LT.el('button', { class: 'btn', type: 'button', onclick: () => this.goTo(n + 1) }, 'Siguiente: ' + this.chapters[n].title, LT.icon('next')));
      }
      this.refreshHighlights();
      const frac = o.frac || 0;
      requestAnimationFrame(() => {
        const max = this.scroll.scrollHeight - this.scroll.clientHeight;
        this.scroll.scrollTop = frac > 0 ? frac * max : 0;
        if (!o.silent) this.opts.onChange(this.pos());
      });
    }

    refreshHighlights() {
      LT.clearHighlights(this.article);
      for (const n of this.opts.getHighlights()) LT.applyHighlight(this.article, n.quote, n.id);
    }

    destroy() { this.onScroll.cancel(); }
  };
})();

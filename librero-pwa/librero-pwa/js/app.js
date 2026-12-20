/* Biblioteca, alta de libros, idea al azar y rutas */
(function () {
  const LT = window.LT;
  const el = LT.el;
  const S = LT.store;
  const host = () => document.getElementById('app');

  LT.openBook = (bookId, jump) => {
    LT.jump = jump || null;
    if (location.hash === '#libro-' + bookId) route(); else location.hash = '#libro-' + bookId;
  };

  const locText = (book, n) => (book.format === 'epub' ? 'Cap. ' + n : 'p. ' + n);

  /* Tarjeta de solo lectura de una nota (resultados y azar) */
  function noteView(n, book) {
    return el('article', { class: 'note note--' + n.type },
      el('header', { class: 'note-h' },
        el('span', { class: 'tag tag--' + n.type, text: LT.TYPES[n.type] || 'Nota' }),
        el('span', { class: 'loc plain', text: book.title + ' · ' + locText(book, n.loc.n) })),
      n.quote ? el('blockquote', { class: 'quote', text: n.quote }) : null,
      n.text ? el('p', { class: 'ntext', text: n.text }) : null,
      n.translation ? el('p', { class: 'trans' }, el('span', { class: 'lbl', text: 'Traducción' }), n.translation) : null);
  }

  /* ---------- Biblioteca ---------- */
  LT.Home = class {
    constructor(h) {
      this.host = h; this.q = '';
      this.sub = el('p', { class: 'sub' });
      this.addBtn = el('button', { class: 'btn primary', type: 'button', onclick: () => LT.openAddBook() }, LT.icon('plus'), 'Añadir libro');
      this.syncBtn = LT.syncButton();
      this.rndBtn = el('button', { class: 'btn', type: 'button', onclick: () => LT.openRandom() }, LT.icon('shuffle'), 'Idea al azar');
      this.input = el('input', {
        type: 'search', id: 'q', placeholder: 'Buscar en todas mis notas', 'aria-label': 'Buscar en todas mis notas', autocomplete: 'off',
        oninput: LT.debounce(() => { this.q = this.input.value; this.renderBody(); }, 120)
      });
      this.body = el('div', { class: 'home-body' });
      this.root = el('div', { class: 'home' }, el('div', { class: 'wrap' },
        el('header', { class: 'home-head' },
          el('div', {}, el('h1', { text: 'Libros troncales' }), this.sub),
          el('div', { class: 'row' }, this.syncBtn, this.rndBtn, this.addBtn)),
        el('div', { class: 'searchbox' }, LT.icon('search'), this.input),
        this.body));
      this.host.replaceChildren(this.root);
    }

    update() {
      const nb = S.books.size;
      const nn = Array.from(S.notes.values()).filter((n) => S.books.has(n.bookId)).length;
      this.sub.textContent = nb ? nb + (nb === 1 ? ' libro' : ' libros') + ' · ' + nn + (nn === 1 ? ' nota' : ' notas') : 'Los libros que quieres aplicar a diario, siempre a mano.';
      this.rndBtn.disabled = !nn;
      this.syncBtn.refresh();
      this.renderBody();
    }

    renderBody() {
      const q = (this.q || '').trim();
      if (q) return this.renderSearch(q);
      const books = Array.from(S.books.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      if (!books.length) {
        this.body.replaceChildren(el('div', { class: 'empty big' },
          LT.icon('book', 32),
          el('h2', { text: 'Aún no hay libros' }),
          el('p', { class: 'sub', text: 'Añade un PDF o un ePub. Podrás leerlo con tus ideas clave, subrayados y notas al lado.' }),
          el('button', { class: 'btn primary', type: 'button', onclick: () => LT.openAddBook() }, LT.icon('plus'), 'Añadir mi primer libro'),
          S.configured && !S.session ? el('p', { class: 'sub small' }, '¿Ya los tienes en otro dispositivo? ', el('a', { href: '#', onclick: (e) => { e.preventDefault(); LT.openSync(); } }, 'Inicia sesión para traerlos.')) : null));
        return;
      }
      this.body.replaceChildren(el('div', { class: 'shelf' }, ...books.map((b) => this.card(b))));
    }

    card(b) {
      const notes = S.notesOf(b.id);
      const prog = S.progress.get(b.id);
      const unit = b.format === 'epub' ? 'Capítulo' : 'Página';
      return el('a', { class: 'book-card', href: '#libro-' + b.id, style: '--h:' + LT.hueOf(b.id), onclick: () => { LT.jump = null; } },
        el('h2', { class: 'bc-title', text: b.title }),
        b.author ? el('p', { class: 'bc-author', text: b.author }) : null,
        el('div', { class: 'bc-tags' },
          el('span', { class: 'pill', text: b.format === 'epub' ? 'ePub' : 'PDF' }),
          el('span', { class: 'pill', text: (LT.LANGS[b.lang] || LT.LANGS.es) })),
        el('p', { class: 'bc-meta' },
          notes.length + (notes.length === 1 ? ' nota' : ' notas'),
          prog && prog.n ? ' · ' + unit + ' ' + prog.n : ''));
    }

    renderSearch(q) {
      const terms = LT.fold(q).split(/\s+/).filter(Boolean);
      const hits = Array.from(S.notes.values()).filter((n) => S.books.has(n.bookId)).filter((n) => {
        const b = S.books.get(n.bookId);
        const hay = LT.fold([n.quote, n.text, n.translation, b.title, LT.TYPES[n.type]].join(' '));
        return terms.every((t) => hay.includes(t));
      }).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      this.body.replaceChildren(
        el('p', { class: 'sub res-count', text: hits.length ? hits.length + (hits.length === 1 ? ' resultado' : ' resultados') : 'Sin resultados para «' + q + '».' }),
        el('div', { class: 'results' }, ...hits.map((n) => {
          const b = S.books.get(n.bookId);
          const c = noteView(n, b);
          c.append(el('button', { class: 'btn ghost sm open', type: 'button', onclick: () => LT.openBook(n.bookId, { n: n.loc.n, noteId: n.id }) }, 'Abrir en el libro ', LT.icon('next', 16)));
          return c;
        })));
    }
  };

  /* ---------- Idea al azar ---------- */
  LT.openRandom = () => {
    const pool = Array.from(S.notes.values()).filter((n) => S.books.has(n.bookId));
    if (!pool.length) { LT.toast('Todavía no hay notas.'); return; }
    const pref = pool.filter((n) => n.type !== 'quote');
    const from = pref.length ? pref : pool;
    let cur = null;
    const slot = el('div', { class: 'rnd-slot' });
    const open = el('button', { class: 'btn primary', type: 'button' }, 'Abrir en el libro');
    const show = () => {
      let n;
      do { n = from[Math.floor(Math.random() * from.length)]; } while (from.length > 1 && cur && n.id === cur.id);
      cur = n;
      slot.replaceChildren(noteView(n, S.books.get(n.bookId)));
    };
    const close = () => ov.remove();
    open.onclick = () => { close(); LT.openBook(cur.bookId, { n: cur.loc.n, noteId: cur.id }); };
    const ov = el('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) close(); } },
      el('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Idea al azar' },
        el('div', { class: 'sheet-h' }, el('h2', { text: 'Idea al azar' }), el('button', { class: 'ib', type: 'button', 'aria-label': 'Cerrar', onclick: close }, LT.icon('close'))),
        slot,
        el('div', { class: 'ed-actions' }, el('button', { class: 'btn', type: 'button', onclick: show }, LT.icon('shuffle'), 'Otra'), open)));
    document.body.append(ov);
    show();
  };

  /* ---------- Añadir libro ---------- */
  LT.openAddBook = () => {
    const st = { file: null, fmt: '', buf: null, pages: 0, titleTouched: false, authorTouched: false, langTouched: false };
    const status = el('p', { class: 'ed-status', role: 'status' });
    const say = (m) => { status.className = 'ed-status info'; status.textContent = m; };
    const fail = (m) => { status.className = 'ed-status'; status.textContent = m; };
    const title = el('input', { id: 'ab-title', type: 'text', placeholder: 'Título', oninput: () => { st.titleTouched = true; } });
    const author = el('input', { id: 'ab-author', type: 'text', placeholder: 'Autor', oninput: () => { st.authorTouched = true; } });
    const lang = el('select', { id: 'ab-lang', onchange: () => { st.langTouched = true; } }, ...Object.entries(LT.LANGS).map(([k, v]) => el('option', { value: k, text: v })));
    const fname = el('span', { class: 'fname', text: 'Elige un PDF o un ePub' });
    const go = el('button', { class: 'btn primary', type: 'button' }, 'Añadir a la biblioteca');
    const close = () => ov.remove();

    const fileIn = el('input', {
      id: 'ab-file', type: 'file', class: 'file-in', accept: '.pdf,.epub,application/pdf,application/epub+zip',
      onchange: async () => {
        const f = fileIn.files[0];
        if (!f) return;
        const ext = (f.name.split('.').pop() || '').toLowerCase();
        if (ext !== 'pdf' && ext !== 'epub') { fail('Solo se admiten archivos PDF o ePub.'); return; }
        Object.assign(st, { file: f, fmt: ext, buf: null, pages: 0 });
        fname.textContent = f.name + ' · ' + (f.size / 1048576).toFixed(1) + ' MB';
        status.textContent = '';
        if (!st.titleTouched) title.value = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (ext !== 'pdf') return;
        go.disabled = true;
        try {
          say('Leyendo el PDF…');
          const pdfjs = await LT.loadPdfJs();
          st.buf = await f.arrayBuffer();
          const doc = await pdfjs.getDocument({ data: new Uint8Array(st.buf.slice(0)) }).promise;
          st.pages = doc.numPages;
          const md = await doc.getMetadata().catch(() => null);
          const info = (md && md.info) || {};
          if (!st.titleTouched && info.Title && info.Title.trim().length > 2) title.value = info.Title.trim();
          if (!st.authorTouched && info.Author) author.value = info.Author.trim();
          doc.destroy();
          status.textContent = '';
        } catch (e) { st.file = null; fail('No he podido leer este PDF. ' + (e.message || '')); }
        go.disabled = false;
      }
    });

    go.addEventListener('click', async () => {
      if (!st.file) { fail('Elige primero un archivo.'); return; }
      go.disabled = true;
      let uploaded = null;
      try {
        const id = LT.uid('b');
        let book;
        if (st.fmt === 'pdf') {
          say('Subiendo el libro…');
          const r = await S.upload(new Blob([st.buf || (await st.file.arrayBuffer())], { type: 'application/pdf' }), 'application/pdf');
          uploaded = [r.id];
          book = { format: 'pdf', assetId: r.id, pages: st.pages, imageIds: [] };
        } else {
          const data = await LT.importEpub(st.file, say);
          uploaded = data.imageIds.slice();
          say('Guardando el libro…');
          const blob = new Blob([JSON.stringify({ v: 1, chapters: data.chapters })], { type: 'application/json' });
          
          const r = await S.upload(blob, 'application/json');
          uploaded.push(r.id);
          const o = await S.upload(new Blob([await st.file.arrayBuffer()], { type: 'application/epub+zip' }), 'application/epub+zip');
          uploaded.push(o.id);
          book = { format: 'epub', assetId: r.id, origId: o.id, chapters: data.chapters.length, imageIds: data.imageIds };
          if (!st.titleTouched && data.title) title.value = data.title;
          if (!st.authorTouched && data.author) author.value = data.author;
          if (!st.langTouched && /^en/i.test(data.language || '')) lang.value = 'en';
        }
        Object.assign(book, { id, title: title.value.trim() || st.file.name, author: author.value.trim(), lang: lang.value, size: st.file.size, createdAt: Date.now() });
        await S.saveBook(book);
        close();
        LT.toast('Libro añadido');
        LT.openBook(id);
      } catch (e) {
        console.error(e);
        if (uploaded) uploaded.forEach((u) => S.deleteBlob(u).catch(() => {}));
        fail('No se pudo añadir el libro. ' + LT.errMsg(e));
        go.disabled = false;
      }
    });

    const ov = el('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) close(); } },
      el('form', { class: 'sheet', role: 'dialog', 'aria-label': 'Añadir libro', onsubmit: (e) => e.preventDefault() },
        el('div', { class: 'sheet-h' }, el('h2', { text: 'Añadir libro' }), el('button', { class: 'ib', type: 'button', 'aria-label': 'Cerrar', onclick: close }, LT.icon('close'))),
        el('label', { class: 'drop', for: 'ab-file' }, LT.icon('book', 22), fname, fileIn),
        el('label', { for: 'ab-title' }, 'Título'), title,
        el('label', { for: 'ab-author' }, 'Autor'), author,
        el('label', { for: 'ab-lang' }, 'Idioma del libro'), lang,
        el('p', { class: 'sub small', text: 'El libro se guarda en este dispositivo para leerlo sin internet. En un ePub se lee una versión simplificada del texto, pero también se conserva el archivo original.' }),
        status,
        el('div', { class: 'ed-actions' }, go, el('button', { class: 'btn', type: 'button', onclick: close }, 'Cancelar'))));
    document.body.append(ov);
  };

  /* ---------- Rutas ---------- */
  let view = null;
  let lastStatus = null;
  const destroyView = () => { if (view && view.inst.destroy) view.inst.destroy(); view = null; };

  function message(title, text) {
    host().replaceChildren(el('div', { class: 'msg' }, el('h2', { text: title }), el('p', { class: 'sub', text })));
  }

  function route() {
    const a = host();
    if (S.status === 'loading') { destroyView(); a.replaceChildren(el('div', { class: 'boot' }, 'Abriendo tu biblioteca…')); return; }
    
    if (S.status === 'error') { destroyView(); message('No se pudo abrir la biblioteca', 'Recarga la página. ' + (S.error ? LT.errMsg(S.error) : '')); return; }
    const m = /^#libro-([A-Za-z0-9]+)$/.exec(location.hash);
    if (m) {
      if (view && view.kind === 'book' && view.id === m[1]) {
        if (LT.jump) { view.inst.jumpTo(LT.jump.n, LT.jump.noteId); LT.jump = null; }
        return;
      }
      destroyView();
      const inst = new LT.BookView(a, m[1], LT.jump);
      LT.jump = null;
      view = { kind: 'book', id: m[1], inst };
      inst.mount();
    } else {
      if (view && view.kind === 'home') return;
      destroyView();
      const h = new LT.Home(a);
      view = { kind: 'home', inst: h };
      h.update();
    }
  }

  function start(data) {
    Object.assign(LT.hot, data || {});
    S.subscribe(() => {
      if (S.status !== lastStatus) { lastStatus = S.status; route(); }
      else if (view && view.kind === 'home') view.inst.update();
    });
    window.addEventListener('hashchange', route);
    setTimeout(() => { const b = document.querySelector('.boot'); if (S.status === 'loading' && b) b.textContent = 'Tarda más de lo normal. Comprueba tu conexión.'; }, 10000);
    S.init();
    route();
  }

  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => LT.hot);
  if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
})();

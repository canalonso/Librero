/* Vista de un libro: lector + panel de notas (dos paneles; en móvil se desliza de uno a otro) */
(function () {
  const LT = window.LT;
  const el = LT.el;

  LT.BookView = class {
    constructor(host, bookId, jump) {
      this.host = host; this.id = bookId; this.jump = jump || null;
      this.alive = true; this.loc = { n: 1, frac: 0 }; this.sel = null; this.pane = 0;
      this.lastSaved = '';
    }

    get book() { return LT.store.books.get(this.id); }

    async mount() {
      const book = this.book;
      if (!book) {
        this.host.replaceChildren(el('div', { class: 'msg' }, el('p', { text: 'No encuentro este libro.' }), el('a', { class: 'btn', href: '#' }, 'Volver a la biblioteca')));
        return;
      }
      const isEpub = book.format === 'epub';
      this.reader = isEpub
        ? new LT.EpubReader(book, { getHighlights: () => this.highlights(), onChange: (p) => this.onReader(p) })
        : new LT.PdfReader(book, { getHighlights: () => this.highlights(), onChange: (p) => this.onReader(p) });

      this.panel = new LT.NotesPanel({
        book,
        getLoc: () => this.loc,
        locShort: (n) => (isEpub ? 'Cap. ' + n : 'p. ' + n),
        locLong: (n) => {
          if (!isEpub) return 'Página ' + n;
          const t = this.reader.chapterTitles && this.reader.chapterTitles[n - 1];
          return 'Capítulo ' + n + (t ? ' · ' + t : '');
        },
        total: () => this.reader.total || book.pages || book.chapters || 1,
        chapterTitles: () => (isEpub ? this.reader.chapterTitles || [] : null),
        jump: (n, id) => this.jumpTo(n, id)
      });

      this.tabBook = el('button', { type: 'button', role: 'tab', class: 'tab', onclick: () => this.showPane(0, true) }, 'Libro');
      this.tabNotes = el('button', { type: 'button', role: 'tab', class: 'tab', onclick: () => this.showPane(1, true) }, 'Notas ', el('span', { class: 'count' }));
      this.countEl = this.tabNotes.querySelector('.count');

      this.selText = el('span', { class: 'sel-text' });
      this.selbar = el('div', { class: 'selbar', hidden: true, onmousedown: (e) => e.preventDefault() },
        this.selText,
        el('button', { class: 'btn sm', type: 'button', onclick: () => this.fromSel('quote', true) }, 'Subrayar'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => this.fromSel('quote', false) }, 'Anotar'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => this.fromSel('idea', false) }, 'Idea clave'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => this.openTranslate() }, 'Traducir'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => this.markFromSel() }, 'Capítulo'));
      this.trbox = el('div', { class: 'trbox', hidden: true, role: 'dialog', 'aria-label': 'Traducción' });
      this.reader.root.append(this.selbar, this.trbox);

      this.panes = el('div', { class: 'panes' },
        el('div', { class: 'pane pane-book' }, this.reader.root),
        el('div', { class: 'pane pane-notes' }, this.panel.el));
      this.panes.addEventListener('scroll', LT.debounce(() => this.syncTabs(), 60), { passive: true });

      const top = el('header', { class: 'bk-top' },
        el('a', { class: 'ib', href: '#', 'aria-label': 'Volver a la biblioteca', title: 'Biblioteca' }, LT.icon('back', 22)),
        el('div', { class: 'bk-title' }, el('strong', { text: book.title }), book.author ? el('span', { class: 'sub', text: book.author }) : null),
        el('div', { class: 'tabs', role: 'tablist' }, this.tabBook, this.tabNotes),
        el('button', { class: 'ib', type: 'button', 'aria-label': 'Ajustes del libro', title: 'Ajustes del libro', onclick: () => this.openSettings() }, LT.icon('gear')));
      this.top = top;
      this.root = el('div', { class: 'bk' }, top, this.panes);
      this.host.replaceChildren(this.root);
      this.syncTabs();

      this.unsub = LT.store.subscribe(() => this.onStore());
      this.onSel = LT.debounce(() => this.checkSelection(), 200);
      document.addEventListener('selectionchange', this.onSel);
      this.onKey = (e) => {
        if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) return;
        if (isEpub || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'ArrowRight') this.reader.goTo(this.reader.n + 1);
        else if (e.key === 'ArrowLeft') this.reader.goTo(this.reader.n - 1);
      };
      document.addEventListener('keydown', this.onKey);
      this.reader.contentEl.addEventListener('click', (e) => {
        const m = e.target.closest && e.target.closest('mark.lt-hl');
        if (m && window.getSelection().isCollapsed) this.focusNote(m.dataset.note);
      });

      const prog = LT.store.progress.get(this.id);
      let start = this.jump && this.jump.n ? { n: this.jump.n, frac: 0 } : prog ? { n: prog.n || 1, frac: prog.frac || 0 } : { n: 1, frac: 0 };
      this.loc = { n: start.n, frac: start.frac };
      this.panel.update();
      this.updateCount();
      try {
        await this.reader.open(start.n, start.frac);
      } catch (e) {
        console.error(e);
        this.reader.root.prepend(el('div', { class: 'msg err' }, el('p', { text: 'No se pudo abrir el libro.' }), el('p', { class: 'sub', text: e.message || String(e) })));
        return;
      }
      this.loc = Object.assign({}, this.reader.pos());
      this.panel.update();
      if (this.jump && this.jump.noteId) setTimeout(() => this.focusNote(this.jump.noteId), 350);
      const d = LT.hot.draft;
      if (d && d.bookId === this.id) { this.showPane(1); this.panel.restoreDraft(d); }
    }

    highlights() {
      const n = this.reader && this.reader.n;
      return LT.store.notesOf(this.id).filter((x) => x.quote && x.loc && x.loc.n === n);
    }

    updateCount() { this.countEl.textContent = String(LT.store.notesOf(this.id).length); }

    onStore() {
      if (!this.alive) return;
      if (!this.book) { location.hash = ''; return; }
      this.updateCount();
      this.panel.update();
      if (this.reader) this.reader.refreshHighlights();
    }

    onReader(pos) {
      this.loc = { n: pos.n, frac: pos.frac || 0 };
      this.panel.update();
      this.hideSel();
      this.saveProgress();
    }

    saveProgress() {
      clearTimeout(this.progT);
      this.progT = setTimeout(() => {
        const p = { n: this.loc.n, frac: Math.round((this.loc.frac || 0) * 1000) / 1000 };
        const key = p.n + ':' + p.frac;
        if (key === this.lastSaved) return;
        this.lastSaved = key;
        LT.store.saveProgress(this.id, Object.assign({ at: Date.now() }, p)).catch(() => {});
      }, 1500);
    }

    jumpTo(n, noteId) {
      this.showPane(0, true);
      this.reader.goTo(n);
      if (noteId) setTimeout(() => this.focusNote(noteId), 400);
    }

    focusNote(id) {
      this.showPane(1, true);
      this.panel.reveal(id);
    }

    /* Paneles y pestañas (móvil) */
    scrollable() { return this.panes.scrollWidth > this.panes.clientWidth + 2; }
    showPane(i, smooth) {
      this.pane = i;
      if (this.scrollable()) this.panes.scrollTo({ left: i * this.panes.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
      this.paintTabs();
    }
    syncTabs() {
      if (this.scrollable()) this.pane = Math.round(this.panes.scrollLeft / Math.max(1, this.panes.clientWidth));
      this.paintTabs();
    }
    paintTabs() {
      this.tabBook.setAttribute('aria-selected', String(this.pane === 0));
      this.tabNotes.setAttribute('aria-selected', String(this.pane === 1));
    }

    /* Selección de texto en el libro */
    checkSelection() {
      if (!this.alive || !this.reader) return;
      const sel = window.getSelection();
      const root = this.reader.contentEl;
      if (!sel || sel.isCollapsed || !sel.rangeCount || !root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) { this.hideSel(); return; }
      const text = sel.toString().replace(/\s+/g, ' ').trim();
      if (text.length < 3) { this.hideSel(); return; }
      let frac;
      try { if (this.reader.fracAtRange) frac = this.reader.fracAtRange(sel.getRangeAt(0)); } catch (e) { /* nada */ }
      this.sel = { text: text.slice(0, 1500), n: this.reader.n, frac };
      this.selText.textContent = text.length > 90 ? text.slice(0, 90) + '…' : text;
      this.selbar.hidden = false;
    }
    hideSel() { if (this.selbar) this.selbar.hidden = true; }

    fromSel(type, instant) {
      const s = this.sel;
      if (!s) return;
      this.hideSel();
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
      if (instant) { this.panel.quickSave({ type, quote: s.text, n: s.n }); return; }
      this.showPane(1, true);
      this.panel.startNew({ type, quote: s.text, n: s.n });
    }

    /* Marcar el texto seleccionado como capítulo */
    async markFromSel() {
      const s = this.sel;
      if (!s) return;
      this.hideSel();
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
      const title = s.text.length > 90 ? s.text.slice(0, 90) + '…' : s.text;
      const m = { title, n: s.n, quote: s.text.slice(0, 200) };
      if (s.frac != null) m.frac = s.frac;
      try { await LT.addMark(this.id, m); LT.toast('Capítulo marcado. Lo verás en el índice.'); } catch (e) { LT.toast('No se pudo marcar. ' + LT.errMsg(e), true); }
    }

    /* Traducción de la selección */
    async openTranslate() {
      const s = this.sel;
      if (!s) return;
      this.hideSel();
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
      const lang = this.book.lang;
      const box = this.trbox;
      let result = '';
      const close = () => { box.hidden = true; };
      const paint = (state, msg) => {
        const src = s.text.length > 160 ? s.text.slice(0, 160) + '…' : s.text;
        const kids = [el('div', { class: 'tr-h' }, el('strong', { text: 'Traducción' }), el('button', { class: 'ib', type: 'button', 'aria-label': 'Cerrar', onclick: close }, LT.icon('close', 18))),
          el('p', { class: 'tr-src', text: src })];
        if (state === 'loading') kids.push(el('p', { class: 'tr-res muted', text: 'Traduciendo…' }));
        if (state === 'ok') kids.push(el('p', { class: 'tr-res', text: result }));
        if (state === 'err') {
          kids.push(el('p', { class: 'tr-res err', text: msg.message }));
          if (msg.code === 'quota') {
            const em = el('input', { type: 'email', placeholder: 'tu@correo.com', value: LT.getTransEmail(), 'aria-label': 'Correo para ampliar el límite' });
            kids.push(el('p', { class: 'sub small', text: 'Con tu correo el límite diario sube mucho (es gratis):' }),
              el('div', { class: 'tr-mail' }, em, el('button', { class: 'btn sm primary', type: 'button', onclick: () => { LT.setTransEmail(em.value.trim()); run(); } }, 'Reintentar')));
          }
        }
        const acts = el('div', { class: 'tr-acts' });
        if (state === 'ok') {
          acts.append(
            el('button', { class: 'btn sm primary', type: 'button', onclick: () => { close(); this.panel.quickSave({ type: 'quote', quote: s.text, n: s.n, translation: result }); } }, 'Guardar'),
            el('button', { class: 'btn sm', type: 'button', onclick: () => { close(); this.showPane(1, true); this.panel.startNew({ type: 'quote', quote: s.text, n: s.n, translation: result }); } }, 'Editar…'),
            el('button', { class: 'btn sm', type: 'button', onclick: () => { try { navigator.clipboard.writeText(result); LT.toast('Copiado'); } catch (e) { /* nada */ } } }, 'Copiar'));
        }
        acts.append(
          el('a', { class: 'btn sm', href: LT.deeplUrl(s.text, lang), target: '_blank', rel: 'noopener noreferrer' }, 'DeepL'),
          el('a', { class: 'btn sm', href: LT.googleUrl(s.text, lang), target: '_blank', rel: 'noopener noreferrer' }, 'Google'));
        kids.push(acts);
        box.replaceChildren(...kids);
      };
      const run = async () => {
        paint('loading');
        try { result = await LT.translate(s.text, lang); paint('ok'); } catch (e) { paint('err', e); }
      };
      box.hidden = false;
      run();
    }

    /* Ajustes del libro */
    openSettings() {
      const book = this.book;
      if (!book) return;
      const title = el('input', { id: 'bs-title', type: 'text', value: book.title });
      const author = el('input', { id: 'bs-author', type: 'text', value: book.author || '' });
      const lang = el('select', { id: 'bs-lang' }, ...Object.entries(LT.LANGS).map(([k, v]) => el('option', { value: k, text: v })));
      lang.value = book.lang || 'es';
      const status = el('p', { class: 'ed-status', role: 'alert' });
      const close = () => ov.remove();
      const save = el('button', { class: 'btn primary', type: 'button', onclick: async () => {
        if (!title.value.trim()) { status.textContent = 'El título no puede estar vacío.'; return; }
        try {
          await LT.store.updateBook(book.id, { title: title.value.trim(), author: author.value.trim(), lang: lang.value });
          this.top.querySelector('.bk-title').replaceChildren(el('strong', { text: title.value.trim() }), author.value.trim() ? el('span', { class: 'sub', text: author.value.trim() }) : '');
          close(); LT.toast('Datos guardados');
        } catch (e) { status.textContent = LT.errMsg(e); }
      } }, 'Guardar');
      const delBox = el('div', { class: 'danger-zone' });
      const delBtn = el('button', { class: 'btn danger-o', type: 'button', onclick: () => {
        delBox.replaceChildren(el('p', { text: 'Se borrarán el libro, su archivo y todas sus notas. No se puede deshacer.' }),
          el('div', { class: 'ed-actions' },
            el('button', { class: 'btn danger', type: 'button', onclick: async (ev) => {
              ev.target.disabled = true;
              try { await LT.store.deleteBook(book.id); close(); LT.toast('Libro eliminado'); location.hash = ''; } catch (e) { status.textContent = LT.errMsg(e); ev.target.disabled = false; }
            } }, 'Sí, eliminar el libro'),
            el('button', { class: 'btn', type: 'button', onclick: () => delBox.replaceChildren(delBtn) }, 'Cancelar')));
      } }, 'Eliminar libro…');
      delBox.append(delBtn);
      const ov = el('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) close(); } },
        el('form', { class: 'sheet', onsubmit: (e) => e.preventDefault(), role: 'dialog', 'aria-label': 'Ajustes del libro' },
          el('div', { class: 'sheet-h' }, el('h2', { text: 'Ajustes del libro' }), el('button', { class: 'ib', type: 'button', 'aria-label': 'Cerrar', onclick: close }, LT.icon('close'))),
          el('label', { for: 'bs-title' }, 'Título'), title,
          el('label', { for: 'bs-author' }, 'Autor'), author,
          el('label', { for: 'bs-lang' }, 'Idioma del libro'), lang,
          status,
          el('div', { class: 'ed-actions' }, save, el('button', { class: 'btn', type: 'button', onclick: close }, 'Cancelar')),
          delBox));
      document.body.append(ov);
      title.focus();
    }

    destroy() {
      this.alive = false;
      clearTimeout(this.progT);
      if (this.unsub) this.unsub();
      if (this.onSel) { this.onSel.cancel(); document.removeEventListener('selectionchange', this.onSel); }
      if (this.onKey) document.removeEventListener('keydown', this.onKey);
      if (this.reader) {
        const p = this.reader.pos ? this.reader.pos() : this.loc;
        const key = p.n + ':' + (Math.round((p.frac || 0) * 1000) / 1000);
        if (key !== this.lastSaved && LT.store.books.has(this.id)) {
          LT.store.saveProgress(this.id, { at: Date.now(), n: p.n, frac: Math.round((p.frac || 0) * 1000) / 1000 }).catch(() => {});
        }
        this.reader.destroy();
      }
    }
  };
})();

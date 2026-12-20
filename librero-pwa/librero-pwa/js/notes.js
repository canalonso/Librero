/* Panel de notas: ideas clave, subrayados y "cómo lo aplico", ligados a página o capítulo */
(function () {
  const LT = window.LT;
  const el = LT.el;

  LT.NotesPanel = class {
    /* ctx: { book, getLoc(), locShort(n), locLong(n), total(), chapterTitles(), jump(n, id) } */
    constructor(ctx) {
      this.ctx = ctx;
      this.scope = LT.hot.scope || 'part';
      this.filter = LT.hot.filter || 'all';
      this.editor = null;
      this.stale = false;
      this.build();
    }

    build() {
      this.locEl = el('strong', { class: 'np-loc' });
      this.addBtn = el('button', { class: 'btn primary sm', type: 'button', onclick: () => this.startNew() }, LT.icon('plus'), 'Añadir');
      this.seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Qué notas ver' },
        this.segBtn('part', 'Esta parte'), this.segBtn('all', 'Todo el libro'));
      this.chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por tipo' });
      this.list = el('div', { class: 'np-list' });
      this.el = el('section', { class: 'np', 'aria-label': 'Notas' },
        el('div', { class: 'np-head' }, el('div', { class: 'np-where' }, el('span', { class: 'kicker', text: 'Notas de' }), this.locEl), this.addBtn),
        el('div', { class: 'np-controls' }, this.seg, this.chips),
        this.list);
    }

    segBtn(v, label) {
      return el('button', {
        type: 'button', class: 'seg-b', dataset: { v }, 'aria-pressed': String(this.scope === v),
        onclick: () => { this.scope = v; LT.hot.scope = v; this.update(true); }
      }, label);
    }

    /* Notas del libro según el ámbito (sin filtrar por tipo) */
    scoped() {
      const all = LT.store.notesOf(this.ctx.book.id);
      if (this.scope === 'all') return all;
      const n = this.ctx.getLoc().n;
      return all.filter((x) => x.loc && x.loc.n === n);
    }

    update(force) {
      const loc = this.ctx.getLoc();
      this.locEl.textContent = this.ctx.locLong(loc.n);
      this.seg.querySelectorAll('.seg-b').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === this.scope)));
      this.renderChips();
      if (this.editor) {
        if (force) this.closeEditor();
        else { this.stale = true; return; }
      }
      this.renderList();
    }

    renderChips() {
      const sc = this.scoped();
      const defs = [['all', 'Todas', sc.length]].concat(LT.TYPE_ORDER.map((t) => [t, LT.TYPES[t], sc.filter((n) => n.type === t).length]));
      this.chips.replaceChildren(...defs.map(([v, label, c]) => el('button', {
        type: 'button', class: 'chip' + (this.filter === v ? ' on' : ''), 'aria-pressed': String(this.filter === v),
        onclick: () => { this.filter = v; LT.hot.filter = v; this.update(); }
      }, label, el('span', { class: 'count', text: String(c) }))));
    }

    sorted(arr) {
      return arr.slice().sort((a, b) => ((a.loc && a.loc.n) || 0) - ((b.loc && b.loc.n) || 0) || (a.createdAt || 0) - (b.createdAt || 0));
    }

    renderList() {
      this.stale = false;
      const items = this.sorted(this.scoped().filter((n) => this.filter === 'all' || n.type === this.filter));
      this.list.replaceChildren();
      if (!items.length) {
        const part = this.scope === 'part';
        this.list.append(el('div', { class: 'empty' },
          el('p', { text: part ? 'Nada anotado en ' + this.ctx.locLong(this.ctx.getLoc().n).toLowerCase() + '.' : 'Este libro aún no tiene notas' + (this.filter !== 'all' ? ' de este tipo.' : '.') }),
          el('p', { class: 'sub', text: 'Selecciona un texto del libro para guardarlo, o pulsa Añadir.' })));
        return;
      }
      if (this.scope === 'all' && this.filter === 'all') {
        for (const t of LT.TYPE_ORDER) {
          const g = items.filter((n) => n.type === t);
          if (!g.length) continue;
          this.list.append(el('h3', { class: 'np-group' }, LT.TYPES[t], el('span', { class: 'count', text: String(g.length) })), ...g.map((n) => this.card(n)));
        }
      } else {
        this.list.append(...items.map((n) => this.card(n)));
      }
    }

    card(n) {
      const showLoc = this.scope === 'all';
      return el('article', { class: 'note note--' + n.type, dataset: { id: n.id } },
        el('header', { class: 'note-h' },
          el('span', { class: 'tag tag--' + n.type, text: LT.TYPES[n.type] || 'Nota' }),
          showLoc ? el('button', { class: 'loc', type: 'button', title: 'Ir al texto en el libro', onclick: () => this.ctx.jump(n.loc.n, n.id) }, this.ctx.locShort(n.loc.n), ' →') : null,
          el('span', { class: 'grow' }),
          el('button', { class: 'btn ghost sm', type: 'button', onclick: () => this.startEdit(n) }, LT.icon('edit', 16), 'Editar')),
        n.quote ? el('blockquote', { class: 'quote', text: n.quote }) : null,
        n.text ? el('p', { class: 'ntext', text: n.text }) : null,
        n.translation ? el('p', { class: 'trans' }, el('span', { class: 'lbl', text: 'Traducción' }), n.translation) : null);
    }

    /* Guardado directo de un subrayado, sin abrir el editor */
    async quickSave(o) {
      const now = Date.now();
      try {
        await LT.store.saveNote({ id: LT.uid('n'), bookId: this.ctx.book.id, type: o.type || 'quote', quote: o.quote, text: '', translation: o.translation || '', loc: { n: o.n }, createdAt: now, updatedAt: now });
        LT.toast(o.translation ? 'Guardado con traducción' : 'Subrayado guardado');
      } catch (e) { LT.toast('No se pudo guardar. ' + LT.errMsg(e), true); }
    }

    startNew(o) {
      o = o || {};
      this.openEditor(null, { type: o.type || 'idea', quote: o.quote || '', text: '', translation: o.translation || '', n: o.n || this.ctx.getLoc().n });
    }
    startEdit(note) {
      this.openEditor(note.id, { type: note.type, quote: note.quote || '', text: note.text || '', translation: note.translation || '', n: (note.loc && note.loc.n) || 1 });
    }
    restoreDraft(d) { this.openEditor(d.id, d.fields); }

    closeEditor() {
      if (this.editor) this.editor.node.remove();
      this.editor = null;
      LT.hot.draft = null;
      this.renderList();
    }

    openEditor(id, f) {
      if (this.editor) { this.editor.node.remove(); this.editor = null; }
      f = Object.assign({}, f);
      const bookId = this.ctx.book.id;
      const mem = () => { LT.hot.draft = { bookId, id, fields: Object.assign({}, f) }; };
      const empty = this.list.querySelector('.empty');
      if (empty) empty.remove();

      const typeRow = el('div', { class: 'type-pick', role: 'radiogroup', 'aria-label': 'Tipo de nota' });
      const paintTypes = () => typeRow.replaceChildren(...LT.TYPE_ORDER.map((t) => el('button', {
        type: 'button', role: 'radio', 'aria-checked': String(f.type === t), class: 'chip tag-' + t + (f.type === t ? ' on' : ''),
        onclick: () => { f.type = t; paintTypes(); mem(); }
      }, LT.TYPES[t])));
      paintTypes();

      const area = (key, idv, label, rows, ph) => {
        const t = el('textarea', { id: idv, rows: String(rows), placeholder: ph, oninput: () => { f[key] = t.value; mem(); } });
        t.value = f[key] || '';
        return [el('label', { for: idv }, label), t];
      };
      const [qL, qT] = area('quote', 'ed-quote', 'Cita del libro', 3, 'Texto del libro (opcional)');
      const [tL, tT] = area('text', 'ed-text', 'Tu nota', 4, 'Qué significa para ti');
      const [rL, rT] = area('translation', 'ed-trans', 'Traducción', 3, 'La cita o la idea en español');

      const trBtn = el('button', { class: 'btn sm', type: 'button', onclick: async () => {
        const src = (f.quote || f.text || '').trim();
        if (!src) { trStat.textContent = 'Escribe o pega primero la cita.'; return; }
        trBtn.disabled = true; trStat.className = 'ed-status info'; trStat.textContent = 'Traduciendo…';
        try { const t = await LT.translate(src, this.ctx.book.lang); rT.value = t; f.translation = t; mem(); trStat.textContent = ''; }
        catch (e) { trStat.className = 'ed-status'; trStat.textContent = e.message; }
        trBtn.disabled = false;
      } }, 'Traducir la cita');
      const trStat = el('p', { class: 'ed-status' });

      const total = this.ctx.total();
      const titles = this.ctx.chapterTitles();
      let locCtl;
      if (titles) {
        locCtl = el('select', { id: 'ed-n', onchange: () => { f.n = parseInt(locCtl.value, 10); mem(); } },
          ...titles.map((t, i) => el('option', { value: String(i + 1), text: (i + 1) + '. ' + t })));
        locCtl.value = String(f.n);
      } else {
        locCtl = el('input', { id: 'ed-n', type: 'number', min: '1', max: String(total), value: String(f.n), oninput: () => { f.n = Math.max(1, Math.min(total, parseInt(locCtl.value, 10) || 1)); mem(); } });
      }

      const status = el('p', { class: 'ed-status', role: 'alert' });
      const saveBtn = el('button', { class: 'btn primary', type: 'button' }, 'Guardar');
      const cancelBtn = el('button', { class: 'btn', type: 'button', onclick: () => this.closeEditor() }, 'Cancelar');
      const actions = el('div', { class: 'ed-actions' }, saveBtn, cancelBtn);
      if (id) {
        const del = el('button', { class: 'btn danger-o', type: 'button', onclick: () => {
          const ask = el('div', { class: 'ed-confirm' }, el('span', { text: '¿Borrar esta nota?' }),
            el('button', { class: 'btn danger', type: 'button', onclick: async () => {
              try { await LT.store.deleteNote(id); this.closeEditor(); this.update(); LT.toast('Nota borrada'); } catch (e) { status.textContent = LT.errMsg(e); }
            } }, 'Sí, borrar'),
            el('button', { class: 'btn', type: 'button', onclick: () => ask.replaceWith(del) }, 'No'));
          del.replaceWith(ask);
        } }, 'Borrar');
        actions.append(el('span', { class: 'grow' }), del);
      }

      saveBtn.addEventListener('click', async () => {
        const quote = (f.quote || '').trim(); const text = (f.text || '').trim(); const translation = (f.translation || '').trim();
        if (!quote && !text && !translation) { status.textContent = 'Escribe algo antes de guardar.'; return; }
        saveBtn.disabled = true; status.textContent = '';
        const now = Date.now();
        try {
          if (id) await LT.store.updateNote(id, { type: f.type, quote, text, translation, loc: { n: f.n }, updatedAt: now });
          else await LT.store.saveNote({ id: LT.uid('n'), bookId, type: f.type, quote, text, translation, loc: { n: f.n }, createdAt: now, updatedAt: now });
          this.closeEditor();
          if (this.scope === 'part' && f.n !== this.ctx.getLoc().n) LT.toast('Guardada en ' + this.ctx.locLong(f.n));
          else LT.toast('Nota guardada');
          this.update();
        } catch (e) { saveBtn.disabled = false; status.textContent = 'No se pudo guardar. ' + LT.errMsg(e); }
      });

      const node = el('form', { class: 'note editor', onsubmit: (e) => e.preventDefault() },
        el('p', { class: 'kicker', text: id ? 'Editar nota' : 'Nueva nota' }),
        typeRow, qL, qT, tL, tT, rL, rT, trBtn, trStat,
        el('label', { for: 'ed-n' }, titles ? 'Capítulo' : 'Página'), locCtl,
        status, actions);
      this.editor = { id, node };
      const target = id && this.list.querySelector('[data-id="' + id + '"]');
      if (target) target.replaceWith(node); else this.list.prepend(node);
      mem();
      requestAnimationFrame(() => {
        node.scrollIntoView({ block: 'nearest' });
        (f.quote ? tT : qT).focus({ preventScroll: true });
      });
    }

    /* Lleva la vista a una nota concreta (desde un resaltado del texto) */
    reveal(id) {
      const note = LT.store.notes.get(id);
      if (!note) return;
      if (this.editor) return;
      if (this.scope === 'part' && note.loc.n !== this.ctx.getLoc().n) this.scope = 'all';
      this.filter = 'all'; LT.hot.scope = this.scope; LT.hot.filter = 'all';
      this.update();
      const card = this.list.querySelector('[data-id="' + id + '"]');
      if (!card) return;
      card.scrollIntoView({ block: 'center', behavior: 'smooth' });
      card.classList.add('flash');
      setTimeout(() => card.classList.remove('flash'), 1800);
    }
  };
})();

/* Marcas de capítulo y panel de índice (índice del libro + marcas propias) */
(function () {
  const LT = window.LT;
  const el = LT.el;

  LT.marksOf = (bookId) => {
    const b = LT.store.books.get(bookId);
    return (b && Array.isArray(b.marks)) ? b.marks : [];
  };
  const saveMarks = (bookId, marks) => LT.store.updateBook(bookId, { marks });
  LT.addMark = async (bookId, m) => {
    const mark = Object.assign({ id: LT.uid('m') }, m);
    await saveMarks(bookId, LT.marksOf(bookId).concat([mark]));
    return mark;
  };
  LT.renameMark = (bookId, id, title) => saveMarks(bookId, LT.marksOf(bookId).map((m) => (m.id === id ? Object.assign({}, m, { title }) : m)));
  LT.removeMark = (bookId, id) => saveMarks(bookId, LT.marksOf(bookId).filter((m) => m.id !== id));

  /* chapterItems(): [{title, n, level, count}] propios del libro. Devuelve { box, btn, close } */
  LT.makeToc = (reader, chapterItems) => {
    const bookId = reader.book.id;
    const box = el('div', { class: 'toc', hidden: true, role: 'dialog', 'aria-label': 'Índice' });
    const btn = el('button', { class: 'ib', type: 'button', 'aria-label': 'Índice', 'aria-expanded': 'false', onclick: () => toggle() }, LT.icon('list', 20));
    const close = () => { box.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    let editing = null;

    const merged = () => {
      const ch = chapterItems().map((c) => Object.assign({ frac: 0 }, c));
      const mk = LT.marksOf(bookId).map((m) => ({ title: m.title, n: m.n || 1, frac: m.frac || 0, level: 0, mark: m }));
      const all = ch.concat(mk);
      return all.map((x, i) => [x, i]).sort((a, b) => (a[0].n - b[0].n) || (a[0].frac - b[0].frac) || (a[1] - b[1])).map((p) => p[0]);
    };

    function row(it, active) {
      if (it.mark && editing === it.mark.id) {
        const inp = el('input', { type: 'text', class: 'toc-edit', value: it.title, 'aria-label': 'Nombre de la marca' });
        const ok = async () => { const t = inp.value.trim(); if (t) await LT.renameMark(bookId, it.mark.id, t.slice(0, 120)); editing = null; render(); };
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } else if (e.key === 'Escape') { editing = null; render(); } });
        setTimeout(() => inp.focus(), 0);
        return el('li', { class: 'toc-row' }, inp, el('button', { class: 'btn sm primary', type: 'button', onclick: ok }, 'Guardar'));
      }
      const go = () => { close(); reader.goToMark(it.mark || { n: it.n }); };
      const main = el('button', { type: 'button', class: 'toc-item' + (active ? ' on' : ''), style: 'padding-left:' + (12 + (it.level || 0) * 16) + 'px', onclick: go },
        it.mark ? LT.icon('bookmark', 14) : null,
        el('span', { class: 'toc-t', text: it.title }),
        it.count ? el('span', { class: 'toc-c', text: String(it.count) }) : null);
      if (!it.mark) return el('li', { class: 'toc-row' }, main);
      return el('li', { class: 'toc-row' }, main,
        el('button', { class: 'ib sm', type: 'button', 'aria-label': 'Renombrar marca', onclick: () => { editing = it.mark.id; render(); } }, LT.icon('edit', 15)),
        el('button', { class: 'ib sm', type: 'button', 'aria-label': 'Borrar marca', onclick: async () => { await LT.removeMark(bookId, it.mark.id); render(); } }, LT.icon('trash', 15)));
    }

    function render() {
      const items = merged();
      const p = reader.pos ? reader.pos() : { n: reader.n, frac: 0 };
      let active = -1;
      items.forEach((it, i) => { if (it.n < p.n || (it.n === p.n && it.frac <= (p.frac || 0) + 0.02)) active = i; });
      const name = el('input', { type: 'text', class: 'toc-name', placeholder: 'Nombre (opcional) y pulsa Marcar aquí', 'aria-label': 'Nombre de la marca' });
      const add = el('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
        const pos = reader.pos ? reader.pos() : { n: reader.n, frac: 0 };
        const title = name.value.trim() || (reader.kind === 'epub' ? 'Marca en el capítulo ' + pos.n : 'Página ' + pos.n);
        const m = { title: title.slice(0, 120), n: pos.n };
        if (reader.kind === 'epub') m.frac = Math.round((pos.frac || 0) * 1000) / 1000;
        await LT.addMark(bookId, m);
        LT.toast('Marca guardada');
        render();
      } }, 'Marcar aquí');
      const body = items.length
        ? el('ol', { class: 'toc-list' }, ...items.map((it, i) => row(it, i === active)))
        : el('p', { class: 'toc-empty', text: 'Este libro no trae índice. Marca tus capítulos: selecciona el título en el texto y pulsa «Capítulo», o usa «Marcar aquí».' });
      box.replaceChildren(
        el('div', { class: 'toc-h' }, el('strong', { text: 'Índice' }), el('button', { class: 'ib', type: 'button', 'aria-label': 'Cerrar índice', onclick: close }, LT.icon('close', 18))),
        body,
        el('div', { class: 'toc-add' }, name, add));
      const on = box.querySelector('.toc-item.on');
      if (on) requestAnimationFrame(() => on.scrollIntoView({ block: 'center' }));
    }
    function toggle() {
      const show = box.hidden;
      if (show) render();
      box.hidden = !show;
      btn.setAttribute('aria-expanded', String(show));
    }
    return { box, btn, close, render };
  };
})();

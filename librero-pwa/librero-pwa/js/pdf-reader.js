/* Lector de PDF: una página cada vez, con capa de texto para seleccionar */
(function () {
  const LT = window.LT;
  const PDF_JS = 'vendor/pdf.min.js';
  const PDF_WORKER = 'vendor/pdf.worker.min.js';

  LT.loadPdfJs = async () => {
    await LT.loadScript(PDF_JS);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    return window.pdfjsLib;
  };

  LT.PdfReader = class {
    /* opts: { getHighlights(): notas con cita de la página actual, onChange({n, frac}) } */
    constructor(book, opts) {
      this.book = book; this.opts = opts;
      this.kind = 'pdf'; this.n = 1; this.zoom = 1; this.total = 0; this.tok = 0;
      this.build();
    }

    build() {
      const el = LT.el;
      this.wrap = el('div', { class: 'pdf-wrap' });
      this.scroll = el('div', { class: 'reader-scroll', tabindex: '0' }, this.wrap);
      this.input = el('input', {
        type: 'number', min: '1', value: '1', class: 'pg-input', 'aria-label': 'Número de página',
        onchange: () => this.goTo(parseInt(this.input.value, 10) || this.n)
      });
      this.totalEl = el('span', { class: 'pg-total' });
      this.prevBtn = el('button', { class: 'ib', type: 'button', 'aria-label': 'Página anterior', onclick: () => this.goTo(this.n - 1) }, LT.icon('back', 22));
      this.nextBtn = el('button', { class: 'ib', type: 'button', 'aria-label': 'Página siguiente', onclick: () => this.goTo(this.n + 1) }, LT.icon('next', 22));
      this.bar = el('div', { class: 'reader-bar' },
        this.prevBtn,
        el('label', { class: 'pg' }, 'Pág.', this.input, '/', this.totalEl),
        this.nextBtn,
        el('span', { class: 'grow' }),
        (this.toc = LT.makeToc(this, () => this.outline || [])).btn,
        el('button', { class: 'ib', type: 'button', 'aria-label': 'Reducir', onclick: () => this.setZoom(this.zoom - 0.2) }, LT.icon('minus')),
        el('button', { class: 'ib', type: 'button', 'aria-label': 'Ampliar', onclick: () => this.setZoom(this.zoom + 0.2) }, LT.icon('plus')));
      this.root = el('div', { class: 'reader reader--pdf' }, this.scroll, this.toc.box, this.bar);
      this.contentEl = this.wrap;
      this.ro = new ResizeObserver(() => {
        const w = this.scroll.clientWidth;
        if (this.pdf && Math.abs(w - (this.lastW || 0)) > 3) this.rerender();
      });
    }

    async open(startN) {
      const pdfjs = await LT.loadPdfJs();
      const blob = await LT.store.blob(this.book.assetId);
      if (!blob) throw new Error('Este libro aún no está en este dispositivo. Conéctate a internet una vez para descargarlo.');
      const data = new Uint8Array(await blob.arrayBuffer());
      this.pdf = await pdfjs.getDocument({ data }).promise;
      this.total = this.pdf.numPages;
      this.loadOutline();
      this.totalEl.textContent = this.total;
      this.input.max = this.total;
      this.ro.observe(this.scroll);
      await this.goTo(startN || 1, { force: true, silent: true });
    }

    goToMark(m) { this.goTo(m.n || 1); }

    async loadOutline() {
      this.outline = [];
      try {
        const out = await this.pdf.getOutline();
        const items = [];
        const walk = async (list, level) => {
          for (const o of list || []) {
            let dest = o.dest;
            if (typeof dest === 'string') dest = await this.pdf.getDestination(dest);
            let n = null;
            if (Array.isArray(dest) && dest[0] != null) {
              try { n = typeof dest[0] === 'object' ? (await this.pdf.getPageIndex(dest[0])) + 1 : dest[0] + 1; } catch (e) { /* sin destino */ }
            }
            if (n && o.title && o.title.trim()) items.push({ title: o.title.trim(), n, level: Math.min(level, 3) });
            await walk(o.items, level + 1);
          }
        };
        await walk(out, 0);
        this.outline = items;
      } catch (e) { /* PDF sin índice */ }
    }

    setZoom(z) {
      this.zoom = Math.max(0.6, Math.min(3, Math.round(z * 10) / 10));
      this.rerender();
    }

    rerender() {
      clearTimeout(this.rt);
      this.rt = setTimeout(() => this.render(false), 120);
    }

    async goTo(n, o) {
      if (!this.pdf) return;
      n = Math.max(1, Math.min(this.total, Math.round(n) || 1));
      this.input.value = n;
      if (n === this.n && !(o && o.force)) return;
      this.n = n;
      this.prevBtn.disabled = n <= 1;
      this.nextBtn.disabled = n >= this.total;
      await this.render(true);
      if (!(o && o.silent)) this.opts.onChange({ n: this.n, frac: 0 });
    }

    pos() { return { n: this.n, frac: 0 }; }
    label(n) { return 'Página ' + (n || this.n); }

    async render(resetScroll) {
      const tok = ++this.tok;
      if (this.task) { try { this.task.cancel(); } catch (e) { /* nada */ } }
      try {
        const page = await this.pdf.getPage(this.n);
        if (tok !== this.tok) return;
        const base = page.getViewport({ scale: 1 });
        this.lastW = this.scroll.clientWidth;
        const avail = Math.max(220, this.lastW - 24);
        const scale = Math.min(avail / base.width, 3) * this.zoom;
        const vp = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        canvas.style.width = Math.floor(vp.width) + 'px';
        canvas.style.height = Math.floor(vp.height) + 'px';
        this.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null });
        await this.task.promise;
        if (tok !== this.tok) return;
        const text = document.createElement('div');
        text.className = 'textLayer';
        text.style.setProperty('--scale-factor', String(vp.scale));
        try {
          const tc = await page.getTextContent();
          if (tok !== this.tok) return;
          await window.pdfjsLib.renderTextLayer({ textContentSource: tc, container: text, viewport: vp, textDivs: [] }).promise;
        } catch (e) { /* PDF escaneado o sin texto */ }
        if (tok !== this.tok) return;
        this.wrap.style.width = Math.floor(vp.width) + 'px';
        this.wrap.style.height = Math.floor(vp.height) + 'px';
        this.wrap.replaceChildren(canvas, text);
        this.text = text;
        if (resetScroll) this.scroll.scrollTop = 0;
        this.refreshHighlights();
        this.root.classList.remove('is-error');
      } catch (e) {
        if (e && e.name === 'RenderingCancelledException') return;
        console.error(e);
        LT.toast('No se pudo dibujar la página: ' + (e.message || e), true);
      }
    }

    refreshHighlights() {
      if (!this.text) return;
      LT.clearHighlights(this.text);
      for (const n of this.opts.getHighlights()) LT.applyHighlight(this.text, n.quote, n.id);
    }

    destroy() {
      this.tok++;
      clearTimeout(this.rt);
      try { this.ro.disconnect(); } catch (e) { /* nada */ }
      try { if (this.task) this.task.cancel(); } catch (e) { /* nada */ }
      try { if (this.pdf) this.pdf.destroy(); } catch (e) { /* nada */ }
    }
  };
})();

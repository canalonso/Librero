/* Botón de estado de sincronización y hoja de inicio de sesión */
(function () {
  const LT = window.LT;
  const el = LT.el;
  const S = LT.store;

  const ago = (t) => {
    if (!t) return 'nunca';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'hace un momento';
    if (m < 60) return 'hace ' + m + ' min';
    const h = Math.round(m / 60);
    return h < 24 ? 'hace ' + h + ' h' : 'hace ' + Math.round(h / 24) + ' d';
  };

  LT.syncLabel = () => {
    const y = S.sync;
    if (!S.configured) return { t: 'Solo en este dispositivo', cls: 'off' };
    if (y.state === 'signedout') return { t: 'Iniciar sesión', cls: 'warn' };
    if (y.state === 'syncing') return { t: y.msg || 'Sincronizando…', cls: 'busy' };
    if (y.state === 'offline') return { t: y.pending ? 'Sin conexión · ' + y.pending + ' por enviar' : 'Sin conexión', cls: 'off' };
    if (y.state === 'error') return { t: 'Error al sincronizar', cls: 'bad' };
    if (y.state === 'warn') return { t: 'Sincronizado, con avisos', cls: 'warn' };
    if (y.state === 'ok') return { t: y.pending ? y.pending + ' por enviar' : 'Sincronizado', cls: 'ok' };
    return { t: '…', cls: 'off' };
  };

  LT.syncButton = () => {
    const b = el('button', { class: 'btn syncbtn', type: 'button', onclick: () => LT.openSync() });
    b.refresh = () => {
      const l = LT.syncLabel();
      b.className = 'btn syncbtn ' + l.cls;
      b.replaceChildren(LT.icon('sync', 16), el('span', { text: l.t }));
    };
    b.refresh();
    return b;
  };

  LT.openSync = () => {
    const close = () => { off(); ov.remove(); };
    const body = el('div', {});
    const status = el('p', { class: 'ed-status', role: 'status' });
    const render = () => {
      const l = LT.syncLabel();
      const kids = [];
      if (!S.configured) {
        kids.push(el('p', { class: 'sub', text: 'Esta copia de la app no tiene configurada la nube. Tus libros y notas se guardan solo en este dispositivo.' }));
      } else if (!S.session) {
        const email = el('input', { id: 'sy-mail', type: 'email', autocomplete: 'username', placeholder: 'tu@correo.com' });
        const pass = el('input', { id: 'sy-pass', type: 'password', autocomplete: 'current-password', placeholder: 'Contraseña' });
        const go = el('button', { class: 'btn primary', type: 'submit' }, 'Entrar');
        kids.push(
          el('p', { class: 'sub', text: 'Entra con tu cuenta para traer tus libros y notas a este dispositivo y mantenerlos sincronizados. Necesitas conexión solo para esto; después todo funciona sin internet.' }),
          el('form', { onsubmit: async (e) => {
            e.preventDefault();
            go.disabled = true; status.className = 'ed-status info'; status.textContent = 'Entrando…';
            try { await S.signIn(email.value.trim(), pass.value); status.textContent = ''; }
            catch (err) { status.className = 'ed-status'; status.textContent = /invalid/i.test(err.message || '') ? 'Correo o contraseña incorrectos.' : 'No se pudo entrar. ' + (err.message || ''); go.disabled = false; }
          } },
            el('label', { for: 'sy-mail' }, 'Correo'), email,
            el('label', { for: 'sy-pass' }, 'Contraseña'), pass,
            el('div', { class: 'ed-actions' }, go))
        );
      } else {
        kids.push(
          el('p', { class: 'sub', text: 'Sesión: ' + (S.session.user.email || '') }),
          el('p', { text: l.t + (S.sync.state === 'ok' || S.sync.last ? ' · última vez ' + ago(S.sync.last) : '') }),
          (S.sync.state === 'error' || S.sync.state === 'warn') ? el('p', { class: 'ed-status', text: S.sync.msg }) : null,
          el('div', { class: 'ed-actions' },
            el('button', { class: 'btn primary', type: 'button', onclick: () => S.syncNow() }, LT.icon('sync', 16), 'Sincronizar ahora'),
            el('button', { class: 'btn', type: 'button', onclick: async () => { await S.signOut(); } }, 'Cerrar sesión')),
          el('p', { class: 'sub small', text: 'Si cierras sesión, los libros y notas se quedan en este dispositivo, pero dejan de sincronizarse.' }));
      }
      body.replaceChildren(...kids.filter(Boolean), status);
    };
    const off = S.subscribe(() => { if (!ov.querySelector('form') || S.session) render(); });
    const ov = el('div', { class: 'overlay', onclick: (e) => { if (e.target === ov) close(); } },
      el('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Sincronización' },
        el('div', { class: 'sheet-h' }, el('h2', { text: 'Sincronización' }), el('button', { class: 'ib', type: 'button', 'aria-label': 'Cerrar', onclick: close }, LT.icon('close'))),
        body));
    document.body.append(ov);
    render();
  };
})();

/* Capa de datos local-first: todo vive en IndexedDB (funciona sin internet) y se sincroniza con Supabase cuando hay conexión */
(function () {
  const LT = window.LT;
  const CFG = window.LT_CONFIG || {};
  const BUCKET = 'libros';
  const NAMES = ['books', 'notes', 'progress'];
  const S = (LT.store = {
    status: 'loading', error: null, assets: true,
    books: new Map(), notes: new Map(), progress: new Map(),
    session: null, configured: !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY),
    sync: { state: 'off', msg: '', last: 0, pending: 0, waiting: 0 }
  });
  const meta = { books: new Map(), notes: new Map(), progress: new Map() }; // id -> {u, dirty, deleted}
  const listeners = new Set();
  S.subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  const emit = () => listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
  S.emit = emit;

  /* ---------- IndexedDB ---------- */
  let idb = null;
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
  function openDb() {
    return new Promise((res, rej) => {
      const o = indexedDB.open('librero', 2);
      o.onupgradeneeded = (ev) => {
        const d = o.result;
        if (ev.oldVersion < 1) {
          NAMES.forEach((n) => d.createObjectStore(n, { keyPath: 'id' }));
          d.createObjectStore('blobs', { keyPath: 'id' });
          d.createObjectStore('meta', { keyPath: 'k' });
        }
        const st = o.transaction.objectStore('blobs');
        if (!st.indexNames.contains('synced')) st.createIndex('synced', 'synced');
      };
      o.onsuccess = () => {
        const d = o.result;
        d.onversionchange = () => { d.close(); location.reload(); };   // otra ventana se está actualizando: cedemos el paso
        res(d);
      };
      o.onerror = () => rej(o.error);
      o.onblocked = () => {   // otra pestaña o ventana con la versión antigua sigue abierta: esperamos a que se cierre
        const b = document.querySelector('.boot');
        if (b) b.textContent = 'Cierra las demás pestañas o ventanas de la app para terminar de actualizarla…';
      };
    });
  }
  const idbPut = (store, v) => { const tx = idb.transaction(store, 'readwrite'); tx.objectStore(store).put(v); return done(tx); };
  const idbDel = (store, k) => { const tx = idb.transaction(store, 'readwrite'); tx.objectStore(store).delete(k); return done(tx); };
  const idbGet = (store, k) => req(idb.transaction(store).objectStore(store).get(k));
  const idbAll = (store) => req(idb.transaction(store).objectStore(store).getAll());
  const idbHas = async (store, k) => (await req(idb.transaction(store).objectStore(store).count(IDBKeyRange.only(k)))) > 0;
  const unsyncedKeys = () => req(idb.transaction('blobs').objectStore('blobs').index('synced').getAllKeys(IDBKeyRange.only(0)));
  const getMeta = async (k, d) => { const r = await idbGet('meta', k); return r ? r.v : d; };
  const setMeta = (k, v) => idbPut('meta', { k, v });

  S.init = async function () {
    try {
      idb = await openDb();
      for (const name of NAMES) {
        for (const r of await idbAll(name)) {
          meta[name].set(r.id, { u: r.u || 0, dirty: r.dirty ? 1 : 0, deleted: !!r.deleted });
          if (!r.deleted && r.data) S[name].set(r.id, Object.assign({}, r.data, { id: r.id }));
        }
      }
      S.status = 'ready';
    } catch (e) { S.error = e; S.status = 'error'; emit(); return; }
    emit();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* nada */ }
    initSync();
  };

  /* ---------- Escritura local ---------- */
  const clean = (o) => JSON.parse(JSON.stringify(o));
  const strip = (o) => { const c = clean(o); delete c.id; return c; };

  async function put(name, id, data, deleted) {
    const prev = meta[name].get(id);
    const u = Math.max(Date.now(), prev ? prev.u + 1 : 0);
    meta[name].set(id, { u, dirty: 1, deleted: !!deleted });
    if (deleted) S[name].delete(id); else S[name].set(id, Object.assign({}, data, { id }));
    emit();
    countPending();
    await idbPut(name, { id, data: deleted ? null : data, u, dirty: 1, deleted: !!deleted });
    schedule();
  }
  const queues = new Map();
  function queued(key, fn) {
    const prev = queues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    queues.set(key, next);
    next.then(() => {}, () => {}).then(() => { if (queues.get(key) === next) queues.delete(key); });
    return next;
  }
  const upd = (name, id, patch) => queued(name + id, () => {
    const cur = S[name].get(id);
    if (!cur) return null;
    return put(name, id, Object.assign(strip(cur), clean(patch)));
  });

  S.saveBook = (b) => queued('books' + b.id, () => put('books', b.id, strip(b)));
  S.updateBook = (id, patch) => upd('books', id, patch);
  S.saveNote = (n) => queued('notes' + n.id, () => put('notes', n.id, strip(n)));
  S.updateNote = (id, patch) => upd('notes', id, patch);
  S.deleteNote = (id) => queued('notes' + id, () => put('notes', id, null, true));
  S.saveProgress = (bookId, pos) => queued('progress' + bookId, () => put('progress', bookId, clean(pos)));
  S.notesOf = (bookId) => Array.from(S.notes.values()).filter((n) => n.bookId === bookId);

  S.deleteBook = async (id) => {
    const b = S.books.get(id);
    if (!b) return;
    for (const n of S.notesOf(id)) await S.deleteNote(n.id);
    if (meta.progress.has(id) && !meta.progress.get(id).deleted) await queued('progress' + id, () => put('progress', id, null, true));
    await queued('books' + id, () => put('books', id, null, true));
    await dropBlobs(bookBlobIds(b));
  };

  /* ---------- Archivos (PDF, ePub convertido, ePub original, imágenes) ---------- */
  const bookBlobIds = (b) => [b.assetId, b.origId].concat(b.imageIds || []).filter(Boolean);
  const urls = new Map();

  S.upload = async (blob, type) => {
    const id = LT.uid('f');
    await idbPut('blobs', { id, blob, type: type || blob.type || '', synced: 0 });
    countPending();
    schedule();
    return { id };
  };
  S.localBlob = async (id) => { const r = await idbGet('blobs', id); return r ? r.blob : null; };
  /* Devuelve el archivo; si no está en este dispositivo e hay conexión, lo baja */
  S.blob = async (id) => {
    const r = await idbGet('blobs', id);
    if (r) return r.blob;
    if (client && S.session && navigator.onLine) { try { return await downloadBlob(id); } catch (e) { return null; } }
    return null;
  };
  S.objectUrl = async (id) => {
    if (urls.has(id)) return urls.get(id);
    const b = await S.blob(id);
    if (!b) return null;
    const u = URL.createObjectURL(b);
    urls.set(id, u);
    return u;
  };
  S.hasBlob = (id) => idbHas('blobs', id);
  async function dropBlobs(ids) {
    const rm = await getMeta('rmBlobs', []);
    for (const id of ids) {
      try { await idbDel('blobs', id); } catch (e) { /* nada */ }
      if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
      if (!rm.includes(id)) rm.push(id);
    }
    await setMeta('rmBlobs', rm);
    schedule();
  }
  S.deleteBlob = (id) => dropBlobs([id]);

  /* ---------- Sincronización con Supabase ---------- */
  let client = null, timer = null, running = false, again = false, interval = null, runStart = 0;
  const failures = new Map();   // id -> { at, msg } (archivos que no se pudieron subir)
  const CHUNK = Math.max(1024, Number(CFG.CHUNK_BYTES) || 40 * 1024 * 1024);   // el plan gratuito admite 50 MB por archivo
  const sizeMB = (n) => Math.round(n / 1048576) + ' MB';
  const setSync = (state, msg) => { S.sync.state = state; S.sync.msg = msg || ''; emit(); };

  async function countPending() {
    let n = 0;
    NAMES.forEach((k) => meta[k].forEach((m) => { if (m.dirty) n++; }));
    try { n += (await unsyncedKeys()).filter((k) => !failures.has(k)).length; } catch (e) { /* nada */ }
    S.sync.pending = n;
    emit();
  }

  function initSync() {
    countPending();
    if (!S.configured || !window.supabase) { S.sync.state = 'off'; emit(); return; }
    client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    client.auth.onAuthStateChange((ev, s) => {
      S.session = s || null;
      if (!s) setSync('signedout', 'Sin iniciar sesión');
      else schedule(300);
    });
    client.auth.getSession().then(({ data }) => {
      S.session = data && data.session;
      if (!S.session) setSync('signedout', 'Sin iniciar sesión'); else schedule(200);
    }).catch(() => setSync('signedout', 'Sin iniciar sesión'));
    window.addEventListener('online', () => schedule(500));
    window.addEventListener('offline', () => setSync('offline', 'Sin conexión'));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(500); });
    interval = setInterval(() => { if (document.visibilityState === 'visible') schedule(0); }, 60000);
  }

  function schedule(ms) {
    if (!client || !S.session) return;
    clearTimeout(timer);
    timer = setTimeout(runSync, ms == null ? 1500 : ms);
  }
  S.syncNow = () => {
    if (!client) return Promise.resolve();
    clearTimeout(timer);
    failures.clear();
    if (running && Date.now() - runStart < 180000) { LT.toast('Ya se está sincronizando…'); again = true; return Promise.resolve(); }
    running = false;
    return runSync();
  };

  S.signIn = async (email, password) => {
    if (!client) throw new Error('La sincronización no está configurada en esta copia de la app.');
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    S.session = data.session;
    schedule(100);
  };
  S.signOut = async () => { if (client) await client.auth.signOut({ scope: 'local' }); S.session = null; setSync('signedout', 'Sin iniciar sesión'); };

  async function runSync() {
    if (!client || !S.session) return;
    if (!navigator.onLine) { setSync('offline', 'Sin conexión'); return; }
    if (running && Date.now() - runStart < 180000) { again = true; return; }
    running = true; runStart = Date.now();
    setSync('syncing', 'Sincronizando…');
    try {
      const uid = S.session.user.id;
      await pull(uid);
      await pushBlobs(uid);
      await pushRecords();
      await removeRemoteBlobs(uid);
      await pullBlobs(uid);
      await countPending();
      S.sync.last = Date.now();
      await setMeta('lastSync', S.sync.last);
      if (failures.size) {
        const first = failures.values().next().value;
        setSync('warn', (failures.size === 1 ? 'Un archivo no se pudo subir: ' : failures.size + ' archivos no se pudieron subir: ') + first.msg);
      } else setSync('ok', '');
    } catch (e) {
      console.error('sync', e);
      const m = (e && (e.message || e.error_description)) || String(e);
      if (!navigator.onLine || /^(TypeError: )?(Failed to fetch|NetworkError|Load failed)/i.test(m)) setSync('offline', 'Sin conexión');
      else if (/JWT|refresh|token/i.test(m)) setSync('signedout', 'La sesión caducó. Inicia sesión otra vez.');
      else setSync('error', m);
    } finally {
      running = false;
      if (again) { again = false; schedule(500); }
    }
  }

  async function pull(uid) {
    for (const name of NAMES) {
      let cursor = await getMeta('pull_' + name, '1970-01-01T00:00:00Z');
      for (;;) {
        const { data, error } = await client.from(name).select('id,data,updated_at,deleted,synced_at').gte('synced_at', cursor).order('synced_at', { ascending: true }).limit(1000);
        if (error) throw error;
        for (const row of data) await applyRemote(name, row);
        if (!data.length) break;
        const last = data[data.length - 1].synced_at;
        const stuck = last === cursor;
        cursor = last;
        await setMeta('pull_' + name, cursor);
        if (data.length < 1000 || stuck) break;
      }
    }
  }

  async function applyRemote(name, row) {
    const m = meta[name].get(row.id);
    const ru = Number(row.updated_at) || 0;
    if (m && (m.u >= ru)) return;            // lo local es igual o más reciente
    const prev = S[name].get(row.id);
    meta[name].set(row.id, { u: ru, dirty: 0, deleted: !!row.deleted });
    if (row.deleted) {
      S[name].delete(row.id);
      if (name === 'books' && prev) await dropBlobs(bookBlobIds(prev));
      await idbPut(name, { id: row.id, data: null, u: ru, dirty: 0, deleted: true });
    } else {
      S[name].set(row.id, Object.assign({}, row.data, { id: row.id }));
      await idbPut(name, { id: row.id, data: row.data, u: ru, dirty: 0, deleted: false });
    }
    emit();
  }

  async function pushRecords() {
    for (const name of NAMES) {
      const rows = [];
      for (const [id, m] of meta[name]) {
        if (!m.dirty) continue;
        const rec = await idbGet(name, id);
        if (!rec) continue;
        rows.push({ id, data: rec.data || {}, updated_at: rec.u, deleted: !!rec.deleted });
      }
      for (let i = 0; i < rows.length; i += 100) {
        const chunk = rows.slice(i, i + 100);
        const { error } = await client.from(name).upsert(chunk, { onConflict: 'id' });
        if (error) throw error;
        for (const r of chunk) {
          const m = meta[name].get(r.id);
          if (m && m.u === r.updated_at) {            // si no se tocó mientras tanto
            m.dirty = 0;
            const rec = await idbGet(name, r.id);
            if (rec && rec.u === r.updated_at) { rec.dirty = 0; await idbPut(name, rec); }
          }
        }
      }
    }
  }

  const bookTitleOf = (blobId) => {
    for (const b of S.books.values()) if (bookBlobIds(b).includes(blobId)) return b.title;
    return 'un libro';
  };

  async function healBlobs(uid) {
    // archivos marcados como subidos que en realidad no están en la nube: se vuelven a subir
    let set;
    try { set = await listRemote(uid); } catch (e) { return; }
    for (const b of S.books.values()) {
      for (const id of bookBlobIds(b)) {
        if (!id || namesFor(set, id).length) continue;
        const rec = await idbGet('blobs', id);
        if (rec && rec.synced === 1) { rec.synced = 0; await idbPut('blobs', rec); }
      }
    }
  }

  async function pushBlobs(uid) {
    await healBlobs(uid);
    const keys = (await unsyncedKeys()).filter((k) => { const f = failures.get(k); return !f || Date.now() - f.at > 600000; });
    let i = 0;
    for (const key of keys) {
      i++;
      const b = await idbGet('blobs', key);
      if (!b) continue;
      setSync('syncing', 'Subiendo archivos (' + i + ' de ' + keys.length + ')…');
      try {
        const size = b.blob.size;
        if (size <= CHUNK) {
          const { error } = await client.storage.from(BUCKET).upload(uid + '/' + b.id, b.blob, { upsert: true, contentType: b.type || 'application/octet-stream' });
          if (error) throw error;
        } else {
          const parts = Math.ceil(size / CHUNK);
          for (let p = 0; p < parts; p++) {
            setSync('syncing', 'Subiendo «' + bookTitleOf(b.id) + '» (parte ' + (p + 1) + ' de ' + parts + ', ' + sizeMB(size) + ')…');
            const { error } = await client.storage.from(BUCKET).upload(uid + '/' + b.id + '.p' + p, b.blob.slice(p * CHUNK, (p + 1) * CHUNK), { upsert: true, contentType: 'application/octet-stream' });
            if (error) throw error;
          }
        }
        const cur = await idbGet('blobs', b.id);
        if (cur) { cur.synced = 1; await idbPut('blobs', cur); }
        failures.delete(b.id);
      } catch (e) {
        const m = (e && (e.message || e.error)) || String(e);
        if (!navigator.onLine || /^(TypeError: )?(Failed to fetch|NetworkError|Load failed)/i.test(m)) throw e;   // sin red: se reintenta entero
        console.warn('subida', b.id, e);
        failures.set(b.id, { at: Date.now(), msg: '«' + bookTitleOf(b.id) + '»: ' + m });
      }
    }
  }

  /* Lista de TODOS los objetos remotos (una sola consulta paginada por sincronización) */
  async function listRemote(uid) {
    const all = new Set();
    for (let off = 0; ; off += 1000) {
      const { data, error } = await client.storage.from(BUCKET).list(uid, { limit: 1000, offset: off, sortBy: { column: 'name', order: 'asc' } });
      if (error) throw error;
      for (const o of data || []) all.add(o.name);
      if (!data || data.length < 1000) break;
    }
    return all;
  }
  const namesFor = (set, id) => [...set].filter((n) => n === id || n.startsWith(id + '.p'));
  async function remoteNames(uid, id) { return namesFor(await listRemote(uid), id); }

  async function removeRemoteBlobs(uid) {
    const rm = await getMeta('rmBlobs', []);
    if (!rm.length) return;
    const set = await listRemote(uid);
    for (const id of rm) {
      const names = namesFor(set, id);
      if (names.length) {
        const { error } = await client.storage.from(BUCKET).remove(names.map((n) => uid + '/' + n));
        if (error) throw error;
      }
    }
    await setMeta('rmBlobs', []);
  }

  async function downloadBlob(id, known) {
    const uid = S.session.user.id;
    const names = known || await remoteNames(uid, id);
    if (!names.length) throw new Error('El archivo no está en la nube todavía.');
    let blob;
    if (names.includes(id)) {
      const { data, error } = await client.storage.from(BUCKET).download(uid + '/' + id);
      if (error) throw error;
      blob = data;
    } else {
      const parts = names.sort((a, b) => parseInt(a.split('.p')[1], 10) - parseInt(b.split('.p')[1], 10));
      const got = [];
      for (const n of parts) {
        const { data, error } = await client.storage.from(BUCKET).download(uid + '/' + n);
        if (error) throw error;
        got.push(data);
      }
      blob = new Blob(got, { type: 'application/octet-stream' });
    }
    await idbPut('blobs', { id, blob, type: blob.type, synced: 1 });
    return blob;
  }

  async function pullBlobs(uid) {
    const need = [];
    for (const b of S.books.values()) {
      for (const id of [b.assetId].concat(b.imageIds || [])) if (id && !(await S.hasBlob(id))) need.push({ id, book: b.title });
    }
    if (!need.length) return;
    const set = await listRemote(uid);                    // una sola consulta
    const ready = need.filter((n) => namesFor(set, n.id).length);
    S.sync.waiting = need.length - ready.length;          // aún no subidos desde el otro dispositivo
    let i = 0, got = 0;
    for (const n of ready) {
      i++;
      setSync('syncing', 'Descargando «' + n.book + '» (' + i + ' de ' + ready.length + ')…');
      try { await downloadBlob(n.id, namesFor(set, n.id)); got++; } catch (e) { console.warn('descarga', n.id, e); }
    }
    if (got) emit();
  }
})();

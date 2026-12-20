/* Traducción de selecciones: servicio gratuito MyMemory + enlaces a DeepL y Google Translate */
(function () {
  const LT = window.LT;

  /* [origen, destino] según el idioma del libro */
  LT.transDir = (lang) => (lang === 'es' ? ['es', 'en'] : lang === 'en' ? ['en', 'es'] : ['autodetect', 'es']);

  const decode = (s) => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
  const chunks = (text) => {
    const out = []; let cur = '';
    for (const part of text.split(/(?<=[.!?…])\s+/)) {
      if ((cur + ' ' + part).trim().length > 440) { if (cur) out.push(cur); cur = part; while (cur.length > 440) { out.push(cur.slice(0, 440)); cur = cur.slice(440); } }
      else cur = (cur + ' ' + part).trim();
    }
    if (cur) out.push(cur);
    return out;
  };

  LT.getTransEmail = () => { try { return localStorage.getItem('lt-mm-email') || ''; } catch (e) { return ''; } };
  LT.setTransEmail = (v) => { try { localStorage.setItem('lt-mm-email', v); } catch (e) { /* nada */ } };

  /* Devuelve el texto traducido. Lanza Error con .code: 'offline' | 'quota' | 'fail' */
  LT.translate = async (text, lang) => {
    const err = (code, msg) => Object.assign(new Error(msg), { code });
    if (!navigator.onLine) throw err('offline', 'Sin internet: ahora no se puede traducir.');
    const [from, to] = LT.transDir(lang);
    const pair = (from === 'autodetect' ? 'Autodetect' : from) + '|' + to;
    const email = LT.getTransEmail();
    const out = [];
    for (const c of chunks(text.replace(/\s+/g, ' ').trim())) {
      let res;
      try {
        res = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(c) + '&langpair=' + encodeURIComponent(pair) + (email ? '&de=' + encodeURIComponent(email) : ''));
      } catch (e) { throw err('fail', 'No se pudo conectar con el traductor.'); }
      let j = null;
      try { j = await res.json(); } catch (e) { /* nada */ }
      const status = Number(j && j.responseStatus);
      const t = j && j.responseData && j.responseData.translatedText;
      if (res.status === 429 || status === 429 || /QUOTA|LIMIT/i.test(String(t || ''))) throw err('quota', 'Se ha alcanzado el límite diario del traductor gratuito.');
      if (!res.ok || status !== 200 || !t) throw err('fail', 'El traductor no pudo traducir este texto.');
      out.push(decode(t));
    }
    return out.join(' ');
  };

  LT.deeplUrl = (text, lang) => { const [f, t] = LT.transDir(lang); return 'https://www.deepl.com/translator#' + (f === 'autodetect' ? 'auto' : f) + '/' + t + '/' + encodeURIComponent(text.slice(0, 1500)); };
  LT.googleUrl = (text, lang) => { const [f, t] = LT.transDir(lang); return 'https://translate.google.com/?sl=' + (f === 'autodetect' ? 'auto' : f) + '&tl=' + t + '&op=translate&text=' + encodeURIComponent(text.slice(0, 1500)); };
})();

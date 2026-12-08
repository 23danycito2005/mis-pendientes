/* Núcleo: utilidades, guardado, IA, dictado y navegación */
const $ = (s) => document.querySelector(s);
const S = { sample: null, dictation: null, downloads: null, limits: null, db: null, base: null,
  data: { tareas: [], fichas: [], errores: [], videos: [], planes: [], planos: [] } };
const KINDS = Object.keys(S.data);
const renderers = {};

/* ---------- DOM ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
const fill = (node, ...kids) => node.replaceChildren(...kids.flat(Infinity).filter(Boolean));
const waiting = (text) => h('div', { class: 'wait' }, h('span', { class: 'spin' }), text);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- Fechas y tiempos ---------- */
const pad = (n) => String(n).padStart(2, '0');
const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n, d = new Date()) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(fromIso(s)) === s;
const validTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const niceDate = (s) => fromIso(s).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });
const mmss = (sec) => { sec = Math.max(0, Math.round(sec)); return `${Math.floor(sec / 60)}:${pad(sec % 60)}`; };
function parseTime(s) {
  s = String(s || '').trim();
  if (!s) return 0;
  const p = s.split(':').map(Number);
  if (p.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  return p.length === 1 ? p[0] * 60 : p.reduce((a, n) => a * 60 + n, 0);
}
function calendarHint() {
  const names = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  return Array.from({ length: 15 }, (_, i) => { const d = addDays(i); return `${i === 0 ? 'HOY ' : ''}${names[d.getDay()]} ${iso(d)}`; }).join('; ');
}

/* ---------- Avisos ---------- */
let toastTimer;
function toast(msg, action, fn) {
  const t = $('#toast');
  fill(t, h('span', {}, msg), action && h('button', { onclick: () => { t.hidden = true; fn(); } }, action));
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 7000 : 4000);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copiado'); }
  catch { toast('No se pudo copiar en esta vista'); }
}
async function saveFile(filename, data) {
  if (SOLO) {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
    const a = h('a', { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('Descargado: ' + filename);
    return true;
  }
  if (!S.downloads) { toast('Aquí no se puede descargar. Ábrela en el navegador.'); return false; }
  try { await S.downloads.save({ filename, data }); toast('Archivo listo: ' + filename); return true; }
  catch (e) { if (e.code !== 'declined') toast('No se pudo descargar. Prueba de nuevo.'); return false; }
}
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = $('#confetti'), x = c.getContext('2d');
  c.width = innerWidth; c.height = innerHeight;
  const colors = ['#3b4cf0', '#ff5e4d', '#ffc53d', '#0a9e83', '#8a3ffc'];
  const bits = Array.from({ length: 90 }, () => ({ x: c.width / 2, y: c.height * 0.6, vx: (Math.random() - 0.5) * 13, vy: -Math.random() * 14 - 3, c: colors[Math.random() * 5 | 0], s: Math.random() * 7 + 4 }));
  let f = 0;
  (function step() {
    x.clearRect(0, 0, c.width, c.height);
    for (const b of bits) { b.x += b.vx; b.y += b.vy; b.vy += 0.45; x.fillStyle = b.c; x.fillRect(b.x, b.y, b.s, b.s * 0.6); }
    if (++f < 75) requestAnimationFrame(step); else x.clearRect(0, 0, c.width, c.height);
  })();
}

/* ---------- Guardado: privado en la nube de Claude; si no, en este navegador ---------- */
/* Fuera de Claude (app instalada en el celular) no existe window.claude */
const SOLO = !window.claude;
const idb = {
  open() {
    return this.p ||= new Promise((ok, no) => {
      const r = indexedDB.open('mis-pendientes', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  },
  async run(mode, job) {
    const db = await this.open();
    return new Promise((ok, no) => {
      const tx = db.transaction('kv', mode), req = job(tx.objectStore('kv'));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  },
};
const local = {
  async read(k) {
    try { const v = await idb.run('readonly', (s) => s.get(k)); if (v) return v; } catch {}
    try { return JSON.parse(localStorage.getItem('mp_' + k)) || []; } catch { return []; }
  },
  async write(k) {
    const value = JSON.parse(JSON.stringify(S.data[k]));
    try { await idb.run('readwrite', (s) => s.put(value, k)); return; } catch {}
    try { localStorage.setItem('mp_' + k, JSON.stringify(value)); } catch { toast('No se pudo guardar en este equipo. Libera espacio.'); }
  },
};
let storeReady;
const storeWait = new Promise((r) => { storeReady = r; });
const queues = new Map();
function queued(key, job) {
  const next = (queues.get(key) || Promise.resolve()).then(job).catch(() => toast('No se pudo guardar el último cambio. Revisa tu conexión.'));
  queues.set(key, next);
  return next;
}
function put(kind, item) {
  const list = S.data[kind], i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = item; else list.push(item);
  renderers[kind]?.();
  storeWait.then(() => {
    if (S.base) queued(kind + item.id, () => S.base.collection(kind).doc(item.id).set(JSON.parse(JSON.stringify(item))));
    else local.write(kind);
  });
}
function remove(kind, id) {
  S.data[kind] = S.data[kind].filter((x) => x.id !== id);
  renderers[kind]?.();
  storeWait.then(() => {
    if (S.base) queued(kind + id, () => S.base.collection(kind).doc(id).delete());
    else local.write(kind);
  });
}
async function useLocal(note) {
  S.base = null;
  for (const k of KINDS) {
    const saved = await local.read(k);
    S.data[k] = [...saved.filter((x) => !S.data[k].some((y) => y.id === x.id)), ...S.data[k]];
    renderers[k]?.();
  }
  if (note) { $('#banner').textContent = note; $('#banner').hidden = false; }
  storeReady();
}
async function initStore() {
  const note = 'Por ahora tus cosas se guardan solo en este navegador.';
  try {
    if (SOLO) { navigator.storage?.persist?.().catch(() => {}); return useLocal(''); }
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    const id = user && await user.id();
    if (!db || !id) return useLocal(note);
    S.base = db.doc(`data/users/${id}/app`);
    const slow = setTimeout(() => { $('#banner').textContent = 'Todavía estoy cargando lo que guardaste…'; $('#banner').hidden = false; }, 10000);
    for (const k of KINDS) {
      S.base.collection(k).onSnapshot((snap) => {
        S.data[k] = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        clearTimeout(slow); $('#banner').hidden = true;
        renderers[k]?.();
      }, () => { clearTimeout(slow); $('#banner').textContent = 'No pude leer tus datos guardados. Cierra y vuelve a abrir la página.'; $('#banner').hidden = false; });
    }
    storeReady();
  } catch { useLocal(note); }
}

/* ---------- IA ---------- */
const AI_ERRORS = {
  not_granted: 'No diste permiso para usar Claude en esta página.',
  rate_limited: 'Demasiados pedidos seguidos o llegaste a tu límite. Espera un momento.',
  image_rejected: 'Esa imagen no se pudo leer. Usa JPG o PNG.',
  session_expired: 'Tu sesión venció. Vuelve a iniciar sesión.',
  invalid_json: 'La respuesta salió mal armada. Toca el botón otra vez.',
  prompt_too_large: 'Es demasiado texto. Envía una parte.',
  refused: 'Claude no pudo trabajar con ese contenido.',
  no_ai: 'La IA no está disponible en esta vista. Abre la página en claude.ai con tu cuenta.',
  no_images: 'En esta vista no puedo leer imágenes. Prueba desde claude.ai en el navegador.',
};
const aiError = (e) => AI_ERRORS[e?.code] || 'Algo falló con la IA. Prueba otra vez.';
async function ai(prompt, opts) {
  if (!S.sample) throw { code: 'no_ai' };
  if (opts?.images && !S.limits?.images) throw { code: 'no_images' };
  return S.sample.json(prompt, opts);
}
const maxImages = () => S.limits?.images?.maxCount || 1;

/* ---------- Imágenes ---------- */
function loadImage(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('imagen')); };
    img.src = url;
  });
}
async function shrink(file, side = 1000, maxChars = 190000) {
  const img = await loadImage(file);
  let q = 0.8, w;
  for (;;) {
    const r = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    w = c.width = Math.max(1, Math.round(img.width * r));
    c.height = Math.max(1, Math.round(img.height * r));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length <= maxChars || side < 300) return { url, w, h: c.height };
    side *= 0.82; q = Math.max(0.55, q - 0.05);
  }
}
const toBlob = async (file, side) => {
  const { url } = await shrink(file, side, 900000);
  const bin = atob(url.split(',')[1]);
  return new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
};

/* ---------- Dictado ---------- */
let mic = null; // sesión activa
function initDictation(d) {
  S.dictation = d;
  d.onPartial(({ text }) => mic?.partial(text));
  d.onFinal(({ text }) => mic?.final(text));
  d.onState(({ state, reason }) => {
    if (state !== 'idle' || !mic) return;
    const s = mic; mic = null; s.end(reason);
    if (reason && !['stopped', 'viewer_stopped', 'hidden'].includes(reason)) toast('No pude usar el micrófono. Revisa el permiso o escribe.');
  });
}
/* Dictado del navegador, para la app instalada. Misma forma que el de Claude. */
function webSpeech() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return null;
  let rec = null, want = false, reason = 'stopped', done = null;
  let onPartial = () => {}, onFinal = () => {}, onState = () => {};
  function begin() {
    rec = new SR();
    rec.lang = 'es-PE'; rec.interimResults = true; rec.continuous = false;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) onFinal({ text: r[0].transcript }); else interim += r[0].transcript;
      }
      if (interim) onPartial({ text: interim });
    };
    rec.onerror = (e) => { if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network'].includes(e.error)) { want = false; reason = e.error; } };
    rec.onend = () => {
      if (want) { try { begin(); return; } catch { want = false; } }
      rec = null; onState({ state: 'idle', reason }); done?.(); done = null;
    };
    rec.start();
  }
  return {
    onPartial: (f) => { onPartial = f; }, onFinal: (f) => { onFinal = f; }, onState: (f) => { onState = f; },
    start() { want = true; reason = 'stopped'; try { begin(); return Promise.resolve(); } catch { want = false; return Promise.reject({ code: 'unavailable' }); } },
    stop() { if (!rec) return Promise.resolve(); want = false; return new Promise((ok) => { done = ok; rec.stop(); }); },
  };
}

/* Llamar directo desde el clic. Devuelve false si no hay dictado aquí. */
function listen(area, { onEnd, onPartial } = {}) {
  if (!S.dictation) { area.focus(); toast('Toca el micrófono de tu teclado y habla'); return false; }
  if (mic) { toast('Ya estoy escuchando en otra parte'); return false; }
  let base = area.value.trim();
  const show = (extra) => { area.value = (base + ' ' + extra).trim(); area.scrollTop = area.scrollHeight; };
  mic = {
    area,
    partial: (t) => { show(t); onPartial?.(); },
    final: (t) => { base = (base + ' ' + t.trim()).trim(); show(''); },
    end: (reason) => onEnd?.(reason),
  };
  S.dictation.start({ language: 'es' }).catch((e) => {
    if (e.code === 'stopped') return;
    const s = mic; mic = null; s?.end(e.code);
    toast('No pude usar el micrófono. Usa el del teclado o escribe.');
  });
  return true;
}
const stopListening = () => S.dictation?.stop().catch(() => {});

/* ---------- Navegación y arranque ---------- */
const VIEWS = ['pendientes', 'plan', 'ensayo', 'videos', 'campo', 'repaso'];
/* El botón "atrás" del celular vuelve al inicio en vez de cerrar la app */
function go(name) {
  try {
    if (name === 'pendientes') {
      if (history.state?.tool) { history.back(); return; }
      history.replaceState(null, '', '#pendientes');
    } else history.pushState({ tool: true }, '', '#' + name);
  } catch {}
  show(name);
}
function show(name) {
  if (!VIEWS.includes(name)) name = 'pendientes';
  if (mic) stopListening();
  for (const v of VIEWS) $('#v-' + v).hidden = v !== name;
  scrollTo(0, 0);
}
function boot() {
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  addEventListener('hashchange', () => show(location.hash.slice(1)));
  addEventListener('popstate', () => show(location.hash.slice(1)));
  show(location.hash.slice(1));
  initTareas(); initEnsayo(); initVideos(); initCampo(); initRepaso(); initPlan();
  Object.values(renderers).forEach((r) => r());
  if (SOLO) {
    document.documentElement.classList.add('solo');
    const voice = webSpeech();
    if (voice) initDictation(voice);
    $('#planDesc').textContent = 'Reparte tus tareas por horas';
    $('#btnDay').textContent = 'Armar mi plan';
    $('#btnCheck').textContent = 'Revisar';
  }
  initStore();
  if (window.claude) {
    claude.use('sample').then(async (s) => { S.sample = s; S.limits = s && await s.limits().catch(() => null); });
    claude.use('dictation').then((d) => { if (d) initDictation(d); });
    claude.use('downloads').then((d) => { S.downloads = d; });
  }
}

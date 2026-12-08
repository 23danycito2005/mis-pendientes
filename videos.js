/* Videos: la narración ordena las fotos */
const V = { photos: [], cues: [], timed: '' };

const stamp = (s) => String(s).trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/);
function parseSrt(text) {
  const out = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n'), i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->').map(stamp);
    if (!a || !b) continue;
    const sec = (m) => (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000;
    const t = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (t) out.push({ t: sec(a), end: sec(b), text: t });
  }
  /* Une subtítulos muy cortos para que cada foto dure unos segundos */
  const merged = [];
  for (const c of out) {
    const last = merged[merged.length - 1];
    if (last && last.end - last.t < 4) { last.text += ' ' + c.text; last.end = c.end; }
    else merged.push({ ...c });
  }
  return merged;
}

function splitScript(text, duration) {
  const parts = (text.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]*["”»)]*/g) || []).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  for (const p of parts) {
    const words = p.split(' ');
    if (words.length > 28) {
      const pieces = Math.ceil(words.length / 20), size = Math.ceil(words.length / pieces);
      for (let i = 0; i < words.length; i += size) chunks.push(words.slice(i, i + size).join(' '));
    } else if (chunks.length && chunks[chunks.length - 1].split(' ').length < 7) chunks[chunks.length - 1] += ' ' + p;
    else chunks.push(p);
  }
  const total = chunks.reduce((n, c) => n + c.split(' ').length, 0);
  const dur = duration || (total / 150) * 60;
  let acc = 0;
  return chunks.map((c) => { const t = (acc / total) * dur; acc += c.split(' ').length; return { t, text: c }; });
}

function addPhotos(files) {
  for (const f of files) {
    if (!f.type.startsWith('image/') || V.photos.some((p) => p.file.name === f.name && p.file.size === f.size)) continue;
    V.photos.push({ file: f, name: f.name, url: URL.createObjectURL(f) });
  }
  renderThumbs();
  if (V.cues.length) renderPlan();
}
function renderThumbs() {
  fill($('#thumbs'), V.photos.map((p) => h('img', { src: p.url, alt: p.name, title: p.name })));
}

/* Respaldo sin IA: reparte las fotos en orden */
const inOrder = () => V.cues.forEach((c, i) => { c.file = V.photos[Math.min(V.photos.length - 1, Math.floor((i * V.photos.length) / V.cues.length))]?.name || ''; c.why = ''; });

async function matchPhotos(progress) {
  const per = maxImages(), seen = [];
  for (let i = 0; i < V.photos.length; i += per) {
    progress(`Mirando las fotos ${i + 1} a ${Math.min(i + per, V.photos.length)} de ${V.photos.length}…`);
    const group = V.photos.slice(i, i + per);
    const images = await Promise.all(group.map((p) => toBlob(p.file, 800)));
    const r = await ai(`Estas ${group.length} imágenes son material para un video documental. En el mismo orden, describe cada una en una línea (qué se ve: lugar, objeto, documento, escena, texto visible). No identifiques personas por su cara; usa el nombre del archivo como pista.
Nombres: ${group.map((p, n) => `${n + 1}) ${p.name}`).join(' ')}
Responde solo con JSON: {"fotos":["descripción 1","descripción 2"]}`, { images });
    group.forEach((p, n) => seen.push(`${i + n}. ${p.name}: ${String(r?.fotos?.[n] || '').slice(0, 200)}`));
  }
  progress('Colocando cada foto en su frase…');
  const r = await ai(`Eres editor de video. Asigna a cada frase de la narración la foto que mejor la ilustra. Usa todas las fotos que puedas y evita repetir la misma seguida.
Responde solo con JSON: {"a":[{"f":número de frase,"p":número de foto,"m":"motivo en máx. 8 palabras"}]}
FOTOS:\n${seen.join('\n')}
FRASES:\n${V.cues.map((c, i) => `${i}. ${c.text}`).join('\n').slice(0, 60000)}`);
  for (const x of r?.a || []) {
    const c = V.cues[x.f], p = V.photos[x.p];
    if (c && p) { c.file = p.name; c.why = String(x.m || ''); }
  }
}

async function makePlan() {
  const text = $('#script').value.trim();
  if (!text) { toast('Pega tu guion'); return; }
  if (!V.photos.length) { toast('Elige las fotos'); return; }
  const srt = text.includes('-->') ? parseSrt(text) : [];
  const duration = parseTime($('#dur').value);
  V.cues = srt.length ? srt : splitScript(text, duration);
  V.timed = srt.length || duration ? '' : 'Los minutos son aproximados.';
  inOrder();
  const box = $('#plan'), btn = $('#btnPlan');
  box.hidden = false; btn.disabled = true;
  const progress = (m) => fill(box, waiting(m));
  progress('Preparando…');
  let warn = '';
  try { await matchPhotos(progress); }
  catch (e) { warn = (SOLO ? '' : aiError(e) + ' ') + 'Puse las fotos en el orden en que las subiste. Cambia las que quieras.'; }
  btn.disabled = false;
  renderPlan(warn);
  savePlan();
  box.scrollIntoView({ behavior: 'smooth' });
}

const savePlan = () => put('videos', { id: 'actual', timed: V.timed, cues: V.cues.slice(0, 600).map((c) => ({ t: Math.round(c.t * 10) / 10, text: c.text, file: c.file || '' })) });

function renderPlan(warn) {
  const box = $('#plan');
  box.hidden = !V.cues.length;
  if (!V.cues.length) return;
  const byName = new Map(V.photos.map((p) => [p.name, p.url]));
  const rows = V.cues.map((c) => {
    const url = byName.get(c.file);
    const select = h('select', { 'aria-label': 'Foto para el minuto ' + mmss(c.t), onchange: (e) => { c.file = e.target.value; renderPlan(); savePlan(); } },
      [...new Set(['', ...V.photos.map((p) => p.name), c.file || ''])].map((n) => h('option', { value: n }, n || 'Sin foto')));
    select.value = c.file || '';
    return h('div', { class: 'cue' }, h('time', {}, mmss(c.t)), url ? h('img', { src: url, alt: c.file }) : h('span', { class: 'ph' }), h('div', {}, h('div', {}, c.text), select));
  });
  fill(box, V.timed ? h('p', { class: 'hint' }, V.timed) : null, warn ? h('p', { class: 'banner' }, warn) : null,
    h('button', { class: 'btn wide', onclick: () => copyText(V.cues.map((c) => [mmss(c.t), c.text, c.file].join('\t')).join('\n')) }, 'Copiar tabla'), rows);
}

function restorePlan() {
  const saved = S.data.videos.find((v) => v.id === 'actual');
  if (!saved || V.cues.length) return;
  V.cues = saved.cues.map((c) => ({ ...c })); V.timed = saved.timed;
  renderPlan();
}

function initVideos() {
  renderers.videos = restorePlan;
  $('#photos').addEventListener('change', (e) => { V.photos = []; addPhotos(e.target.files); e.target.value = ''; });
  $('#btnPlan').addEventListener('click', makePlan);
}

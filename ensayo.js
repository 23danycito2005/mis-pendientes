/* Ensayo de exposición con cronómetro */
const R = { goal: 210, start: 0, timer: null, elapsed: 0, typed: false };
const WPM = 140;
const STOP = new Set('de la el en y a los las un una que es por con para del al se lo su no o como más pero sus le ya muy sin sobre también me hasta hay donde esta este esto ese esa son ser fue ha han'.split(' '));
const FILLERS = ['este', 'eh', 'ehh', 'mmm', 'o sea', 'entonces', 'bueno', 'básicamente', 'digamos', 'como que', 'pues', 'en sí', 'a ver'];

const plain = (t) => t.toLowerCase().replace(/[^a-záéíóúñü0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

function analyze(text) {
  const words = plain(text), joined = ' ' + words.join(' ') + ' ';
  const fillers = FILLERS.map((f) => [f, joined.split(' ').join('  ').split(` ${f.split(' ').join('  ')} `).length - 1]).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
  const found = [];
  for (const size of [5, 4, 3]) {
    const count = new Map();
    for (let i = 0; i + size <= words.length; i++) {
      const g = words.slice(i, i + size);
      if (g.filter((w) => !STOP.has(w)).length < 2) continue;
      const k = g.join(' ');
      count.set(k, (count.get(k) || 0) + 1);
    }
    for (const [k, n] of count) if (n >= 2 && !found.some(([f]) => f.includes(k) || k.split(' ').slice(1).join(' ') === f.split(' ').slice(0, -1).join(' ') || f.split(' ').slice(1).join(' ') === k.split(' ').slice(0, -1).join(' '))) found.push([k, n]);
  }
  return { words: words.length, fillers, repeated: found.slice(0, 6) };
}

function paint() {
  const sec = R.timer ? (Date.now() - R.start) / 1000 : R.elapsed;
  $('#clock').textContent = mmss(sec);
  $('#clockSub').textContent = sec > R.goal ? `te pasaste ${mmss(sec - R.goal)}` : `de ${mmss(R.goal)}`;
  const ring = $('#ring');
  ring.style.setProperty('--p', Math.min(100, (sec / R.goal) * 100) + '%');
  ring.style.setProperty('--ringc', sec > R.goal ? 'var(--bad)' : sec > R.goal * 0.8 ? 'var(--sun)' : 'var(--teal)');
}

function setGoal(sec) {
  R.goal = sec;
  document.querySelectorAll('#goals button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sec) === sec)));
  paint();
}

function startRun() {
  const area = $('#speech');
  if (R.typed && area.value.trim() && !confirmReplace()) return;
  area.value = ''; R.typed = false;
  R.elapsed = 0; R.start = Date.now(); R.timer = setInterval(paint, 200);
  $('#btnRun').textContent = 'Terminar';
  navigator.wakeLock?.request('screen').then((l) => { R.lock = l; }).catch(() => {});
  $('#results').hidden = true;
  $('#micNote').textContent = S.dictation ? 'Te escucho. Habla normal.' : 'Aquí no hay dictado, pero el cronómetro corre igual.';
  if (S.dictation) listen(area, { onEnd: () => { if (R.timer) $('#micNote').textContent = 'El micrófono se detuvo. El cronómetro sigue.'; } });
  paint();
}

/* Para no borrar un guion pegado: el primer toque avisa, el segundo empieza */
let armed = 0;
function confirmReplace() {
  if (Date.now() - armed < 6000) return true;
  armed = Date.now();
  toast('Se borrará tu texto. Toca "Empezar" otra vez.');
  return false;
}

function stopRun() {
  clearInterval(R.timer); R.timer = null;
  R.elapsed = (Date.now() - R.start) / 1000;
  $('#btnRun').textContent = 'Empezar';
  R.lock?.release().catch(() => {}); R.lock = null;
  $('#micNote').textContent = '';
  paint();
  if (mic?.area === $('#speech')) stopListening();
}

async function review() {
  if (R.timer) stopRun();
  if (mic?.area === $('#speech')) await stopListening();
  const text = $('#speech').value.trim();
  if (!text) { toast('Primero ensaya o pega tu guion'); return; }
  const a = analyze(text), sec = R.elapsed > 0 ? R.elapsed : (a.words / WPM) * 60, diff = Math.round(sec - R.goal);
  const verdict = diff > 5 ? `Te pasas por ${mmss(diff)}` : diff < -20 ? `Te sobran ${mmss(-diff)}` : 'Estás justo en tu tiempo';
  const repeats = [...a.repeated, ...a.fillers];
  const box = $('#results'), btn = $('#btnCheck'), tips = h('div', {}, waiting('Buscando qué recortar…'));
  box.hidden = false; btn.disabled = true;
  fill(box, h('h2', {}, verdict), R.elapsed ? null : h('p', { class: 'hint' }, 'Tiempo calculado por el largo del texto.'),
    repeats.length ? [h('p', { style: 'margin:8px 0 6px;font-weight:700' }, 'Repites mucho:'), h('div', { class: 'chips' }, repeats.slice(0, 8).map(([f, n]) => h('span', { class: 'chip hot' }, `${f} ×${n}`)))] : null,
    tips);
  if (!S.sample) { tips.remove(); btn.disabled = false; return; }
  try {
    const r = await ai(`Eres coach de exposiciones. Meta: ${Math.round(R.goal)} segundos. Duración actual: ${Math.round(sec)} segundos.
Responde solo con JSON: {"recortes":[{"frase":"cita corta y exacta del texto","cambio":"quitarla o la versión más corta"}],"cierre":"un cierre de 1 frase basado en lo que dice"}
Máximo 4 recortes. Si ya cabe en el tiempo, sugiere solo mejoras de claridad. No inventes datos. Español sencillo.
Texto:\n"""${text.slice(0, 20000)}"""`);
    fill(tips, (r?.recortes || []).slice(0, 4).map((c) => h('div', { class: 'cut' }, h('div', { class: 'hint' }, `“${c.frase}”`), h('b', {}, String(c.cambio || '')))),
      r?.cierre ? h('div', { class: 'cut' }, h('b', {}, 'Cierra así: '), String(r.cierre)) : null);
  } catch (e) { fill(tips, h('p', { class: 'hint', style: 'margin-top:8px' }, aiError(e))); }
  btn.disabled = false;
}

function initEnsayo() {
  fill($('#goals'), [60, 120, 180, 210, 300, 600].map((s) => h('button', { class: 'chip', 'data-sec': s, onclick: () => setGoal(s) }, mmss(s))));
  $('#btnRun').addEventListener('click', () => (R.timer ? stopRun() : startRun()));
  $('#speech').addEventListener('input', (e) => { R.typed = !!e.target.value.trim(); if (!R.timer && !R.typed) R.elapsed = 0; });
  $('#speech').addEventListener('paste', () => { if (!R.timer) R.elapsed = 0; });
  $('#btnCheck').addEventListener('click', review);
  setGoal(210);
}

/* Mi plan de hoy */
/* Plan simple: lo más urgente primero, bloques de 45 min con 10 de descanso */
function basicPlan(tasks, start, end) {
  const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
  const text = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const blocks = [];
  let at = Math.ceil(mins(start) / 5) * 5;
  for (const t of tasks) {
    const stop = Math.min(at + 45, mins(end));
    if (stop - at < 20) break;
    blocks.push({ fecha: iso(), inicio: text(at), fin: text(stop), titulo: t.titulo, que: t.fecha ? 'Vence ' + (t.fecha === iso() ? 'hoy' : niceDate(t.fecha)) : 'Sin fecha', ok: false });
    at = stop + 10;
  }
  return blocks;
}

async function makeDayPlan() {
  const tasks = S.data.tareas.filter((t) => !t.hecha).sort(byDate).slice(0, 30);
  if (!tasks.length) { toast('Primero guarda alguna tarea'); return; }
  const now = new Date(), start = `${pad(now.getHours())}:${pad(now.getMinutes())}`, end = $('#to').value || '22:00';
  if (start >= end) { toast('Elige una hora más tarde que la actual'); return; }
  const box = $('#dayPlan'), btn = $('#btnDay');
  const simple = () => {
    const bloques = basicPlan(tasks, start, end);
    if (bloques.length) put('planes', { id: 'actual', bloques });
    else { box.hidden = false; fill(box, h('p', {}, 'No alcanza el tiempo. Elige una hora más tarde.')); }
  };
  if (!S.sample) { simple(); return; }
  btn.disabled = true; box.hidden = false;
  fill(box, waiting('Armando tu plan…'));
  try {
    const r = await ai(`Arma un plan corto y realista para hoy (${iso()}) de un estudiante, entre las ${start} y las ${end}. Primero lo que vence antes. Bloques de 25 a 90 minutos con descansos entre ellos. No inventes tareas.
Responde solo con JSON: {"bloques":[{"inicio":"HH:MM","fin":"HH:MM","titulo":"","que":"qué hacer, en una frase"}]}
TAREAS:\n${tasks.map((t) => `- ${t.titulo} | vence: ${t.fecha || 'sin fecha'} ${t.hora || ''}`).join('\n')}`, { cache: false });
    const bloques = (r?.bloques || []).filter((b) => b && validTime(b.inicio) && validTime(b.fin) && b.inicio < b.fin)
      .map((b) => ({ fecha: iso(), inicio: b.inicio, fin: b.fin, titulo: String(b.titulo || 'Bloque').slice(0, 150), que: String(b.que || '').slice(0, 300), ok: false }))
      .sort((a, b) => a.inicio.localeCompare(b.inicio)).slice(0, 20);
    if (!bloques.length) fill(box, h('p', {}, 'No alcanzó el tiempo. Elige una hora más tarde.'));
    else put('planes', { id: 'actual', bloques });
  } catch (e) { simple(); toast('Armé un plan simple. ' + aiError(e)); }
  btn.disabled = false;
}

function renderDayPlan() {
  const box = $('#dayPlan'), plan = S.data.planes.find((p) => p.id === 'actual');
  const blocks = plan?.bloques?.filter((b) => b.fecha === iso()) || [];
  box.hidden = !blocks.length;
  fill(box, blocks.map((b) => h('button', { class: 'block' + (b.ok ? ' ok' : ''), 'aria-pressed': String(!!b.ok), onclick: () => {
    const bloques = plan.bloques.map((x) => (x === b ? { ...x, ok: !x.ok } : x));
    if (!b.ok && bloques.every((x) => x.ok)) confetti();
    put('planes', { ...plan, bloques });
  } }, h('span', { class: 'hour' }, b.inicio), h('span', {}, h('b', {}, b.titulo), h('span', { class: 'hint' }, b.que)))));
}

function initPlan() {
  renderers.planes = renderDayPlan;
  $('#btnDay').addEventListener('click', makeDayPlan);
}

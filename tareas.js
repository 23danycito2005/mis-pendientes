/* Pendientes: hablar, captura, lista y calendario */
let openTask = null;

const TASK_SHAPE = `Responde solo con JSON: {"tareas":[{"titulo":"verbo + qué entregar, máx. 80 letras","curso":"" ,"fecha":"AAAA-MM-DD o null","hora":"HH:MM en 24 h o null","formato":"PDF, Word, expo, etc. o vacío","detalle":"otros requisitos o vacío"}]}`;
const taskRules = () => `Eres el asistente de pendientes de un estudiante peruano. Calendario: ${calendarHint()}.
Reglas: nunca inventes una fecha, curso ni formato. Si no se dice la fecha, usa null. "El viernes" es el próximo viernes del calendario.`;

function cleanTask(t, extra = {}) {
  const s = (v, n) => String(v ?? '').trim().slice(0, n);
  return {
    id: uid(), titulo: s(t.titulo, 200) || 'Tarea sin título', curso: s(t.curso, 80),
    fecha: validDate(t.fecha) ? t.fecha : null, hora: validTime(t.hora) ? t.hora : null,
    formato: s(t.formato, 80), detalle: s(t.detalle, 800), hecha: false, creada: Date.now(), ...extra,
  };
}

/* Guarda al instante y luego la IA la ordena */
async function addFromText(text) {
  text = text.trim();
  if (!text) { toast('Primero habla o escribe la tarea'); return; }
  const p = parseTask(text);
  const draft = cleanTask({ titulo: p.titulo.slice(0, 200), fecha: p.fecha, hora: p.hora, detalle: text.length > 200 ? text : '' });
  put('tareas', { ...draft, ordenando: !!S.sample });
  const undoIds = [draft.id];
  toast('Guardado', 'Deshacer', () => undoIds.forEach((id) => remove('tareas', id)));
  if (!S.sample) return;
  try {
    const r = await ai(`${taskRules()}\n${TASK_SHAPE}\nTexto dictado por el estudiante:\n"""${text.slice(0, 4000)}"""`, { modelTier: 'quick' });
    const list = (r?.tareas || []).filter((t) => t && t.titulo);
    if (!undoIds.length || !S.data.tareas.some((t) => t.id === draft.id)) return;
    if (!list.length) { put('tareas', { ...draft, ordenando: false }); return; }
    list.forEach((t, i) => {
      const task = cleanTask(t, i === 0 ? { id: draft.id, creada: draft.creada } : {});
      if (list.length === 1 && !task.fecha && draft.fecha) { task.fecha = draft.fecha; task.hora = task.hora || draft.hora; }
      if (i) undoIds.push(task.id);
      put('tareas', task);
    });
  } catch (e) {
    if (S.data.tareas.some((t) => t.id === draft.id)) put('tareas', { ...draft, ordenando: false });
    toast('Quedó guardada tal como la dijiste. ' + aiError(e));
  }
}

async function addFromShots(files) {
  files = [...files].filter((f) => f.type.startsWith('image/'));
  if (!files.length) return;
  const box = $('#review');
  box.hidden = false;
  fill(box, waiting('Leyendo tu captura…'));
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  try {
    const images = await Promise.all(files.slice(0, maxImages()).map((f) => toBlob(f, 1600)));
    const r = await ai(`${taskRules()}
Las imágenes son capturas de WhatsApp o del aula virtual. Extrae solo lo que el estudiante tiene que hacer o entregar. Si la captura muestra la fecha del mensaje, calcula "mañana" o "el lunes" desde esa fecha.
${TASK_SHAPE}\nSi no hay ninguna tarea, responde {"tareas":[]}.`, { images });
    const list = (r?.tareas || []).filter((t) => t && t.titulo).map((t) => cleanTask(t));
    reviewTasks(list, files.length > images.length ? `Leí las primeras ${images.length} capturas.` : '');
  } catch (e) {
    fill(box, h('p', {}, aiError(e)), h('button', { class: 'btn small', onclick: () => { box.hidden = true; } }, 'Cerrar'));
  }
}

function reviewTasks(list, note) {
  const box = $('#review');
  const close = () => { box.hidden = true; fill(box); };
  if (!list.length) { fill(box, h('p', {}, 'No encontré ninguna entrega en la captura.'), h('button', { class: 'btn small', onclick: close }, 'Cerrar')); return; }
  const forms = list.map((t, i) => {
    const f = taskFields(t, 'r' + i);
    return { t, f, node: h('div', { class: 'edit', style: 'padding:0;margin-bottom:14px' }, f.nodes) };
  });
  fill(box, h('p', { style: 'font-weight:700;margin-bottom:10px' }, '¿Está bien?'), note && h('p', { class: 'hint' }, note), forms.map((x) => x.node),
    h('div', { class: 'row' },
      h('button', { class: 'btn main', style: 'flex:1', onclick: () => { forms.forEach((x) => put('tareas', { ...x.t, ...x.f.values() })); close(); toast('Guardado'); } }, 'Sí, guardar'),
      h('button', { class: 'btn', onclick: close }, 'No')));
}

function taskFields(t, key) {
  const make = (name, label, type, full) => {
    const input = h('input', { id: key + name, type, value: t[name] || '' });
    return { name, input, node: h('div', { class: full ? 'full' : '' }, h('label', { for: key + name }, label), input) };
  };
  const all = [make('titulo', 'Tarea', 'text', true), make('fecha', 'Fecha', 'date'), make('hora', 'Hora', 'time')];
  return { nodes: all.map((a) => a.node), values: () => Object.fromEntries(all.map((a) => [a.name, a.input.value.trim() || (a.name === 'titulo' ? t.titulo : null)])) };
}

function taskCard(t) {
  const today = iso();
  const state = t.hecha ? 'done' : !t.fecha ? 'nodate' : t.fecha < today ? 'late' : t.fecha === today ? 'today' : '';
  const when = t.ordenando ? 'Ordenando…' : !t.fecha ? 'Sin fecha'
    : (t.fecha === today ? 'Hoy' : t.fecha === iso(addDays(1)) ? 'Mañana' : niceDate(t.fecha)) + (t.hora ? ', ' + t.hora : '');
  const card = h('div', { class: 'task ' + state },
    h('div', { class: 'task-top' },
      h('button', { class: 'check', 'aria-label': t.hecha ? 'Marcar como pendiente' : 'Marcar como hecha', onclick: () => { put('tareas', { ...t, hecha: !t.hecha }); if (!t.hecha) confetti(); } }, '✓'),
      h('button', { class: 'open', 'aria-expanded': String(openTask === t.id), onclick: () => { openTask = openTask === t.id ? null : t.id; renderers.tareas(); } },
        h('span', { class: 'ttl' }, t.titulo),
        h('span', { class: 'sub' }, [when, t.curso, t.formato].filter(Boolean).join(' · ')))));
  if (openTask === t.id) {
    const f = taskFields(t, 'e' + t.id);
    card.append(h('div', { class: 'edit' }, f.nodes, t.detalle ? h('p', { class: 'full hint' }, t.detalle) : null,
      h('button', { class: 'btn main small', onclick: () => { openTask = null; put('tareas', { ...t, ...f.values(), ordenando: false }); } }, 'Guardar'),
      h('button', { class: 'btn small danger', onclick: () => { openTask = null; remove('tareas', t.id); toast('Borrada', 'Deshacer', () => put('tareas', t)); } }, 'Borrar')));
  }
  return card;
}

const byDate = (a, b) => ((a.fecha || '9999') + (a.hora || '99')).localeCompare((b.fecha || '9999') + (b.hora || '99')) || a.creada - b.creada;

function renderTasks() {
  const box = $('#taskList');
  if (openTask && box.contains(document.activeElement) && document.activeElement.matches('input')) return;
  const today = iso(), all = [...S.data.tareas].sort(byDate), pending = all.filter((t) => !t.hecha), done = all.filter((t) => t.hecha);
  const groups = [
    ['Atrasadas', pending.filter((t) => t.fecha && t.fecha < today)],
    ['Hoy', pending.filter((t) => t.fecha === today)],
    ['Próximas', pending.filter((t) => t.fecha > today)],
    ['Sin fecha', pending.filter((t) => !t.fecha)],
  ];
  const nodes = groups.filter(([, l]) => l.length).map(([name, l]) => h('div', { class: 'group' }, h('h2', {}, name), h('div', { class: 'list' }, l.map(taskCard))));
  if (!pending.length) nodes.push(h('p', { class: 'hint', style: 'text-align:center;margin:8px 0' }, done.length ? 'Todo hecho. Qué buena.' : 'Toca Hablar y di tu primera tarea.'));
  if (done.length) nodes.push(h('details', { class: 'group', open: box.querySelector('details')?.open }, h('summary', { style: 'cursor:pointer;font-weight:700;padding:8px 2px' }, `Hechas (${done.length})`), h('div', { class: 'list' }, done.reverse().map(taskCard))));
  fill(box, nodes);
}

function initTareas() {
  renderers.tareas = renderTasks;
  const hour = new Date().getHours();
  $('#hello').textContent = `${hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches'}, Dany`;
  const day = new Date().toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#today').textContent = day.charAt(0).toUpperCase() + day.slice(1);
  const area = $('#quick'), btn = $('#btnSpeak');
  const reset = () => { btn.classList.remove('rec'); $('#speakLbl').textContent = 'Hablar'; };
  btn.addEventListener('click', () => {
    if (mic?.area === area) { stopListening(); return; }
    const ok = listen(area, { onEnd: (reason) => {
      reset();
      if ((reason === 'stopped' || reason === 'viewer_stopped') && area.value.trim()) { const t = area.value; area.value = ''; addFromText(t); }
    } });
    if (ok) { btn.classList.add('rec'); $('#speakLbl').textContent = 'Listo'; }
  });
  const save = () => { if (mic?.area === area) { stopListening(); return; } const t = area.value; area.value = ''; addFromText(t); };
  $('#btnSave').addEventListener('click', save);
  area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) save(); });
  $('#shot').addEventListener('change', (e) => { addFromShots(e.target.files); e.target.value = ''; });
  addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length && !$('#v-pendientes').hidden) { e.preventDefault(); addFromShots(files); }
  });
}

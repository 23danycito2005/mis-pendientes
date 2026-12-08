/* Repaso: 5 preguntas y los errores vuelven mañana */
const Q = { list: [], i: 0, marks: [], fromErrors: false, pdf: '', images: [], source: '' };
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';

function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve();
  return new Promise((ok, no) => {
    const s = h('script', { src: PDFJS + 'pdf.min.js' });
    s.onload = () => { pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(); };
    s.onerror = () => { s.remove(); no(new Error('pdfjs')); };
    document.head.append(s);
  });
}
async function pdfText(file) {
  await loadPdfJs();
  const doc = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  let out = '', read = 0;
  for (let n = 1; n <= doc.numPages && out.length < 60000; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    const text = content.items.map((x) => x.str).join(' ').replace(/\s+/g, ' ').trim();
    if (text) out += `\n[PÁGINA ${n}]\n${text}`;
    read = n;
  }
  return { text: out, read, total: doc.numPages };
}

async function pickNotes(files) {
  files = [...files];
  const info = $('#notesInfo'), btn = $('#btnQuiz');
  if (!files.length) return;
  Q.pdf = ''; Q.images = [];
  const pdf = files.find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  btn.disabled = true;
  try {
    if (pdf) {
      info.textContent = 'Leyendo el PDF…';
      const r = await pdfText(pdf);
      Q.source = pdf.name;
      if (!r.text) info.textContent = 'Ese PDF es solo imagen. Sube fotos o capturas de las páginas.';
      else { Q.pdf = r.text; info.textContent = `${pdf.name}: leí ${r.read} de ${r.total} páginas.`; }
    } else {
      Q.images = files.filter((f) => f.type.startsWith('image/')).slice(0, maxImages());
      Q.source = 'Fotos de apuntes';
      info.textContent = `${Q.images.length} ${Q.images.length === 1 ? 'foto lista' : 'fotos listas'}.` + (files.length > Q.images.length ? ` Solo puedo leer ${Q.images.length} a la vez.` : '');
    }
  } catch { info.textContent = 'No pude abrir ese archivo. Prueba con fotos o pega el texto.'; }
  btn.disabled = false;
}

const QUIZ_SHAPE = `Responde solo con JSON: {"preguntas":[{"pregunta":"","opciones":["","","",""],"correcta":0,"explicacion":"1 o 2 frases","pagina":número o null,"concepto":"idea que se evalúa, en pocas palabras","ref":número o null}]}
"correcta" es el índice (0 a 3) de la opción correcta. Mezcla su posición. Una sola opción correcta.`;

const cleanQuestions = (r) => (r?.preguntas || []).filter((p) => p && p.pregunta && Array.isArray(p.opciones) && p.opciones.length >= 2 && Number.isInteger(p.correcta) && p.correcta >= 0 && p.correcta < p.opciones.length).slice(0, 5);

async function newQuiz() {
  const typed = $('#notes').value.trim();
  if (!typed && !Q.pdf && !Q.images.length) { toast('Sube o pega tus apuntes'); return; }
  const box = $('#quiz'), btn = $('#btnQuiz');
  box.hidden = false; btn.disabled = true;
  fill(box, waiting('Preparando tus 5 preguntas…'));
  box.scrollIntoView({ behavior: 'smooth' });
  try {
    const text = [Q.pdf, typed].filter(Boolean).join('\n').slice(0, 60000);
    const opts = {};
    if (Q.images.length) opts.images = await Promise.all(Q.images.map((f) => toBlob(f, 1600)));
    const r = await ai(`Crea 5 preguntas de opción múltiple para repasar, basadas SOLO en estos apuntes. Pregunta por comprensión, no por detalles sin importancia.
"pagina" es el número de la marca [PÁGINA n]${Q.images.length ? ' o el número de la imagen (la primera es 1)' : ''}; si no hay forma de saberlo, null.
${QUIZ_SHAPE}\nAPUNTES:\n${text || '(están en las imágenes)'}`, { ...opts, cache: false });
    startQuiz(cleanQuestions(r), false);
  } catch (e) { fill(box, h('p', {}, aiError(e))); }
  btn.disabled = false;
}

async function reviewMistakes(list) {
  const box = $('#quiz');
  box.hidden = false;
  fill(box, waiting('Preguntándote lo mismo de otra forma…'));
  box.scrollIntoView({ behavior: 'smooth' });
  const chosen = list.slice(0, 5);
  try {
    const r = await ai(`El estudiante falló estos conceptos. Crea UNA pregunta nueva por cada uno, desde otro ángulo (un caso, un ejemplo o al revés), sin copiar la pregunta anterior ni agregar temas nuevos. "ref" es el número del concepto.
${QUIZ_SHAPE}
${chosen.map((m, i) => `${i}. Concepto: ${m.concepto}. Pregunta anterior: ${m.pregunta} Respuesta correcta: ${m.respuesta}. ${m.explicacion}`).join('\n')}`, { cache: false });
    startQuiz(cleanQuestions(r).filter((p) => chosen[p.ref]).map((p) => ({ ...p, old: chosen[p.ref] })), true);
  } catch (e) { fill(box, h('p', {}, aiError(e))); }
}

function startQuiz(list, fromErrors) {
  if (!list.length) { fill($('#quiz'), h('p', {}, 'No salieron preguntas. Prueba con más texto o toca otra vez.')); return; }
  Object.assign(Q, { list, i: 0, marks: [], fromErrors });
  renderQuestion();
}

const dots = () => h('div', { class: 'dots' }, Q.list.map((_, i) => h('i', { class: Q.marks[i] === true ? 'ok' : Q.marks[i] === false ? 'no' : i === Q.i ? 'cur' : '' })));

function answer(p, picked) {
  const right = picked === p.correcta;
  Q.marks[Q.i] = right;
  const page = Number(p.pagina) > 0 ? Number(p.pagina) : p.old?.pagina || null;
  const source = p.old?.fuente || Q.source || 'Texto pegado';
  if (right) { if (p.old) remove('errores', p.old.id); }
  else put('errores', { id: p.old?.id || uid(), concepto: String(p.old?.concepto || p.concepto || p.pregunta).slice(0, 200), pregunta: String(p.pregunta), respuesta: String(p.opciones[p.correcta]), explicacion: String(p.explicacion || ''), pagina: page, fuente: source, vuelve: iso(addDays(1)) });
  const box = $('#quiz');
  box.querySelectorAll('.opt').forEach((b, i) => { b.disabled = true; if (i === p.correcta) b.classList.add('ok'); else if (i === picked) b.classList.add('no'); });
  box.querySelector('.dots').replaceWith(dots());
  box.append(h('div', { class: 'why' }, h('b', {}, right ? '¡Bien! ' : 'Casi. Esta vuelve mañana. '), String(p.explicacion || ''),
    h('div', { class: 'hint' }, page ? `Revísalo en la página ${page} (${source}).` : `Fuente: ${source}.`)),
  h('button', { class: 'btn main wide', onclick: () => { Q.i++; Q.i < Q.list.length ? renderQuestion() : finishQuiz(); } }, Q.i + 1 < Q.list.length ? 'Siguiente' : 'Ver resultado'));
}

function renderQuestion() {
  const p = Q.list[Q.i];
  fill($('#quiz'), dots(), h('h2', {}, String(p.pregunta)), p.opciones.map((o, i) => h('button', { class: 'opt', onclick: () => answer(p, i) }, String(o))));
}

function finishQuiz() {
  const ok = Q.marks.filter(Boolean).length;
  if (ok === Q.list.length) confetti();
  fill($('#quiz'), dots(), h('h2', {}, `${ok} de ${Q.list.length}`),
    h('p', { style: 'margin-bottom:12px' }, ok === Q.list.length ? 'Redondo. No fallaste ninguna.' : 'Las que fallaste quedaron guardadas para mañana.'),
    h('button', { class: 'btn wide', onclick: () => { $('#quiz').hidden = true; } }, 'Cerrar'));
}

function renderMistakes() {
  const due = S.data.errores.filter((m) => m.vuelve <= iso()), all = S.data.errores;
  fill($('#mistakes'), all.length ? h('button', { class: 'btn wide' + (due.length ? ' main' : ''), onclick: () => reviewMistakes(due.length ? due : [...all]) },
    due.length ? `Repasar lo que fallé (${due.length})` : all.length === 1 ? 'Repasar mi error' : `Repasar mis ${all.length} errores`) : null);
}

function initRepaso() {
  renderers.errores = renderMistakes;
  $('#notesFile').addEventListener('change', (e) => { pickNotes(e.target.files); e.target.value = ''; });
  $('#btnQuiz').addEventListener('click', newQuiz);
}

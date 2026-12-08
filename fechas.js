/* Entiende fechas y horas en español sin usar IA: "informe para el viernes a las 5" */
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const NUMS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7 };

function parseTask(text, now = new Date()) {
  /* mismo largo que el original, para poder recortar el título */
  let low = text.toLowerCase().replace(/[áàä]/g, 'a').replace(/[éèë]/g, 'e').replace(/[íìï]/g, 'i').replace(/[óòö]/g, 'o').replace(/[úùü]/g, 'u').replace(/ñ/g, 'n');
  if (low.length !== text.length) low = text.toLowerCase();
  const cuts = [];
  const take = (re) => {
    const m = re.exec(low);
    if (!m) return null;
    cuts.push([m.index, m.index + m[0].length]);
    low = low.slice(0, m.index) + ' '.repeat(m[0].length) + low.slice(m.index + m[0].length);
    return m;
  };
  const lead = '(?:\\b(?:para|hasta|antes de|antes del|entrega)\\s+)?(?:\\b(?:el dia|el|este|del)\\s+)?';

  /* hora */
  let hora = null;
  const setTime = (h0, min, mark) => {
    let hh = +h0;
    const pm = /^p|tarde|noche/.test(mark || ''), am = /^a|manana/.test(mark || '');
    if (hh > 23 || +min > 59) return;
    if (pm && hh < 12) hh += 12;
    else if (am && hh === 12) hh = 0;
    else if (!am && !pm && hh >= 1 && hh <= 7) hh += 12;
    hora = `${pad(hh)}:${pad(+min || 0)}`;
  };
  const MARK = '(a\\.?\\s?m\\.?(?![a-z])|p\\.?\\s?m\\.?(?![a-z])|de la manana|de la tarde|de la noche)';
  let m = take(new RegExp(`\\b(?:hasta |antes de )?a?\\s?las? (\\d{1,2})(?:[:.h](\\d{2}))?(?!\\d)\\s*${MARK}?`))
    || take(new RegExp(`\\b(\\d{1,2}):(\\d{2})\\s*${MARK}?`));
  if (m) setTime(m[1], m[2], m[3]);
  else if ((m = take(new RegExp('\\b(\\d{1,2})\\s*(a\\.?m\\.?(?![a-z])|p\\.?m\\.?(?![a-z]))')))) setTime(m[1], 0, m[2]);
  else if (take(/\b(?:al |a )?medio ?dia\b/)) hora = '12:00';
  else if (take(/\b(?:a la |a )?media ?noche\b/)) hora = '23:59';

  /* fecha */
  let date = null;
  const nextWeekday = (wd, thisOne) => { const diff = (wd - now.getDay() + 7) % 7; return addDays(diff || (thisOne ? 0 : 7), now); };
  const exact = (d, month, year) => {
    let y = year ? (year < 100 ? 2000 + year : year) : now.getFullYear();
    let x = new Date(y, month, d);
    if (x.getMonth() !== month) return null;
    if (!year && iso(x) < iso(now)) x = new Date(y + 1, month, d);
    return x;
  };
  if ((m = take(new RegExp(`${lead}\\b(\\d{1,2}) de (${MONTHS.join('|')}|setiembre)(?: (?:de|del) (\\d{4}))?\\b`)))) date = exact(+m[1], MONTHS.indexOf(m[2] === 'setiembre' ? 'septiembre' : m[2]), +m[3] || 0);
  else if ((m = take(/\b(?:para|hasta|antes del?)?\s*\b(?:el|dia|fecha)\s+(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) date = +m[2] <= 12 ? exact(+m[1], +m[2] - 1, +m[3] || 0) : null;
  else if (take(new RegExp(`${lead}\\bpasado manana\\b`))) date = addDays(2, now);
  else if (take(new RegExp(`${lead}\\bhoy\\b`))) date = now;
  else if (take(new RegExp('(?:\\b(?:para|hasta)\\s+)?(?<!\\b(?:la|esta) )\\bmanana\\b'))) date = addDays(1, now);
  else if ((m = take(new RegExp(`${lead}\\b(?:(proximo)\\s+)?(${DAYS.join('|')})\\b(?:\\s+que viene)?`)))) date = nextWeekday(DAYS.indexOf(m[2]), /\beste\b/.test(m[0]));
  else if ((m = take(/\b(?:en|dentro de) (\d{1,3}|un|una|uno|dos|tres|cuatro|cinco|seis|siete) (dias?|semanas?)\b/))) date = addDays((NUMS[m[1]] || +m[1]) * (m[2].startsWith('s') ? 7 : 1), now);
  else if ((m = take(/\b(?:para|hasta) el (\d{1,2})\b(?!\s*(?:%|°|m\b|cm\b|piso))/))) {
    const d = +m[1];
    let x = new Date(now.getFullYear(), now.getMonth(), d);
    if (d < now.getDate()) x = new Date(now.getFullYear(), now.getMonth() + 1, d);
    date = x.getDate() === d ? x : null;
  }

  if (!date) return { titulo: capital(text.trim()), fecha: null, hora: null };
  let titulo = '', from = 0;
  for (const [a, b] of cuts.sort((x, y) => x[0] - y[0])) { titulo += text.slice(from, a) + ' '; from = Math.max(from, b); }
  titulo += text.slice(from);
  titulo = titulo.replace(/\s+/g, ' ').replace(/\s+([,.;])/g, '$1').replace(/([,.;])[,.;]+/g, '$1')
    .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '').replace(/\s+(?:para|hasta|el|a|antes de)$/i, '').replace(/[\s,;:-]+$/, '');
  return { titulo: capital(titulo || text.trim()), fecha: iso(date), hora };
}
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

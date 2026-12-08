/* Bitácora de campo y exportación a Word */
let photo = null;
let pin = null;

const plano = () => S.data.planos.find((p) => p.id === 'actual' && safeImg(p.img));
const hasPin = (f, p) => p && f.pin && f.pin.pid === p.pid;
const pinNode = (pos, label, extra = '') => h('span', { class: 'pin ' + extra, style: `left:${pos.x * 100}%;top:${pos.y * 100}%` }, label);

function renderPlano() {
  const p = plano();
  $('#btnPlanoDel').hidden = !p;
  $('#planoLbl').textContent = p ? 'Cambiar plano' : '+ Agregar plano';
  if (!p) { pin = null; fill($('#planoBox')); return; }
  const list = fichasSorted();
  fill($('#planoBox'), h('div', { class: 'plano', onclick: (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    pin = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, pid: p.pid };
    renderPlano(); toast('Punto marcado. Guarda la ficha para fijarlo.');
  } }, h('img', { src: p.img, alt: 'Plano del sitio' }), list.map((f, i) => (hasPin(f, p) ? pinNode(f.pin, String(i + 1)) : null)), pin && pin.pid === p.pid ? pinNode(pin, String(list.length + 1), 'new') : null));
}

async function pdfToImage(file) {
  await loadPdfJs();
  const page = await (await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise).getPage(1);
  const base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: 2000 / Math.max(base.width, base.height) });
  const c = h('canvas', { width: Math.round(viewport.width), height: Math.round(viewport.height) });
  await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

/* Dibuja los puntos sobre el plano para meterlo en el Word */
async function planoWithPins(list) {
  const p = plano();
  if (!p || !list.some((f) => hasPin(f, p))) return null;
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = p.img; });
  const c = h('canvas', { width: img.width, height: img.height }), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const r = Math.max(11, img.width / 55);
  list.forEach((f, i) => {
    if (!hasPin(f, p)) return;
    g.beginPath(); g.arc(f.pin.x * c.width, f.pin.y * c.height, r, 0, 7);
    g.fillStyle = '#d92d4a'; g.fill(); g.lineWidth = r / 5; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff'; g.font = `bold ${r}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(i + 1), f.pin.x * c.width, f.pin.y * c.height);
  });
  return { url: c.toDataURL('image/jpeg', 0.88), w: c.width, h: c.height };
}

const fichasSorted = () => [...S.data.fichas].sort((a, b) => a.fecha - b.fecha);
const when = (ms) => new Date(ms).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const safeImg = (s) => typeof s === 'string' && s.startsWith('data:image/jpeg;base64,');

function renderFichas() {
  renderPlano();
  const list = fichasSorted();
  fill($('#fichas'), list.length ? list.map((f, i) => h('article', { class: 'ficha' },
    safeImg(f.foto) ? h('img', { src: f.foto, alt: 'Foto de la ficha ' + (i + 1) }) : null,
    h('div', {}, h('div', { class: 'stamp' }, `Ficha ${i + 1} · ${when(f.fecha)}`), h('p', {}, f.obs || 'Sin observación'),
      h('button', { class: 'btn small danger', onclick: () => { remove('fichas', f.id); toast('Ficha borrada', 'Deshacer', () => put('fichas', f)); } }, 'Borrar')))).reverse() : null);
  $('#btnDocx').hidden = !list.length;
}

/* ---------- Word sin librerías: un .docx es un ZIP con XML ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const head = (size, fields) => {
    const d = new DataView(new ArrayBuffer(size));
    for (const [at, val, bytes] of fields) bytes === 2 ? d.setUint16(at, val, true) : d.setUint32(at, val, true);
    return new Uint8Array(d.buffer);
  };
  for (const [name, content] of files) {
    const data = typeof content === 'string' ? enc.encode(content) : content, n = enc.encode(name), crc = crc32(data);
    const local = head(30, [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [12, 0x21, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, n.length, 2]]);
    central.push(head(46, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [14, 0x21, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, n.length, 2], [42, offset, 4]]), n);
    parts.push(local, n, data);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  parts.push(...central, head(22, [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, offset, 4]]));
  return new Blob(parts, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

const xml = (s) => String(s).replace(/[^\x09\x0A\x0D\x20-퟿-�\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const para = (text, { size = 22, bold = false, color = '171A3C', after = 120, br = false } = {}) =>
  `<w:p><w:pPr><w:spacing w:after="${after}"/>${br ? '<w:pageBreakBefore/>' : ''}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>${bold ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
function picture(rid, n, w, hgt) {
  const EMU = 914400;
  let cx = 5.8 * EMU, cy = (cx * hgt) / w;
  if (cy > 3.6 * EMU) { cy = 3.6 * EMU; cx = (cy * w) / hgt; }
  cx = Math.round(cx); cy = Math.round(cy);
  return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Foto ${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="foto${n}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}
function buildDocx(title, list, site) {
  const media = [], rels = [];
  let body = para(title, { size: 40, bold: true }) + para(`${list.length} ${list.length === 1 ? 'ficha' : 'fichas'} de campo`, { color: '5B6086', after: 300 });
  const addImage = (url, w, hgt) => {
    const n = media.length + 1, bin = atob(url.split(',')[1]);
    media.push([`word/media/foto${n}.jpg`, Uint8Array.from(bin, (c) => c.charCodeAt(0))]);
    rels.push(`<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/foto${n}.jpg"/>`);
    body += picture('rId' + n, n, w, hgt);
  };
  if (site) { body += para('Plano de ubicación', { size: 30, bold: true }); addImage(site.url, site.w, site.h); }
  list.forEach((f, i) => {
    body += para(`Ficha ${i + 1}${f.lugar ? ': ' + f.lugar : ''}`, { size: 30, bold: true, br: i > 0 && i % 2 === 0 });
    body += para('Fecha y hora: ' + when(f.fecha), { size: 20, color: '5B6086' });
    if (safeImg(f.foto)) addImage(f.foto, f.w || 4, f.h || 3);
    String(f.obs || 'Sin observación').split('\n').forEach((line) => { body += para(line); });
    body += para('', { after: 200 });
  });
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/_rels/document.xml.rels', `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`],
    ['word/document.xml', `${X}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`],
    ...media,
  ]);
}

function clearForm() {
  photo = null; pin = null;
  $('#preview').hidden = true; $('#preview').removeAttribute('src');
  $('#obs').value = '';
}

function initCampo() {
  renderers.fichas = renderFichas;
  renderers.planos = renderFichas;
  $('#planoFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    toast('Cargando el plano…');
    try {
      const source = f.type === 'application/pdf' || /\.pdf$/i.test(f.name) ? await pdfToImage(f) : f;
      const img = await shrink(source, 1700, 235000);
      pin = null;
      put('planos', { id: 'actual', img: img.url, w: img.w, h: img.h, pid: uid() });
      toast('Plano listo. Toca el punto donde estás.');
    } catch { toast('No pude abrir ese plano. Prueba con una captura en JPG o PNG.'); }
  });
  $('#btnPlanoDel').addEventListener('click', () => { const old = plano(); remove('planos', 'actual'); toast('Plano quitado', 'Deshacer', () => put('planos', old)); });
  $('#fieldPhoto').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try { photo = await shrink(f); $('#preview').src = photo.url; $('#preview').hidden = false; }
    catch { toast('No pude abrir esa foto. Usa JPG o PNG.'); }
  });
  const btn = $('#btnObsMic'), label = btn.querySelector('span');
  btn.addEventListener('click', () => {
    if (mic?.area === $('#obs')) { stopListening(); return; }
    if (listen($('#obs'), { onEnd: () => { label.textContent = 'Dictar'; btn.classList.remove('rec'); } })) { label.textContent = 'Parar'; btn.classList.add('rec'); }
  });
  $('#btnFicha').addEventListener('click', () => {
    if (mic?.area === $('#obs')) stopListening();
    const obs = $('#obs').value.trim();
    if (!photo && !obs) { toast('Agrega una foto o di qué ves'); return; }
    put('fichas', { id: uid(), fecha: Date.now(), lugar: '', obs, foto: photo?.url || '', w: photo?.w || 0, h: photo?.h || 0, pin: pin || null });
    clearForm(); renderPlano(); toast('Guardado');
  });
  $('#btnDocx').addEventListener('click', async () => {
    const list = fichasSorted();
    saveFile('bitacora-de-campo.docx', buildDocx('Bitácora de campo', list, await planoWithPins(list).catch(() => null)));
  });
}

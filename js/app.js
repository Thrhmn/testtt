import { XktAdapter } from './xkt-adapter.js';
import { GlbAdapter } from './glb-adapter.js';

// ---- Configuration (edit here) ----
const CONFIG = { MAX_FILE_MB: 300, WARN_MB: 40, LOW_MEMORY_GB: 4 };
const NA = 'Not Available';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
let adapter = null, blobUrl = null, fileInfo = null, selected = null, measuring = false, pending = null, measures = [];
const unit = () => +$('#unit').value; // model unit -> mm factor

$('#maxmb').textContent = CONFIG.MAX_FILE_MB;
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ''), err ? 6000 : 2500); }
function loading(on, txt) { $('#loading').hidden = !on; if (txt) $('#ltext').textContent = txt; }
function show(view) { $('#landing').hidden = view !== 'landing'; $('#viewer').hidden = view !== 'viewer'; }
function landingError(msg) { const e = $('#err'); e.hidden = !msg; e.textContent = msg || ''; }

// ---- Upload ----
$('#browse').onclick = () => $('#file').click();
$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; f && openFile(f); };
const drop = $('#drop');
['dragenter', 'dragover'].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; f && openFile(f); });
drop.addEventListener('keydown', e => (e.key === 'Enter' || e.key === ' ') && $('#file').click());
$('#again').onclick = () => { unload(); $('#file').click(); };
$('#unload').onclick = unload;

async function openFile(file) {
  landingError('');
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['xkt', 'glb', 'gltf'].includes(ext)) return fail(`"${file.name}" is not supported. Use .xkt, .glb or .gltf. IFC and SKP files must be converted first.`);
  if (file.size === 0) return fail('The file is empty.');
  const mb = file.size / 1048576;
  if (mb > CONFIG.MAX_FILE_MB) return fail(`File is ${mb.toFixed(0)} MB; the limit is ${CONFIG.MAX_FILE_MB} MB.`);
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (ext === 'glb' && String.fromCharCode(...head) !== 'glTF') return fail('This .glb file is corrupted or not a valid GLB (missing glTF header).');
  if (ext === 'gltf' && !String.fromCharCode(...head).trim().startsWith('{')) return fail('This .gltf file is not valid JSON.');
  unload(true);
  const mem = navigator.deviceMemory;
  if (mb > CONFIG.WARN_MB || (mem && mem <= CONFIG.LOW_MEMORY_GB && mb > CONFIG.WARN_MB / 2))
    toast(`Large file (${mb.toFixed(0)} MB). This device may run out of memory; the viewer does not optimize models.`, true);
  loading(true, `Loading ${file.name}…`);
  show('viewer'); // canvas needs real size before WebGL init
  try {
    blobUrl = URL.createObjectURL(file);
    adapter = ext === 'xkt' ? new XktAdapter($('#host')) : new GlbAdapter($('#host'));
    await adapter.load(blobUrl, file.name, p => loading(true, `Loading ${file.name}… ${Math.round(p * 100)}%`));
    fileInfo = { name: file.name, mb, ext };
    $('#mname').textContent = file.name; adapter.onFrame(drawOverlay);
    buildTree(); renderInfo(); renderProps(null); setTab('props'); drawOverlay();
  } catch (err) {
    console.error(err); unload(true);
    fail(`Could not load "${file.name}": ${err.message || err}. The file may be corrupted${ext === 'xkt' ? ' or use an unsupported XKT version' : ', use Draco/Meshopt compression, or reference external files'}.`);
  } finally { loading(false); }
}
function fail(msg) { show('landing'); landingError(msg); }
function unload(keepView) {
  measures = []; pending = null; selected = null; measuring = false; $$('.tog').forEach(b => b.classList.remove('on'));
  if (adapter) { adapter.destroy(); adapter = null; }
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
  $('#host').replaceChildren(); $('#overlay').replaceChildren(); $('#t-tree').replaceChildren(); $('#chip').hidden = true;
  $('#s-on').checked = false; $('#s-flip').checked = false; $('#s-t').value = 500; $('#panel').classList.remove('open');
  if (keepView !== true) show('landing');
}

// ---- Tools ----
const actions = {
  fit: () => adapter.fit(), reset: () => adapter.reset(),
  ortho: b => { b.classList.toggle('on'); adapter.setOrtho(b.classList.contains('on')); },
  measure: b => { measuring = !measuring; b.classList.toggle('on', measuring); pending = null; drawOverlay(); if (measuring) { setTab('meas'); toast('Tap two points on the model'); } },
  hide: () => need(() => { adapter.hideSelected(); select(null); syncTree(); }),
  isolate: () => need(() => { adapter.isolate(); syncTree(); }),
  showall: () => { adapter.showAll(); syncTree(); },
  full: () => { const v = $('#viewer'); if (document.fullscreenElement) document.exitFullscreen(); else if (v.requestFullscreen) v.requestFullscreen().catch(() => toast('Fullscreen was blocked by the browser.', true)); else toast('Fullscreen is not supported on this browser.', true); },
  panel: () => $('#panel').classList.toggle('open')
};
const need = fn => (selected ? fn() : toast('Select an object first.'));
$('#toolbar').addEventListener('click', e => { const b = e.target.closest('button'); if (b && adapter) actions[b.dataset.a](b); });
$('#chip').onclick = () => { setTab('props'); $('#panel').classList.add('open'); };
$('#resetv').onclick = () => {
  if (!adapter) return; adapter.showAll(); select(null); clearMeasures(); adapter.reset();
  $('#s-on').checked = false; adapter.setSection({ on: false, axis: 1, t: 0.5, flip: false }); syncTree(); toast('Viewer reset');
};
function setTab(t) { $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); $$('.tab').forEach(x => x.classList.toggle('on', x.id === 't-' + t)); }
$('#tabs').onclick = e => e.target.dataset.t && setTab(e.target.dataset.t);
const sect = () => adapter && adapter.setSection({ on: $('#s-on').checked, axis: +$('#s-axis').value, t: $('#s-t').value / 1000, flip: $('#s-flip').checked });
['#s-on', '#s-axis', '#s-t', '#s-flip'].forEach(s => $(s).addEventListener('input', sect));
$('#unit').onchange = () => { renderInfo(); renderProps(selected); renderMeasures(); drawOverlay(); };

// ---- Tap handling (select / measure); ignores drags and multi-touch gestures ----
{
  const host = $('#host'), pts = new Set(); let down = null, maxP = 0;
  host.addEventListener('pointerdown', e => { pts.add(e.pointerId); maxP = Math.max(maxP, pts.size); if (pts.size === 1) down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  host.addEventListener('pointercancel', e => { pts.delete(e.pointerId); if (!pts.size) { maxP = 0; down = null; } });
  host.addEventListener('pointerup', e => {
    pts.delete(e.pointerId); if (pts.size) return;
    const ok = down && maxP === 1 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && performance.now() - down.t < 600;
    maxP = 0; const d = down; down = null;
    if (ok && adapter) { const r = host.getBoundingClientRect(); tap(d.x - r.left, d.y - r.top); }
  });
}
function tap(x, y) {
  const hit = adapter.pickAt(x, y);
  if (measuring) {
    if (!hit || !hit.point) return toast('No surface at that point.');
    if (!pending) pending = hit.point; else { measures.push({ a: pending, b: hit.point }); pending = null; renderMeasures(); }
    drawOverlay();
  } else select(hit ? hit.id : null);
}
function select(id) { selected = id; adapter.select(id); renderProps(id); const c = $('#chip'); c.hidden = !id; if (id) { c.textContent = (adapter.getProps(id).name || 'Unnamed object') + ' — details'; setTab('props'); } }

// ---- Properties ----
const find = (sets, res) => { for (const s of sets) for (const [k, v] of s.props) if (res.some(r => r.test(k)) && v !== '' && v != null) return v; return null; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = v => (v == null ? null : typeof v === 'number' ? +v.toFixed(3) : v);
function row(k, v) { v = fmt(v); return `<dt>${k}</dt><dd class="${v == null ? 'na' : ''}">${v == null ? NA : esc(v)}</dd>`; }
function renderProps(id) {
  const el = $('#t-props');
  if (!id) { el.innerHTML = '<p class="muted">Tap an object to see its properties.</p>'; return; }
  const p = adapter.getProps(id), S = p.sets, k = unit();
  const bb = p.aabb ? [0, 1, 2].map(i => ((p.aabb[i + 3] - p.aabb[i]) * k).toFixed(1) + ' mm') : null;
  const rows = [['Name', p.name], ['Object ID', p.id], ['IFC GlobalId', p.globalId], ['Type / class', p.type],
    ['Profile', find(S, [/profile/i, /section.?name/i])], ['Material', find(S, [/material/i])],
    ['Length', find(S, [/^length$/i, /^length\b/i])], ['Width', find(S, [/^width$/i, /^width\b/i])], ['Height', find(S, [/^height$/i, /^height\b/i])],
    ['Thickness', find(S, [/thick/i])],
    ['Bounding box (computed)', bb && bb.join(' × ')]];
  el.innerHTML = `<dl>${rows.map(r => row(...r)).join('')}</dl>` + (p.aabb ? `<p class="muted">Bounding box is measured from geometry using the selected model unit, not read from metadata. Length/width/height/thickness are shown only when the file contains them.</p>` : '') +
    S.map(s => `<details><summary>${esc(s.name)} (${s.props.length})</summary><dl>${s.props.map(([a, b]) => row(esc(a), b)).join('')}</dl></details>`).join('');
}

// ---- Model info ----
function renderInfo() {
  const i = adapter.getInfo(), k = unit(), a = i.aabb;
  const size = a ? [0, 1, 2].map(n => ((a[n + 3] - a[n]) * k).toFixed(0)).join(' × ') + ' mm' : null;
  const rows = [['File', fileInfo.name], ['Size', fileInfo.mb.toFixed(1) + ' MB'], ['Format', i.format], ['Objects', i.objects], ...i.extra, ['Overall size (X × Y × Z)', size], ['Up axis', 'Y (viewer space)']];
  $('#info').innerHTML = `<dl>${rows.map(r => row(...r)).join('')}</dl><p class="muted">The model is displayed as loaded; no optimization is applied. Choose the correct model unit above or measurements will be scaled wrongly.</p>`;
}

// ---- Tree ----
function buildTree() { const root = $('#t-tree'); root.replaceChildren(); root.appendChild(treeList(adapter.getRoots())); }
function treeList(nodes) {
  const ul = document.createElement('ul'); ul.className = 'tree';
  for (const n of nodes) {
    const li = document.createElement('li'); li.dataset.id = n.id;
    li.innerHTML = `<div class="tn"><button class="x" aria-label="Expand">${n.count ? '▸' : ''}</button><input type="checkbox" checked aria-label="Visible"><button class="nm">${esc(n.name || 'Unnamed')}</button></div>`;
    const x = li.querySelector('.x'); let kids = null;
    x.onclick = () => { if (!n.count) return; if (!kids) { kids = treeList(adapter.getChildren(n.id)); li.appendChild(kids); syncTree(); } else kids.hidden = !kids.hidden; x.textContent = kids.hidden ? '▸' : '▾'; };
    li.querySelector('input').onchange = e => adapter.setVisible(n.id, e.target.checked) || syncTree();
    li.querySelector('.nm').onclick = () => select(n.id);
    ul.appendChild(li);
  }
  return ul;
}
function syncTree() { $$('#t-tree li').forEach(li => { li.querySelector('input').checked = adapter.isVisible(li.dataset.id); }); }

// ---- Measurements ----
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * unit();
const mm = v => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US')) + ' mm';
function renderMeasures() {
  $('#mlist').innerHTML = measures.map((m, i) => `<div><b>#${i + 1}: ${mm(dist(m.a, m.b))}</b><br><span class="muted">ΔX ${mm(Math.abs(m.b[0] - m.a[0]) * unit())} · ΔY ${mm(Math.abs(m.b[1] - m.a[1]) * unit())} · ΔZ ${mm(Math.abs(m.b[2] - m.a[2]) * unit())}<br>A (${m.a.map(v => (v * unit()).toFixed(0)).join(', ')}) B (${m.b.map(v => (v * unit()).toFixed(0)).join(', ')}) mm</span></div>`).join('');
}
function clearMeasures() { measures = []; pending = null; renderMeasures(); drawOverlay(); }
$('#clearm').onclick = clearMeasures;
function toScreen(p, [V, P], w, h) {
  const m = (M, v) => [0, 1, 2, 3].map(r => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r] * v[3]);
  const c = m(P, m(V, [p[0], p[1], p[2], 1]));
  return c[3] <= 0 ? null : [(c[0] / c[3] + 1) / 2 * w, (1 - c[1] / c[3]) / 2 * h];
}
function drawOverlay() {
  const svg = $('#overlay'); if (!adapter || (!measures.length && !pending)) { svg.replaceChildren(); return; }
  const w = svg.clientWidth, h = svg.clientHeight, M = adapter.getMatrices(), dot = (s, c = '#22d3c5') => s ? `<circle cx="${s[0]}" cy="${s[1]}" r="5" fill="${c}" stroke="#04201d" stroke-width="2"/>` : '';
  let out = '';
  for (const m of measures) {
    const a = toScreen(m.a, M, w, h), b = toScreen(m.b, M, w, h);
    if (a && b) out += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#22d3c5" stroke-width="2"/>${dot(a)}${dot(b)}<text x="${(a[0] + b[0]) / 2 + 6}" y="${(a[1] + b[1]) / 2 - 6}">${mm(dist(m.a, m.b))}</text>`;
  }
  if (pending) out += dot(toScreen(pending, M, w, h), '#ffd166');
  svg.innerHTML = out;
}
addEventListener('beforeunload', () => blobUrl && URL.revokeObjectURL(blobUrl));

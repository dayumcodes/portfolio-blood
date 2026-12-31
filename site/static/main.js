// The typesetter. Blood computes where every line breaks and how far to stretch
// its spaces; this file only measures words and puts the answer on the page.

const setEl = document.querySelector('[data-set]');
const statsEl = document.querySelector('[data-stats]');
const toggleEl = document.querySelector('[data-mode]');
const figure = (name) => document.querySelector(`[data-fig="${name}"]`);

const state = {
  mod: null,
  wasmBytes: 0,
  text: '',
  mode: 'optimal',
  width: 0,
  lines: 0,
  optimal: 0,
  greedy: 0,
};

const fmt = (n) => Number(n).toLocaleString('en-US');

// The column is the content box: clientWidth would include the gutter the line
// numbers hang in.
function contentWidth(el) {
  const cs = getComputedStyle(el);
  return el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
}

function fail(reason) {
  if (statsEl) statsEl.textContent = 'Set by your browser';
  if (toggleEl) toggleEl.hidden = true;
  console.warn('Blood typesetter unavailable:', reason);
}

async function boot() {
  if (!setEl) return;
  state.text = (setEl.textContent || '').trim();
  if (!state.text) return;

  if (typeof WebAssembly === 'undefined') return fail('no WebAssembly');

  try {
    const res = await fetch('app.wasm');
    if (!res.ok) throw new Error(`app.wasm ${res.status}`);
    const bytes = await res.arrayBuffer();
    state.wasmBytes = bytes.byteLength;
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const e = instance.exports;
    if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
    if (typeof e.set_paragraph !== 'function') throw new Error('missing export');
    state.mod = e;
  } catch (err) {
    return fail(err.message);
  }

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }

  if (toggleEl) {
    toggleEl.addEventListener('click', () => {
      state.mode = state.mode === 'optimal' ? 'greedy' : 'optimal';
      render();
    });
  }

  const ro = new ResizeObserver(() => {
    if (Math.abs(contentWidth(setEl) - state.width) > 1) schedule();
  });
  ro.observe(setEl);
  // The first layout can happen before the viewport settles, so set once more
  // after the load event and after a frame.
  window.addEventListener('load', () => schedule(), { once: true });
  requestAnimationFrame(() => requestAnimationFrame(() => schedule()));

  let timer = 0;
  window.addEventListener('resize', () => schedule(), { passive: true });
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(render, 110);
  }

  render();
}

// A hidden span that measures with the paragraph's own type, so the widths the
// breaker sees are the widths the browser will actually paint.
function ruler(el) {
  const cs = getComputedStyle(el);
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = [
    'position:absolute', 'left:-9999px', 'top:0', 'white-space:pre',
    'visibility:hidden', 'pointer-events:none', 'word-spacing:0',
    `font-family:${cs.fontFamily}`, `font-size:${cs.fontSize}`,
    `font-weight:${cs.fontWeight}`, `font-style:${cs.fontStyle}`,
    `font-stretch:${cs.fontStretch}`, `letter-spacing:${cs.letterSpacing}`,
    `font-variation-settings:${cs.fontVariationSettings}`,
    `font-feature-settings:${cs.fontFeatureSettings}`,
  ].join(';');
  document.body.appendChild(probe);
  const cache = new Map();
  const measure = (text) => {
    let w = cache.get(text);
    if (w === undefined) {
      probe.textContent = text;
      w = probe.getBoundingClientRect().width;
      cache.set(text, w);
    }
    return w;
  };
  return { measure, probe };
}

function escapeHtml(s) {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
}

function render() {
  if (!state.mod || !setEl) return;

  const width = contentWidth(setEl);
  if (!width || width < 40) return;
  state.width = width;
  setEl.dataset.col = Math.round(width);

  const words = state.text.split(/\s+/).filter(Boolean);
  const { measure, probe } = ruler(setEl);
  // Floor to whole centipixels so a rounded sum can never overflow the measure.
  const widths = words.map((w) => Math.floor(measure(w) * 100));
  const space = Math.floor((measure('x x') - measure('xx')) * 100);
  const column = Math.floor(width * 100) - 100;

  const e = state.mod;
  const n = widths.length;
  const cap = 3 + 2 * n;
  const inPtr = e.blood_alloc(n * 4, 4) >>> 0;
  const outPtr = e.blood_alloc(cap * 4, 4) >>> 0;
  if (!inPtr || !outPtr) return fail('allocation failed');

  const input = new Uint32Array(e.memory.buffer, inPtr, n);
  input.set(widths);
  const count = e.set_paragraph(inPtr, n, space, column, outPtr, cap) >>> 0;
  if (!count) {
    e.blood_free(inPtr, n * 4);
    e.blood_free(outPtr, cap * 4);
    return fail('no setting returned');
  }
  probe.remove();
  // Copy the answer out of the module before either buffer is handed back.
  const out = Array.from(new Uint32Array(e.memory.buffer, outPtr, cap));
  e.blood_free(inPtr, n * 4);
  e.blood_free(outPtr, cap * 4);

  const optimal = out[0];
  const greedy = out[1];
  const lines = out[2];
  state.optimal = optimal;
  state.greedy = greedy;
  state.lines = lines;

  if (state.mode === 'greedy') {
    setEl.classList.add('is-greedy');
    setEl.textContent = state.text;
  } else {
    setEl.classList.remove('is-greedy');
    let from = 0;
    let html = '';
    for (let i = 0; i < lines; i++) {
      const last = out[3 + 2 * i];
      const raw = out[4 + 2 * i];
      const extra = raw > 0x7fffffff ? raw - 0x100000000 : raw; // signed centipixels
      const isLast = i === lines - 1;
      const ln = String(i + 1).padStart(2, '0');
      const ws = isLast ? 0 : extra / 100;
      const lineWords = words.slice(from, last + 1);
      html += `<span class="line" data-ln="${ln}" style="word-spacing:${ws.toFixed(2)}px">${escapeHtml(lineWords.join(' '))}</span>`;
      from = last + 1;
    }
    setEl.innerHTML = html;
  }

  if (statsEl) {
    const label = state.mode === 'greedy'
      ? `Greedy, as a browser sets it: ${lines} lines, ${fmt(greedy)} demerits`
      : `Blood: ${lines} lines, ${fmt(optimal)} demerits · greedy would cost ${fmt(greedy)}`;
    statsEl.textContent = label;
  }
  if (toggleEl) {
    toggleEl.textContent = state.mode === 'greedy'
      ? 'Set it the way Blood does instead'
      : 'Set this greedily instead';
  }

  const wordsFig = figure('words');
  if (wordsFig) wordsFig.textContent = fmt(words.length);
  const linesFig = figure('lines');
  if (linesFig) linesFig.textContent = fmt(lines);
  const optFig = figure('optimal');
  if (optFig) optFig.textContent = fmt(optimal);
  const greFig = figure('greedy');
  if (greFig) greFig.textContent = fmt(greedy);
  const wasmFig = figure('wasm');
  if (wasmFig) wasmFig.textContent = `${(state.wasmBytes / 1024).toFixed(1)} KB`;
}

boot();

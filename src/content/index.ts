import { adapterFor } from '../adapters';
import { AdapterError, type Capture } from '../adapters/types';
import { applySettings, assetCategory } from '../core/filter';
import { PLATFORM_LABEL } from '../core/model';
import { APP_VERSION } from '../core/pipeline';
import {
  CONTENT_LABELS,
  DEFAULT_SETTINGS,
  FORMATS,
  allIncluded,
  noneIncluded,
  normalizeSettings,
  setAllIncluded,
  type ContentOptions,
  type ExportSettings,
  type Format,
  type Who,
} from '../core/settings';
import { formatBytes } from '../core/util';
import { LOGO_SVG, PANEL_CSS } from './styles';

type Engine = typeof import('../engine');

// ---------- tiny DOM helper ----------
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;
function h(tag: string, attrs: Attrs = {}, ...children: (Node | string | null | false)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== false) el.append(c);
  return el;
}

// ---------- state ----------
let host: HTMLElement | null = null;
let root: HTMLElement;
let launcher: HTMLElement;
let panel: HTMLElement | null = null;
let capture: Capture | null = null;
let captureUrl = '';
let settings: ExportSettings = DEFAULT_SETTINGS;
let busy = false;
let enginePromise: Promise<Engine> | null = null;

const loadEngine = () => (enginePromise ??= import(/* @vite-ignore */ chrome.runtime.getURL('engine.js')) as Promise<Engine>);

async function loadSettings() {
  try {
    const s = await chrome.storage.local.get(['settings', 'hideLauncher']);
    settings = normalizeSettings(s.settings as Partial<ExportSettings> | undefined);
    return !!s.hideLauncher;
  } catch {
    return false;
  }
}
function saveSettings() {
  chrome.storage.local.set({ settings: { ...settings, range: null, who: 'all' } }).catch(() => {});
}

// ---------- mount ----------
function mount() {
  if (host) return;
  host = h('div', { id: 'carrycontext-root' });
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.append(h('style', {}, PANEL_CSS));
  root = h('div', { class: 'root' });
  launcher = h('button', {
    class: 'launcher',
    title: 'Export this chat with CarryContext',
    'aria-label': 'Export this chat with CarryContext',
    html: LOGO_SVG,
    onclick: () => (panel ? closePanel() : openPanel()),
  });
  root.append(launcher);
  shadow.append(root);
  document.documentElement.append(host);
}

function currentAdapter() {
  const url = new URL(location.href);
  const adapter = adapterFor(url);
  return adapter && adapter.chatId(url) ? adapter : null;
}

let hideLauncher = false;
function syncLauncher() {
  const show = !!currentAdapter() && !hideLauncher;
  launcher.style.display = show ? '' : 'none';
  if (panel && captureUrl && captureUrl !== location.href && !busy) closePanel();
}

function closePanel() {
  if (busy) return;
  panel?.remove();
  panel = null;
  launcher.focus();
}

// ---------- panel ----------
function shell(title: string, sub: string, ...body: (Node | null)[]): HTMLElement {
  return h(
    'div',
    { class: 'panel', role: 'dialog', 'aria-label': 'CarryContext export' },
    h(
      'div',
      { class: 'head' },
      h('div', {}, h('div', { class: 'brand' }, 'CarryContext'), h('div', { class: 'title' }, title), sub ? h('div', { class: 'sub' }, sub) : null),
      h('button', { class: 'x', 'aria-label': 'Close', onclick: closePanel }, '×'),
    ),
    h('div', { class: 'body' }, ...body),
  );
}

function show(el: HTMLElement) {
  panel?.remove();
  panel = el;
  root.append(el);
}

function progressView(title: string, sub: string) {
  const bar = h('div', { class: 'bar indet' }, h('i'));
  const msg = h('div', { class: 'msg' }, 'Starting…');
  show(shell(title, sub, h('div', { class: 'progress', 'aria-live': 'polite' }, msg, bar)));
  return {
    set(text: string, fraction?: number) {
      msg.textContent = text;
      if (fraction === undefined) bar.className = 'bar indet';
      else {
        bar.className = 'bar';
        (bar.firstChild as HTMLElement).style.width = `${Math.round(fraction * 100)}%`;
      }
    },
  };
}

function errorView(err: unknown) {
  const e = err as Error;
  const hint = err instanceof AdapterError ? err.hint : 'If this keeps happening, the site may have changed. Reloading the page usually helps.';
  show(
    shell(
      'Something went wrong',
      '',
      h('div', { class: 'err' }, e?.message || 'Unknown error'),
      hint ? h('div', { class: 'note' }, hint) : null,
      h('button', { class: 'btn', onclick: () => openPanel(true) }, 'Try again'),
    ),
  );
}

async function openPanel(force = false) {
  const adapter = currentAdapter();
  if (!adapter || busy) return;
  hideLauncher = await loadSettings();
  if (!capture || force || captureUrl !== location.href) {
    const p = progressView('Reading this chat…', PLATFORM_LABEL[adapter.platform]);
    busy = true;
    try {
      capture = await adapter.capture(new URL(location.href), (m) => p.set(m));
      captureUrl = location.href;
    } catch (err) {
      busy = false;
      capture = null;
      errorView(err);
      return;
    }
    busy = false;
  }
  optionsView();
}

function counts(c: Capture) {
  const conv = c.conversation;
  const n: Record<keyof ContentOptions, number> = {
    messages: conv.messages.length,
    uploads: 0,
    aiImages: 0,
    aiVideo: 0,
    aiAudio: 0,
    artifacts: 0,
    generatedFiles: 0,
    citations: 0,
    thinking: 0,
    tools: 0,
  };
  for (const a of conv.assets) n[assetCategory(a)]++;
  for (const m of conv.messages)
    for (const b of m.blocks) {
      if (b.type === 'citation') n.citations++;
      if (b.type === 'thinking') n.thinking++;
      if (b.type === 'tool') n.tools++;
    }
  return n;
}

function optionsView() {
  const c = capture!;
  const conv = c.conversation;
  const n = counts(c);
  const total = conv.messages.length;

  const formatChips = FORMATS.map((f) => {
    const on = settings.formats.includes(f.id);
    const chip = h('button', { class: 'chip', 'aria-pressed': String(on), type: 'button' }, f.label);
    chip.addEventListener('click', () => {
      const has = settings.formats.includes(f.id);
      if (has && settings.formats.length === 1) return; // keep at least one
      settings.formats = has ? settings.formats.filter((x) => x !== f.id) : [...settings.formats, f.id as Format];
      chip.setAttribute('aria-pressed', String(!has));
      saveSettings();
      updateFound();
    });
    return chip;
  });

  const boxes = new Map<keyof ContentOptions, HTMLInputElement>();
  const checks = CONTENT_LABELS.map(({ id, label }) => {
    const input = h('input', { type: 'checkbox' }) as HTMLInputElement;
    input.checked = settings.include[id];
    input.addEventListener('change', () => {
      settings.include = { ...settings.include, [id]: input.checked };
      saveSettings();
      updateFound();
    });
    boxes.set(id, input);
    return h('label', { class: `check${n[id] ? '' : ' zero'}` }, input, h('span', {}, label), h('span', { class: 'n' }, String(n[id])));
  });
  // One button that flips between "Select all" and "Clear all".
  const toggleAll = h('button', { class: 'link', type: 'button' }) as HTMLButtonElement;
  toggleAll.addEventListener('click', () => {
    settings.include = setAllIncluded(!allIncluded(settings.include));
    for (const [id, box] of boxes) box.checked = settings.include[id];
    saveSettings();
    updateFound();
  });

  // Whose messages: All · Only mine · Only <assistant>'s
  const ai = PLATFORM_LABEL[conv.platform];
  const mine = conv.messages.filter((m) => m.role === 'user').length;
  const whoChips = ([
    ['all', 'All', total],
    ['user', 'Only mine', mine],
    ['assistant', `Only ${ai}'s`, total - mine],
  ] as [Who, string, number][]).map(([id, label, count]) => {
    const chip = h('button', { class: 'chip', type: 'button', role: 'radio', 'aria-checked': String(settings.who === id), title: `${count} message${count === 1 ? '' : 's'}` }, label);
    chip.addEventListener('click', () => {
      settings.who = id;
      whoChips.forEach((c) => c.setAttribute('aria-checked', String(c === chip)));
      updateFound();
    });
    return chip;
  });


  const pageSize = h('select', { 'aria-label': 'PDF page size' }, h('option', { value: 'A4' }, 'A4'), h('option', { value: 'LETTER' }, 'Letter')) as HTMLSelectElement;
  pageSize.value = settings.pageSize;
  pageSize.addEventListener('change', () => {
    settings.pageSize = pageSize.value === 'LETTER' ? 'LETTER' : 'A4';
    saveSettings();
  });
  const alwaysZip = h('input', { type: 'checkbox' }) as HTMLInputElement;
  alwaysZip.checked = settings.alwaysZip;
  alwaysZip.addEventListener('change', () => {
    settings.alwaysZip = alwaysZip.checked;
    saveSettings();
  });
  const hide = h('input', { type: 'checkbox' }) as HTMLInputElement;
  hide.checked = hideLauncher;
  hide.addEventListener('change', () => {
    hideLauncher = hide.checked;
    chrome.storage.local.set({ hideLauncher }).catch(() => {});
  });

  const found = h('div', { class: 'found' });
  const updateFound = () => {
    const parts: string[] = [];
    const add = (k: keyof ContentOptions, one: string, many: string) => {
      if (n[k] && settings.include[k]) parts.push(`${n[k]} ${n[k] === 1 ? one : many}`);
    };
    add('uploads', 'upload', 'uploads');
    add('aiImages', 'image', 'images');
    add('aiVideo', 'video', 'videos');
    add('aiAudio', 'audio file', 'audio files');
    add('artifacts', 'artifact', 'artifacts');
    add('generatedFiles', 'file', 'files');
    const unavailable = conv.assets.filter((a) => a.status !== 'ok').length;
    found.textContent =
      (parts.length ? `Found: ${parts.join(' · ')}` : 'No images or files selected') +
      (unavailable ? ` · ${unavailable} can't be downloaded` : '');
    toggleAll.textContent = allIncluded(settings.include) ? 'Clear all' : 'Select all';
    const empty = noneIncluded(settings.include);
    exportBtn.disabled = empty;
    exportBtn.textContent = empty ? 'Choose something to include' : 'Export';
  };
  const exportBtn = h('button', { class: 'btn', type: 'button', onclick: () => runExport() }, 'Export') as HTMLButtonElement;
  updateFound();

  show(
    shell(
      conv.chat.title,
      `${PLATFORM_LABEL[conv.platform]} · ${total} message${total === 1 ? '' : 's'}`,
      h('div', {}, h('div', { class: 'label', id: 'cc-f' }, 'Formats'), h('div', { class: 'chips', role: 'group', 'aria-labelledby': 'cc-f' }, ...formatChips)),
      h('div', {}, h('div', { class: 'label-row' }, h('div', { class: 'label' }, 'Include'), toggleAll), h('div', { class: 'checks' }, ...checks)),
      h(
        'div',
        {},
        h('div', { class: 'label', id: 'cc-who' }, 'Messages'),
        h('div', { class: 'chips', role: 'radiogroup', 'aria-labelledby': 'cc-who' }, ...whoChips),
      ),
      h(
        'details',
        {},
        h('summary', {}, 'More options'),
        h(
          'div',
          { class: 'opts' },
          h('label', { class: 'row' }, h('span', {}, 'PDF page size'), pageSize),
          h('label', { class: 'check' }, alwaysZip, h('span', {}, 'Always download a ZIP with the backup')),
          h('label', { class: 'check' }, hide, h('span', {}, 'Hide the floating button (use the toolbar icon)')),
          h('button', { class: 'link', type: 'button', onclick: () => chrome.runtime.sendMessage({ type: 'cc-open-rebuild' }) }, 'Rebuild from an earlier export…'),
        ),
      ),
      found,
      exportBtn,
    ),
  );
}

async function runExport() {
  const c = capture!;
  const conv = structuredClone(c.conversation);
  const title = conv.chat.title;
  const sub = PLATFORM_LABEL[conv.platform];
  busy = true;
  const p = progressView('Exporting…', `${title} · ${sub}`);
  try {
    p.set('Loading export engine…');
    const engine = await loadEngine();
    // Only download what this export will use.
    const plan = applySettings(conv, settings, () => true);
    const assetData = await engine.downloadAssets(conv, c.loaders, (id) => plan.included.has(id), (done, total) =>
      total ? p.set(`Downloading files ${done}/${total}…`, done / total) : undefined,
    );
    const out = await engine.buildExport({
      conversation: conv,
      assetData,
      raw: c.raw,
      settings,
      meta: { exportedAt: new Date().toISOString(), appVersion: APP_VERSION },
      loadLib: async (file) => new Uint8Array(await (await fetch(chrome.runtime.getURL(`lib/${file}`))).arrayBuffer()),
      pdf: { engine: engine.pdfEngine, imageToDataUrl: engine.imageToDataUrl },
      onProgress: (m) => p.set(m),
    });

    let fileName: string;
    let size: number;
    if (out.single) {
      engine.downloadFile(out.single.name, out.single.data, out.single.mime);
      fileName = out.single.name;
      size = out.single.data.length;
    } else {
      p.set('Packing ZIP…');
      const zip = engine.zipFiles(out.files, out.zipName.replace(/\.zip$/, ''));
      engine.downloadFile(out.zipName, zip, 'application/zip');
      fileName = out.zipName;
      size = zip.length;
    }
    busy = false;
    doneView(fileName, size, conv);
  } catch (err) {
    busy = false;
    console.error('[CarryContext]', err);
    errorView(err);
  }
}

function doneView(fileName: string, size: number, conv: Capture['conversation']) {
  const failed = conv.assets.filter((a) => a.status === 'unavailable');
  show(
    shell(
      'Export ready',
      conv.chat.title,
      h('div', { class: 'okline' }, 'Saved to your Downloads'),
      h('div', { class: 'note' }, `${fileName} · ${formatBytes(size)}`),
      failed.length
        ? h(
            'div',
            { class: 'warn' },
            `${failed.length} item${failed.length === 1 ? '' : 's'} couldn't be included. They're listed in the README and the transcript.`,
            h('ul', {}, ...failed.slice(0, 4).map((a) => h('li', {}, `${a.title ?? a.fileName}: ${a.unavailableReason ?? ''}`))),
          )
        : null,
      h('button', { class: 'btn secondary', type: 'button', onclick: () => optionsView() }, 'Export again'),
    ),
  );
}

// ---------- boot ----------
(async () => {
  hideLauncher = await loadSettings();
  mount();
  syncLauncher();
  let last = location.href;
  setInterval(() => {
    if (location.href !== last) {
      last = location.href;
      capture = null;
    }
    syncLauncher();
  }, 1000);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel) closePanel();
  });
})();

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'cc-open-panel') {
    const ok = !!currentAdapter();
    if (ok) openPanel();
    sendResponse({ ok });
  }
  return false;
});

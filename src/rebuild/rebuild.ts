import { buildExport, downloadFile, imageToDataUrl, pdfEngine, readExport, zipFiles } from '../engine';
import { PLATFORM_LABEL, type Platform } from '../core/model';
import { APP_VERSION } from '../core/pipeline';
import {
  allIncluded,
  CONTENT_LABELS,
  FORMATS,
  noneIncluded,
  normalizeSettings,
  setAllIncluded,
  type ContentOptions,
  type ExportSettings,
  type Format,
  type Who,
} from '../core/settings';
import type { LoadedExport } from '../core/rebuild';
import { displayTime } from '../core/util';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let loaded: LoadedExport | null = null;
let settings: ExportSettings;

function showError(text: string) {
  $('error').textContent = text;
  $('error').hidden = false;
}

async function open(file: File) {
  $('error').hidden = true;
  $('result').hidden = true;
  try {
    loaded = await readExport(new Uint8Array(await file.arrayBuffer()));
  } catch (err) {
    showError((err as Error).message);
    return;
  }
  const { manifest, conversation, integrity } = loaded;
  settings = normalizeSettings(structuredClone(manifest.settings));

  $('r-title').textContent = conversation.chat.title;
  $('r-sub').textContent = `${PLATFORM_LABEL[conversation.platform as Platform] ?? conversation.platform} · exported ${displayTime(manifest.exportedAt)}`;
  const facts = $('facts');
  facts.replaceChildren();
  const fact = (k: string, v: string) => {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    facts.append(dt, dd);
  };
  fact('Messages', String(conversation.messages.length));
  fact('Files in backup', String(loaded.assetData.size));
  fact('Made with', `CarryContext ${manifest.appVersion}`);
  if (conversation.chat.url) fact('Original chat', conversation.chat.url);

  const box = $('integrity');
  box.replaceChildren();
  const problems = [...integrity.missing.map((p) => `Missing: ${p}`), ...integrity.changed.map((p) => `Changed since export: ${p}`)];
  if (!problems.length) {
    box.className = 'status good';
    box.textContent = `Backup verified: all ${integrity.checked} files match their checksums.`;
  } else {
    box.className = 'status bad';
    box.textContent = `${problems.length} file${problems.length === 1 ? '' : 's'} don't match the backup. The rebuild uses what's there.`;
    const ul = document.createElement('ul');
    for (const p of problems.slice(0, 8)) {
      const li = document.createElement('li');
      li.textContent = p;
      ul.append(li);
    }
    box.append(ul);
  }

  renderOptions();
  $('result').hidden = false;
  $('go').focus();
}

function renderOptions() {
  const formats = $('formats');
  formats.replaceChildren(
    ...FORMATS.map((f) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.type = 'button';
      b.textContent = f.label;
      b.setAttribute('aria-pressed', String(settings.formats.includes(f.id)));
      b.addEventListener('click', () => {
        const has = settings.formats.includes(f.id);
        if (has && settings.formats.length === 1) return;
        settings.formats = has ? settings.formats.filter((x) => x !== f.id) : [...settings.formats, f.id as Format];
        b.setAttribute('aria-pressed', String(!has));
      });
      return b;
    }),
  );
  const include = $('include');
  const toggle = $<HTMLButtonElement>('toggle-all');
  const go = $<HTMLButtonElement>('go');
  const boxes: [keyof ContentOptions, HTMLInputElement][] = [];
  const sync = () => {
    toggle.textContent = allIncluded(settings.include) ? 'Clear all' : 'Select all';
    go.disabled = noneIncluded(settings.include);
  };
  include.replaceChildren(
    ...CONTENT_LABELS.map(({ id, label }) => {
      const l = document.createElement('label');
      l.className = 'check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = settings.include[id];
      input.addEventListener('change', () => {
        settings.include = { ...settings.include, [id]: input.checked };
        sync();
      });
      boxes.push([id, input]);
      const span = document.createElement('span');
      span.textContent = label;
      l.append(input, span);
      return l;
    }),
  );
  toggle.onclick = () => {
    settings.include = setAllIncluded(!allIncluded(settings.include));
    for (const [id, box] of boxes) box.checked = settings.include[id];
    sync();
  };
  sync();

  const ai = PLATFORM_LABEL[loaded!.conversation.platform as Platform] ?? 'AI';
  const options: [Who, string][] = [
    ['all', 'All'],
    ['user', 'Only mine'],
    ['assistant', `Only ${ai}'s`],
  ];
  const chips = options.map(([id, label]) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.textContent = label;
    b.setAttribute('aria-checked', String(settings.who === id));
    b.addEventListener('click', () => {
      settings.who = id;
      chips.forEach((c) => c.setAttribute('aria-checked', String(c === b)));
    });
    return b;
  });
  $('who').replaceChildren(...chips);
}

async function rebuild(useOriginal: boolean) {
  if (!loaded) return;
  const progress = $('progress');
  const buttons = [$<HTMLButtonElement>('go'), $<HTMLButtonElement>('same')];
  buttons.forEach((b) => (b.disabled = true));
  try {
    const s = useOriginal ? normalizeSettings(loaded.manifest.settings) : settings;
    const out = await buildExport({
      conversation: structuredClone(loaded.conversation),
      assetData: loaded.assetData,
      raw: loaded.raw,
      settings: s,
      // Same export time as the original, so text formats come out byte-for-byte identical.
      meta: { exportedAt: loaded.manifest.exportedAt, appVersion: APP_VERSION },
      loadLib: async (file) => new Uint8Array(await (await fetch(`lib/${file}`)).arrayBuffer()),
      pdf: { engine: pdfEngine, imageToDataUrl },
      onProgress: (m) => (progress.textContent = m),
    });
    if (out.single) {
      downloadFile(out.single.name, out.single.data, out.single.mime);
    } else {
      progress.textContent = 'Packing ZIP…';
      const name = out.zipName.replace(/\.zip$/, '-rebuilt.zip');
      downloadFile(name, zipFiles(out.files, out.zipName.replace(/\.zip$/, '')), 'application/zip');
    }
    progress.textContent = 'Done. Check your Downloads.';
  } catch (err) {
    console.error(err);
    progress.textContent = '';
    showError(`Rebuild failed: ${(err as Error).message}`);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

const drop = $('drop');
const input = $<HTMLInputElement>('file');
input.addEventListener('change', () => input.files?.[0] && open(input.files[0]));
drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    input.click();
  }
});
drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const f = e.dataTransfer?.files?.[0];
  if (f) open(f);
});
$('go').addEventListener('click', () => rebuild(false));
$('same').addEventListener('click', () => rebuild(true));

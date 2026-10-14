import { zipSync } from 'fflate';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseChatGPT, type GptConversation } from '../src/adapters/chatgpt';
import { parseClaude, type ClaudeConversation } from '../src/adapters/claude';
import type { Capture } from '../src/adapters/types';
import { applySettings } from '../src/core/filter';
import { downloadAssets } from '../src/core/download';
import { APP_VERSION, buildExport, type Manifest } from '../src/core/pipeline';
import { readExport } from '../src/core/rebuild';
import { allIncluded, DEFAULT_SETTINGS, noneIncluded, normalizeSettings, setAllIncluded, type ExportSettings } from '../src/core/settings';
import { fromUtf8, utf8 } from '../src/core/util';
import { PNG, fakeLoader, fixture, loadLib, nodeImageToDataUrl, nodePdfEngine } from './helpers';

const EXPORTED_AT = '2026-10-14T12:00:00.000Z';
const ALL: ExportSettings = { ...DEFAULT_SETTINGS, formats: ['pdf', 'md', 'txt', 'json', 'csv', 'html'] };

function gptCapture(): Capture {
  const parsed = parseChatGPT(
    fixture<GptConversation>('chatgpt.json'),
    null,
    {
      file: (p) => (p.includes('brief') ? fakeLoader('%PDF-1.4 brief', 'application/pdf') : p.includes('gen04') ? fakeLoader(PNG, 'image/png') : fakeLoader(PNG, 'image/png')),
      sandbox: () => fakeLoader('color,hex\nbrown,#6b4f3a\n', 'text/csv'),
    },
    'abc',
  );
  // One upload fails, to check that it is reported, not dropped.
  parsed.loaders.set('file-001', async () => {
    throw new Error('HTTP 404');
  });
  return { ...parsed, raw: { 'chatgpt-conversation.json': '{"raw":true}' } };
}

async function runExport(capture: Capture, settings: ExportSettings) {
  const conv = structuredClone(capture.conversation);
  const plan = applySettings(conv, settings, () => true);
  const assetData = await downloadAssets(conv, capture.loaders, (id) => plan.included.has(id));
  const out = await buildExport({
    conversation: conv,
    assetData,
    raw: capture.raw,
    settings,
    meta: { exportedAt: EXPORTED_AT, appVersion: APP_VERSION },
    loadLib,
    pdf: { engine: nodePdfEngine, imageToDataUrl: nodeImageToDataUrl },
  });
  return { out, conv };
}

const text = (files: Map<string, Uint8Array>, p: string) => fromUtf8(files.get(p)!);

describe('full export (ChatGPT fixture)', async () => {
  const { out, conv } = await runExport(gptCapture(), ALL);
  const base = 'logo-ideas-for-a-coffee-brand_chatgpt_2026-10-14';
  const files = out.files;

  // Write the export to disk so it can be opened and checked by hand.
  const outDir = join(import.meta.dirname, '..', 'test-output', base);
  rmSync(outDir, { recursive: true, force: true });
  for (const [p, d] of files) {
    mkdirSync(dirname(join(outDir, p)), { recursive: true });
    writeFileSync(join(outDir, p), d);
  }

  it('produces every selected format, the assets folder and the archive', () => {
    for (const ext of ['pdf', 'md', 'txt', 'json', 'csv', 'html']) expect(files.has(`${base}.${ext}`)).toBe(true);
    expect([...files.keys()].filter((p) => p.startsWith('assets/')).sort()).toEqual([
      'assets/artifacts/_lib/react-dom.production.min.js',
      'assets/artifacts/_lib/react.production.min.js',
      'assets/artifacts/_lib/tailwind.js',
      'assets/artifacts/bean-there-landing.html',
      'assets/artifacts/bean-there-landing.jsx',
      'assets/files/palette.csv',
      'assets/images/img-001-upload.png',
      'assets/images/img-002-generated.png',
      'assets/images/img-003-generated.png',
    ]);
    expect(files.has('README.txt')).toBe(true);
    expect(files.has('_archive/manifest.json')).toBe(true);
    expect(files.has('_archive/conversation.json')).toBe(true);
    expect(text(files, '_archive/raw/chatgpt-conversation.json')).toBe('{"raw":true}');
    expect(out.single).toBeNull();
  });

  it('writes a real, paginated PDF', () => {
    const pdf = files.get(`${base}.pdf`)!;
    expect(fromUtf8(pdf.subarray(0, 5))).toBe('%PDF-');
    const pages = (fromUtf8(pdf).match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(3); // cover + messages + appendix
  });

  it('reports the failed upload everywhere instead of dropping it', () => {
    const failed = conv.assets.find((a) => a.id === 'file-001')!;
    expect(failed.status).toBe('unavailable');
    expect(text(files, `${base}.md`)).toContain('File unavailable: brand brief.pdf. Download failed: HTTP 404');
    expect(text(files, 'README.txt')).toContain('brand brief.pdf (File): Download failed: HTTP 404');
  });

  it('Markdown links assets with relative paths and resolves sandbox links', () => {
    const md = text(files, `${base}.md`);
    expect(md).toContain('![img-002-generated.png](<assets/images/img-002-generated.png>)');
    expect(md).toContain('[Download palette](assets/files/palette.csv)');
    expect(md).toContain('[Open](<assets/artifacts/bean-there-landing.html>) · [Source](<assets/artifacts/bean-there-landing.jsx>)');
    expect(md).toContain('- [Coffee logos on Dribbble](<https://dribbble.com/tags/coffee>)');
    expect(md).toContain('<summary>Thinking</summary>'); // everything is on by default
    expect(md).toContain('**Tool: python**');
  });

  it('HTML never executes chat content', () => {
    const html = text(files, `${base}.html`);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('<img src="assets/images/img-002-generated.png"');
    expect(html).toContain('<iframe src="assets/artifacts/bean-there-landing.html" sandbox="allow-scripts allow-popups"');
  });

  it('CSV has one row per message', () => {
    const raw = files.get(`${base}.csv`)!;
    expect([...raw.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM so Excel reads UTF-8
    const csv = text(files, `${base}.csv`);
    const rows = csv.trim().split('\r\n');
    expect(rows[0]).toBe('index,role,speaker,timestamp,model,text,asset_files,sources');
    expect(csv).toContain('assets/images/img-002-generated.png');
  });

  it('React artifacts get an offline viewer', () => {
    const viewer = text(files, 'assets/artifacts/bean-there-landing.html');
    expect(viewer).toContain('<script src="_lib/react.production.min.js"></script>');
    expect(viewer).toContain('React.createElement');
    expect(viewer).not.toMatch(/^\s*import /m);
    expect(viewer).toContain('Coffees');
  });

  it('manifest checksums cover every file', async () => {
    const manifest = JSON.parse(text(files, '_archive/manifest.json')) as Manifest;
    const listed = new Set(manifest.files.map((f) => f.path));
    for (const p of files.keys()) if (p !== '_archive/manifest.json') expect(listed.has(p)).toBe(true);
    expect(manifest.settings).toEqual(ALL);
  });

  it('rebuilds byte-for-byte identical text formats from the ZIP alone', async () => {
    const zip = zipSync(Object.fromEntries([...files].map(([p, d]) => [`${base}/${p}`, d])));
    const loaded = await readExport(zip);
    expect(loaded.integrity).toEqual({ checked: files.size - 1, missing: [], changed: [] });

    const rebuilt = await buildExport({
      conversation: loaded.conversation,
      assetData: loaded.assetData,
      raw: loaded.raw,
      settings: loaded.manifest.settings,
      meta: { exportedAt: loaded.manifest.exportedAt, appVersion: APP_VERSION },
      loadLib,
      pdf: { engine: nodePdfEngine, imageToDataUrl: nodeImageToDataUrl },
    });
    for (const ext of ['md', 'txt', 'json', 'csv', 'html']) {
      expect(text(rebuilt.files, `${base}.${ext}`)).toBe(text(files, `${base}.${ext}`));
    }
    expect(text(rebuilt.files, 'assets/artifacts/bean-there-landing.html')).toBe(text(files, 'assets/artifacts/bean-there-landing.html'));
    expect(rebuilt.files.has(`${base}.pdf`)).toBe(true);
  });

  it('detects tampered files on rebuild', async () => {
    const tampered = new Map(files);
    tampered.set(`${base}.md`, utf8('edited'));
    tampered.delete('assets/files/palette.csv');
    const loaded = await readExport(zipSync(Object.fromEntries(tampered)));
    expect(loaded.integrity.changed).toEqual([`${base}.md`]);
    expect(loaded.integrity.missing).toEqual(['assets/files/palette.csv']);
  });
});

describe('export options', () => {
  it('returns a single file when one text format is chosen and there are no assets', async () => {
    const { out } = await runExport(gptCapture(), {
      ...DEFAULT_SETTINGS,
      formats: ['md'],
      include: { ...DEFAULT_SETTINGS.include, uploads: false, aiImages: false, artifacts: false, generatedFiles: false },
    });
    expect(out.single?.name).toBe('logo-ideas-for-a-coffee-brand_chatgpt_2026-10-14.md');
    expect(fromUtf8(out.single!.data)).toContain('# Logo ideas for a coffee brand');
  });

  it('respects the message range and content toggles', async () => {
    const { out } = await runExport(gptCapture(), {
      ...DEFAULT_SETTINGS,
      formats: ['md'],
      include: { ...DEFAULT_SETTINGS.include, thinking: true, tools: true },
      range: { from: 2, to: 2 },
      alwaysZip: true,
    });
    const md = fromUtf8(out.files.get('logo-ideas-for-a-coffee-brand_chatgpt_2026-10-14.md')!);
    expect(md).not.toContain("Here's my sketch");
    expect(md).toContain('<summary>Thinking</summary>');
    expect(md).toContain('**Tool: python**');
    expect(md).not.toContain('Make an image');
    // Assets outside the range are not downloaded or written, and the archive says why.
    const archived = JSON.parse(fromUtf8(out.files.get('_archive/conversation.json')!));
    expect(archived.assets.find((a: { id: string }) => a.id === 'img-003').status).not.toBe('ok');
  });
});

describe('message filter and defaults', () => {
  it('includes everything by default, and select/clear all work', () => {
    expect(allIncluded(DEFAULT_SETTINGS.include)).toBe(true);
    expect(DEFAULT_SETTINGS.who).toBe('all');
    expect(noneIncluded(setAllIncluded(false))).toBe(true);
    expect(allIncluded(setAllIncluded(true))).toBe(true);
    expect(normalizeSettings({ formats: ['md'] } as never).who).toBe('all'); // older exports
  });

  it('exports only my messages, or only the AI\'s', async () => {
    const mine = await runExport(gptCapture(), { ...DEFAULT_SETTINGS, formats: ['md'], who: 'user', alwaysZip: true });
    const md = fromUtf8(mine.out.files.get('logo-ideas-for-a-coffee-brand_chatgpt_2026-10-14.md')!);
    expect(md).toContain("Here's my sketch");
    expect(md).not.toContain('Here are three directions');
    expect(md).toContain('## 2. You');
    // My upload is kept; the AI's images are not part of this export.
    expect(mine.out.files.has('assets/images/img-001-upload.png')).toBe(true);
    expect(mine.out.files.has('assets/images/img-002-generated.png')).toBe(false);

    const ai = await runExport(gptCapture(), { ...DEFAULT_SETTINGS, formats: ['md'], who: 'assistant', alwaysZip: true });
    const md2 = fromUtf8(ai.out.files.get('logo-ideas-for-a-coffee-brand_chatgpt_2026-10-14.md')!);
    expect(md2).not.toContain("Here's my sketch");
    expect(md2).toContain('Here are three directions');
  });

  it('labels a text fallback in every format', async () => {
    const parsed = parseClaude(fixture<ClaudeConversation>('claude.json'), { url: () => fakeLoader(PNG, 'image/png') });
    const { out } = await runExport({ ...parsed, raw: {} }, { ...DEFAULT_SETTINGS, formats: ['md', 'txt', 'html', 'pdf'] });
    const base = 'pomodoro-timer-app_claude_2026-10-14';
    expect(out.files.has('assets/files/research.pdf.extracted.txt')).toBe(true);
    expect(fromUtf8(out.files.get(`${base}.md`)!)).toContain('*Note: The original file wasn\'t available, so this is the full text Claude extracted from it.*');
    expect(fromUtf8(out.files.get(`${base}.txt`)!)).toContain('[file: assets/files/research.pdf.extracted.txt] (Note: The original file');
    expect(fromUtf8(out.files.get(`${base}.html`)!)).toContain('<div class="note">The original file');
    expect(fromUtf8(out.files.get('README.txt')!)).toContain('NOTES ON FILES');
    expect(fromUtf8(out.files.get('README.txt')!)).toContain('scan.pdf (File): Claude saved neither the file nor its text');
  });
});

describe('long chats', () => {
  it('PDF code font handles URLs and operators', async () => {
    const pdf = await nodePdfEngine({ content: [{ text: 'https://x.org a != b => c -> d <= e === f // g', font: 'Mono' }] });
    expect(fromUtf8(pdf.subarray(0, 5))).toBe('%PDF-');
  });

  it('get a table of contents and survive emoji and odd characters in the PDF', async () => {
    const base = gptCapture();
    const messages = Array.from({ length: 30 }, (_, i) => ({
      id: `m${i}`,
      role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant',
      timestamp: null,
      model: null,
      blocks: [{ type: 'text' as const, markdown: i % 2 ? `Answer ${i} 🎉 with \`code\` and ${'long text '.repeat(40)}` : `Question number ${i}?` }],
    }));
    const capture: Capture = { ...base, conversation: { ...base.conversation, messages, assets: [] } };
    const { out } = await runExport(capture, { ...DEFAULT_SETTINGS, formats: ['pdf'], alwaysZip: true });
    const pdf = fromUtf8(out.files.get('logo-ideas-for-a-coffee-brand_chatgpt_2026-10-14.pdf')!);
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect((pdf.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(5);
  });
});

describe('full export (Claude fixture)', async () => {
  const parsed = parseClaude(fixture<ClaudeConversation>('claude.json'), { url: () => fakeLoader(PNG, 'image/png') });
  const capture: Capture = { ...parsed, raw: {} };
  const { out } = await runExport(capture, ALL);
  const base = 'pomodoro-timer-app_claude_2026-10-14';
  const outDir = join(import.meta.dirname, '..', 'test-output', base);
  rmSync(outDir, { recursive: true, force: true });
  for (const [p, d] of out.files) {
    mkdirSync(dirname(join(outDir, p)), { recursive: true });
    writeFileSync(join(outDir, p), d);
  }

  it('bundles mermaid only when a diagram exists, plus the created file', () => {
    expect(out.files.has('assets/artifacts/_lib/mermaid.min.js')).toBe(true);
    expect(out.files.has('assets/artifacts/session-flow.html')).toBe(true);
    expect(fromUtf8(out.files.get('assets/files/README.md')!)).toBe('# Pomodoro\nRun it.');
    expect(fromUtf8(out.files.get('assets/files/notes.md')!)).toContain('25 min focus');
  });

  it('the React viewer stubs lucide icons instead of failing', () => {
    const viewer = fromUtf8(out.files.get('assets/artifacts/pomodoro-timer.html')!);
    expect(viewer).toContain("'lucide-react': iconStub");
    expect(viewer).toContain('3000');
  });
});

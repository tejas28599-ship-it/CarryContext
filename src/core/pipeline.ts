import { artifactViewerPath } from './assets';
import { applySettings } from './filter';
import type { Conversation } from './model';
import { FORMATS, type ExportSettings, type Format } from './settings';
import { base64ToBytes, fromUtf8, imageSize, sha256Hex, slugify, utf8 } from './util';
import { LIB_DIR, LIB_FILES, renderArtifactViewer, type LibName } from '../render/artifact';
import { makeContext, type RenderMeta } from '../render/common';
import { renderCsv, renderJson } from '../render/data';
import { renderHtml } from '../render/html';
import { renderMarkdown } from '../render/markdown';
import { renderPdf, type PdfEngine, type PdfImage } from '../render/pdf';
import { renderReadme } from '../render/readme';
import { renderText } from '../render/text';

export const APP_VERSION = '0.1.0';
export const ARCHIVE_DIR = '_archive';

export interface ExportInput {
  /** Full conversation as captured (before the user's content choices). */
  conversation: Conversation;
  /** File bytes for assets that were downloaded, keyed by asset id. */
  assetData: Map<string, Uint8Array>;
  /** Original platform responses, kept in _archive/raw/ for re-parsing. */
  raw: Record<string, string>;
  settings: ExportSettings;
  meta: RenderMeta;
  /** Loads a shared artifact library (React, Tailwind, Mermaid) by file name. */
  loadLib: (file: string) => Promise<Uint8Array>;
  pdf: {
    engine: PdfEngine;
    /** Returns a PNG/JPEG data: URL for an image the PDF can embed, or null. */
    imageToDataUrl: (bytes: Uint8Array, mime: string) => Promise<string | null>;
  };
  onProgress?: (msg: string) => void;
}

export interface ExportOutput {
  /** Path → bytes. Includes _archive/ unless `single` is set. */
  files: Map<string, Uint8Array>;
  /** Set when the result is one file to download directly instead of a ZIP. */
  single: { name: string; data: Uint8Array; mime: string } | null;
  zipName: string;
}

export interface Manifest {
  app: string;
  appVersion: string;
  schemaVersion: number;
  kind: 'chat';
  platform: string;
  chat: { id: string; title: string; url: string };
  exportedAt: string;
  rebuiltAt?: string;
  baseName: string;
  settings: ExportSettings;
  files: { path: string; bytes: number; sha256: string }[];
}

const MIME: Record<Format, string> = {
  pdf: 'application/pdf',
  md: 'text/markdown',
  txt: 'text/plain',
  json: 'application/json',
  csv: 'text/csv',
  html: 'text/html',
};

export function baseNameFor(conv: Conversation, exportedAt: string): string {
  return `${slugify(conv.chat.title, 50)}_${conv.platform}_${exportedAt.slice(0, 10)}`;
}

export async function buildExport(input: ExportInput): Promise<ExportOutput> {
  const { conversation, assetData, settings, meta } = input;
  const progress = input.onProgress ?? (() => {});
  const view = applySettings(conversation, settings, (id) => assetData.has(id));
  const ctx = makeContext(view.conversation, view.included, meta);
  const baseName = baseNameFor(conversation, meta.exportedAt);
  const files = new Map<string, Uint8Array>();

  // Assets and artifact viewers (PRD §6.4)
  const libs = new Set<LibName>();
  for (const a of view.conversation.assets) {
    if (!view.included.has(a.id)) continue;
    const data = assetData.get(a.id)!;
    files.set(a.path, data);
    if (a.kind === 'artifact') {
      const viewer = renderArtifactViewer(a, fromUtf8(data));
      if (viewer) {
        files.set(artifactViewerPath(a), utf8(viewer.html));
        viewer.libs.forEach((l) => libs.add(l));
      }
    }
  }
  for (const l of [...libs].sort()) {
    files.set(`${LIB_DIR}/${LIB_FILES[l]}`, await input.loadLib(LIB_FILES[l]));
  }

  // Chat formats
  for (const f of FORMATS.map((x) => x.id).filter((id) => settings.formats.includes(id))) {
    const name = `${baseName}.${f}`;
    progress(`Building ${f.toUpperCase()}…`);
    let data: Uint8Array;
    switch (f) {
      case 'md':
        data = utf8(renderMarkdown(ctx));
        break;
      case 'txt':
        data = utf8(renderText(ctx));
        break;
      case 'json':
        data = utf8(renderJson(ctx));
        break;
      case 'csv':
        data = utf8(renderCsv(ctx));
        break;
      case 'html':
        data = utf8(renderHtml(ctx));
        break;
      case 'pdf': {
        const images = new Map<string, PdfImage>();
        for (const a of view.conversation.assets) {
          if (a.kind !== 'image' || !view.included.has(a.id)) continue;
          const dataUrl = await input.pdf.imageToDataUrl(assetData.get(a.id)!, a.mime).catch(() => null);
          const size = dataUrl ? imageSize(base64ToBytes(dataUrl.slice(dataUrl.indexOf(',') + 1, dataUrl.indexOf(',') + 1 + 200_000))) : null;
          if (dataUrl && size) images.set(a.id, { dataUrl, ...size });
        }
        data = await renderPdf(ctx, { pageSize: settings.pageSize, images }, input.pdf.engine);
        break;
      }
    }
    files.set(name, data);
  }

  // One text file and nothing else: hand it over directly (PRD §6.1).
  if (settings.formats.length === 1 && view.included.size === 0 && !settings.alwaysZip) {
    const f = settings.formats[0];
    const name = `${baseName}.${f}`;
    return { files, single: { name, data: files.get(name)!, mime: MIME[f] }, zipName: `${baseName}.zip` };
  }

  files.set('README.txt', utf8(renderReadme(ctx, settings, baseName)));

  // Backup archive (PRD §7): full model, raw responses, checksums for every file.
  const archived: Conversation = {
    ...conversation,
    assets: conversation.assets.map((a) =>
      view.included.has(a.id) || a.status !== 'ok'
        ? a
        : { ...a, status: 'excluded' as const, unavailableReason: 'Not part of this export (turned off, or outside the chosen messages)' },
    ),
  };
  files.set(`${ARCHIVE_DIR}/conversation.json`, utf8(JSON.stringify(archived, null, 2) + '\n'));
  for (const [name, text] of Object.entries(input.raw)) {
    files.set(`${ARCHIVE_DIR}/raw/${name}`, utf8(text));
  }

  const checksums: Manifest['files'] = [];
  for (const [path, data] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    checksums.push({ path, bytes: data.length, sha256: await sha256Hex(data) });
  }
  const manifest: Manifest = {
    app: 'CarryContext',
    appVersion: meta.appVersion,
    schemaVersion: conversation.schemaVersion,
    kind: 'chat',
    platform: conversation.platform,
    chat: { id: conversation.chat.id, title: conversation.chat.title, url: conversation.chat.url },
    exportedAt: meta.exportedAt,
    baseName,
    settings,
    files: checksums,
  };
  files.set(`${ARCHIVE_DIR}/manifest.json`, utf8(JSON.stringify(manifest, null, 2) + '\n'));

  return { files, single: null, zipName: `${baseName}.zip` };
}

import type { ArtifactKind, Asset, AssetKind, AssetOrigin } from './model';
import { safeFileName, slugify, splitExt } from './util';

const MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'application/pdf': '.pdf',
  'application/json': '.json',
  'text/plain': '.txt',
  'text/markdown': '.md',
  'text/csv': '.csv',
  'text/html': '.html',
  'application/zip': '.zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
};

const EXT_MIME: Record<string, string> = Object.fromEntries(
  Object.entries(MIME_EXT).map(([m, e]) => [e, m]),
);
Object.assign(EXT_MIME, {
  '.jpeg': 'image/jpeg',
  '.jsx': 'text/jsx',
  '.tsx': 'text/tsx',
  '.js': 'text/javascript',
  '.ts': 'text/typescript',
  '.py': 'text/x-python',
  '.mmd': 'text/plain',
  '.css': 'text/css',
});

export function extForMime(mime: string): string {
  return MIME_EXT[mime.split(';')[0].trim().toLowerCase()] ?? '';
}

export function mimeForName(name: string): string {
  const [, ext] = splitExt(name.toLowerCase());
  return EXT_MIME[ext] ?? 'application/octet-stream';
}

export function kindForMime(mime: string): AssetKind {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'file';
}

const FOLDER: Record<AssetKind, string> = {
  image: 'images',
  video: 'videos',
  audio: 'audio',
  file: 'files',
  artifact: 'artifacts',
};

const PREFIX: Record<AssetKind, string> = {
  image: 'img',
  video: 'vid',
  audio: 'aud',
  file: 'file',
  artifact: 'artifact',
};

const LANG_EXT: Record<string, string> = {
  python: '.py',
  javascript: '.js',
  typescript: '.ts',
  jsx: '.jsx',
  tsx: '.tsx',
  html: '.html',
  css: '.css',
  json: '.json',
  java: '.java',
  c: '.c',
  cpp: '.cpp',
  'c++': '.cpp',
  csharp: '.cs',
  go: '.go',
  rust: '.rs',
  ruby: '.rb',
  php: '.php',
  swift: '.swift',
  kotlin: '.kt',
  sql: '.sql',
  bash: '.sh',
  shell: '.sh',
  sh: '.sh',
  yaml: '.yaml',
  markdown: '.md',
};

export function artifactExt(kind: ArtifactKind, language: string | null): string {
  switch (kind) {
    case 'html':
      return '.html';
    case 'react':
      return language === 'tsx' ? '.tsx' : '.jsx';
    case 'svg':
      return '.svg';
    case 'mermaid':
      return '.mmd';
    case 'markdown':
      return '.md';
    case 'code':
      return LANG_EXT[(language ?? '').toLowerCase()] ?? '.txt';
  }
}

/** Where an artifact's double-clickable viewer lives. HTML artifacts are their own viewer. */
export function artifactViewerPath(asset: Asset): string {
  if (asset.artifact?.kind === 'html') return asset.path;
  const [stem] = splitExt(asset.path);
  return `${stem}.html`;
}

export interface NewAsset {
  kind: AssetKind;
  origin: AssetOrigin;
  mime?: string;
  /** Original file name, if known. */
  name?: string;
  title?: string;
  artifact?: { kind: ArtifactKind; language: string | null };
}

/** Assigns ids and predictable, collision-free paths (PRD FR-6). */
export class AssetRegistry {
  readonly assets: Asset[] = [];
  private counters: Partial<Record<AssetKind, number>> = {};
  private usedPaths = new Set<string>();

  add(a: NewAsset): Asset {
    const n = (this.counters[a.kind] = (this.counters[a.kind] ?? 0) + 1);
    const num = String(n).padStart(3, '0');
    const id = `${PREFIX[a.kind]}-${num}`;
    let mime = a.mime || (a.name ? mimeForName(a.name) : '') || 'application/octet-stream';
    let fileName: string;

    if (a.kind === 'artifact') {
      const ext = artifactExt(a.artifact!.kind, a.artifact!.language);
      fileName = slugify(a.title || id, 50) + ext;
      // Reserve the viewer name too, so "x.jsx" and "x.html" never collide.
      fileName = this.unique(a.kind, fileName, true);
    } else if (a.kind === 'file' && a.name) {
      fileName = this.unique(a.kind, safeFileName(a.name));
    } else {
      const fromName = a.name ? splitExt(a.name)[1].toLowerCase() : '';
      const ext = extForMime(mime) || fromName || '.bin';
      const label = a.origin === 'user' ? 'upload' : 'generated';
      fileName = this.unique(a.kind, `${PREFIX[a.kind]}-${num}-${label}${ext}`);
    }
    if (mime === 'application/octet-stream') mime = mimeForName(fileName);

    const asset: Asset = {
      id,
      kind: a.kind,
      origin: a.origin,
      path: `assets/${FOLDER[a.kind]}/${fileName}`,
      fileName,
      mime,
      bytes: 0,
      sha256: null,
      status: 'ok',
      unavailableReason: null,
      ...(a.title ? { title: a.title } : {}),
      ...(a.artifact ? { artifact: a.artifact } : {}),
    };
    this.assets.push(asset);
    return asset;
  }

  private unique(kind: AssetKind, name: string, withViewer = false): string {
    const [stem, ext] = splitExt(name);
    for (let i = 1; ; i++) {
      const candidate = i === 1 ? name : `${stem}-${i}${ext}`;
      const s = i === 1 ? stem : `${stem}-${i}`;
      const p = `${FOLDER[kind]}/${candidate}`;
      const viewer = `${FOLDER[kind]}/${s}.html`;
      if (this.usedPaths.has(p) || (withViewer && this.usedPaths.has(viewer))) continue;
      this.usedPaths.add(p);
      if (withViewer) this.usedPaths.add(viewer);
      return candidate;
    }
  }
}

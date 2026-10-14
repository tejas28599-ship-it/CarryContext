import { artifactViewerPath } from '../core/assets';
import { ASSET_LINK } from '../core/filter';
import { PLATFORM_LABEL, type Asset, type Conversation, type Message } from '../core/model';
import { displayDate, formatBytes } from '../core/util';

export const APP_NAME = 'CarryContext';

export interface RenderMeta {
  exportedAt: string;
  appVersion: string;
}

export interface RenderContext {
  conv: Conversation;
  /** Asset ids whose files are in the export. */
  included: Set<string>;
  meta: RenderMeta;
  asset(id: string): Asset | undefined;
}

export function makeContext(conv: Conversation, included: Set<string>, meta: RenderMeta): RenderContext {
  const byId = new Map(conv.assets.map((a) => [a.id, a]));
  return { conv, included, meta, asset: (id) => byId.get(id) };
}

export function speaker(ctx: RenderContext, m: Message): string {
  if (m.role === 'user') return 'You';
  if (m.role === 'assistant') return PLATFORM_LABEL[ctx.conv.platform];
  if (m.role === 'tool') return 'Tool';
  return 'System';
}

/** Replace `cc-asset:<id>` links with the asset's relative path (or a note if missing). */
export function resolveAssetLinks(ctx: RenderContext, markdown: string): string {
  return markdown.replace(ASSET_LINK, (_, id: string) => {
    const a = ctx.asset(id);
    if (a && ctx.included.has(id)) return a.path;
    return '#unavailable';
  });
}

export function viewerPath(a: Asset): string {
  return artifactViewerPath(a);
}

export function kindLabel(a: Asset): string {
  if (a.kind === 'artifact') {
    const k = a.artifact?.kind ?? 'code';
    const names: Record<string, string> = {
      html: 'HTML page',
      react: 'React component',
      svg: 'SVG image',
      mermaid: 'Mermaid diagram',
      markdown: 'Document',
      code: a.artifact?.language ? `${a.artifact.language} code` : 'Code',
    };
    return names[k];
  }
  return { image: 'Image', video: 'Video', audio: 'Audio', file: 'File' }[a.kind];
}

export function assetCounts(conv: Conversation): Record<string, number> {
  const c = { images: 0, videos: 0, audio: 0, artifacts: 0, files: 0 };
  for (const a of conv.assets) {
    if (a.kind === 'image') c.images++;
    else if (a.kind === 'video') c.videos++;
    else if (a.kind === 'audio') c.audio++;
    else if (a.kind === 'artifact') c.artifacts++;
    else c.files++;
  }
  return c;
}

export function countsLine(conv: Conversation): string {
  const c = assetCounts(conv);
  const parts = [`${conv.messages.length} messages`];
  const add = (n: number, one: string, many: string) => n && parts.push(`${n} ${n === 1 ? one : many}`);
  add(c.images, 'image', 'images');
  add(c.videos, 'video', 'videos');
  add(c.audio, 'audio file', 'audio files');
  add(c.artifacts, 'artifact', 'artifacts');
  add(c.files, 'file', 'files');
  return parts.join(' · ');
}

export function dateRange(conv: Conversation): string {
  const times = conv.messages.map((m) => m.timestamp).filter((t): t is string => !!t).sort();
  const first = times[0] ?? conv.chat.createdAt;
  const last = times[times.length - 1] ?? conv.chat.updatedAt;
  if (!first && !last) return '';
  const a = displayDate(first ?? last);
  const b = displayDate(last ?? first);
  return a === b ? a : `${a} → ${b}`;
}

export function models(conv: Conversation): string[] {
  return Array.from(new Set(conv.messages.map((m) => m.model).filter((x): x is string => !!x)));
}

export function assetStatusNote(ctx: RenderContext, a: Asset): string | null {
  if (ctx.included.has(a.id)) return null;
  return a.unavailableReason ?? 'Not available';
}

export function assetSize(a: Asset): string {
  return a.bytes ? formatBytes(a.bytes) : '';
}

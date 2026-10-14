import type { Block } from '../core/model';
import { PLATFORM_LABEL } from '../core/model';
import { displayTime } from '../core/util';
import {
  APP_NAME,
  assetStatusNote,
  countsLine,
  dateRange,
  kindLabel,
  resolveAssetLinks,
  speaker,
  viewerPath,
  type RenderContext,
} from './common';

/** Strip the most common Markdown syntax so the plain text reads naturally. */
export function markdownToPlain(md: string): string {
  return md
    .replace(/!\[([^\]]*)\]\(<?([^)>]+)>?\)/g, '[image: $2]')
    .replace(/\[([^\]]+)\]\(<?([^)>]+)>?\)/g, (_, text: string, url: string) =>
      text === url ? url : `${text} (${url})`,
    )
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1');
}

function blockToText(ctx: RenderContext, b: Block): string {
  switch (b.type) {
    case 'text':
      return markdownToPlain(resolveAssetLinks(ctx, b.markdown));
    case 'code':
      return `--- code${b.language ? ` (${b.language})` : ''} ---\n${b.code}\n--- end code ---`;
    case 'thinking':
      return `[Thinking]\n${markdownToPlain(b.markdown)}\n[/Thinking]`;
    case 'tool':
      return [`[Tool: ${b.name}]`, b.input, b.output ? `Output:\n${b.output}` : '']
        .filter(Boolean)
        .join('\n');
    case 'citation':
      return '';
    case 'asset': {
      const a = ctx.asset(b.assetId);
      if (!a) return '';
      const note = assetStatusNote(ctx, a);
      const label = kindLabel(a).toLowerCase();
      if (note) return `[${label} unavailable: ${a.title ?? a.fileName}. ${note}]`;
      return a.note ? `[${label}: ${a.path}] (Note: ${a.note})` : `[${label}: ${a.path}]`;
    }
    case 'artifact': {
      const a = ctx.asset(b.assetId);
      if (!a) return '';
      const note = assetStatusNote(ctx, a);
      return note
        ? `[artifact unavailable: ${b.title}. ${note}]`
        : `[artifact: ${b.title} (${kindLabel(a)}) open ${viewerPath(a)}]`;
    }
  }
}

export function renderText(ctx: RenderContext): string {
  const { conv, meta } = ctx;
  const rule = '='.repeat(60);
  const out = [
    conv.chat.title,
    rule,
    `Exported from ${PLATFORM_LABEL[conv.platform]} · ${countsLine(conv)}`,
    dateRange(conv),
    conv.chat.url ? `Source: ${conv.chat.url}` : '',
    `Exported with ${APP_NAME} ${meta.appVersion} on ${displayTime(meta.exportedAt)}`,
    rule,
  ].filter(Boolean);

  conv.messages.forEach((m, i) => {
    const head = [`${i + 1}. ${speaker(ctx, m)}`];
    if (m.model && m.role === 'assistant') head.push(m.model);
    if (m.timestamp) head.push(displayTime(m.timestamp));
    const body = m.blocks.map((b) => blockToText(ctx, b)).filter(Boolean);
    const cites = m.blocks.filter((b) => b.type === 'citation');
    if (cites.length) body.push('Sources:\n' + cites.map((c) => `- ${c.title}: ${c.url}`).join('\n'));
    out.push('', head.join(' · '), '-'.repeat(40), body.join('\n\n'));
  });
  return out.join('\n') + '\n';
}

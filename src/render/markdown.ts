import type { Block, Message } from '../core/model';
import { PLATFORM_LABEL } from '../core/model';
import { displayTime } from '../core/util';
import {
  APP_NAME,
  assetStatusNote,
  countsLine,
  dateRange,
  kindLabel,
  models,
  resolveAssetLinks,
  speaker,
  viewerPath,
  type RenderContext,
} from './common';

const fence = (code: string) => {
  let f = '```';
  while (code.includes(f)) f += '`';
  return f;
};

const quoteLines = (s: string) =>
  s
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n');

function blockToMd(ctx: RenderContext, b: Block): string {
  switch (b.type) {
    case 'text':
      return resolveAssetLinks(ctx, b.markdown);
    case 'code': {
      const f = fence(b.code);
      return `${f}${b.language}\n${b.code}\n${f}`;
    }
    case 'thinking':
      return `<details>\n<summary>Thinking</summary>\n\n${resolveAssetLinks(ctx, b.markdown)}\n\n</details>`;
    case 'tool': {
      const parts = [`**Tool: ${b.name}**`];
      if (b.input) parts.push(`${fence(b.input)}\n${b.input}\n${fence(b.input)}`);
      if (b.output) parts.push(`Output:\n\n${fence(b.output)}text\n${b.output}\n${fence(b.output)}`);
      return parts.join('\n\n');
    }
    case 'citation':
      return ''; // collected per message below
    case 'asset': {
      const a = ctx.asset(b.assetId);
      if (!a) return '';
      const note = assetStatusNote(ctx, a);
      const name = a.title ?? a.fileName;
      if (note) return `*[${kindLabel(a)} unavailable: ${name}. ${note}]*`;
      const link = a.kind === 'image' ? `![${name}](<${a.path}>)` : `[${kindLabel(a)}: ${name}](<${a.path}>)`;
      return a.note ? `${link}\n*Note: ${a.note}*` : link;
    }
    case 'artifact': {
      const a = ctx.asset(b.assetId);
      if (!a) return '';
      const note = assetStatusNote(ctx, a);
      if (note) return `*[Artifact unavailable: ${b.title}. ${note}]*`;
      const viewer = viewerPath(a);
      const links =
        viewer === a.path
          ? `[Open](<${viewer}>)`
          : `[Open](<${viewer}>) · [Source](<${a.path}>)`;
      return `> **Artifact: ${b.title}** (${kindLabel(a)})\n> ${links}`;
    }
  }
}

export function messageToMd(ctx: RenderContext, m: Message, index: number): string {
  const head = [speaker(ctx, m)];
  if (m.model && m.role === 'assistant') head.push(m.model);
  if (m.timestamp) head.push(displayTime(m.timestamp));
  const body = m.blocks.map((b) => blockToMd(ctx, b)).filter(Boolean);
  const cites = m.blocks.filter((b) => b.type === 'citation');
  if (cites.length) {
    body.push(
      '**Sources**\n\n' +
        cites.map((c) => `- [${c.title.replace(/[[\]]/g, '')}](<${c.url}>)`).join('\n'),
    );
  }
  return `## ${index}. ${head.join(' · ')}\n\n${body.join('\n\n')}`;
}

export function renderMarkdown(ctx: RenderContext): string {
  const { conv, meta } = ctx;
  const info = [
    `Exported from ${PLATFORM_LABEL[conv.platform]} · ${countsLine(conv)}`,
    [dateRange(conv), models(conv).join(', ')].filter(Boolean).join(' · '),
    conv.chat.url ? `Source: ${conv.chat.url}` : '',
    `Exported with ${APP_NAME} ${meta.appVersion} on ${displayTime(meta.exportedAt)}`,
  ].filter(Boolean);
  const out = [`# ${conv.chat.title}`, quoteLines(info.join('\n')), '---'];
  conv.messages.forEach((m, i) => out.push(messageToMd(ctx, m, i + 1)));

  const missing = conv.assets.filter((a) => !ctx.included.has(a.id));
  if (missing.length) {
    out.push(
      '---\n\n## Not included\n\n' +
        missing.map((a) => `- ${a.title ?? a.fileName} (${kindLabel(a)}): ${a.unavailableReason ?? 'Not available'}`).join('\n'),
    );
  }
  return out.join('\n\n') + '\n';
}

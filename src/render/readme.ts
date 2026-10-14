import { PLATFORM_LABEL } from '../core/model';
import { FORMATS, type ExportSettings } from '../core/settings';
import { displayTime } from '../core/util';
import { APP_NAME, countsLine, dateRange, kindLabel, type RenderContext } from './common';

export function renderReadme(ctx: RenderContext, settings: ExportSettings, baseName: string): string {
  const { conv, meta } = ctx;
  const lines = [
    `${conv.chat.title}`,
    `${'='.repeat(Math.min(60, conv.chat.title.length || 10))}`,
    '',
    `Exported from ${PLATFORM_LABEL[conv.platform]} with ${APP_NAME} ${meta.appVersion}`,
    `Exported on: ${displayTime(meta.exportedAt)}`,
    `Contents:    ${countsLine(conv)}`,
    dateRange(conv) ? `Dates:       ${dateRange(conv)}` : '',
    conv.chat.url ? `Original:    ${conv.chat.url}` : '',
    '',
    "WHAT'S INSIDE",
    '-------------',
    ...settings.formats.map((f) => {
      const fmt = FORMATS.find((x) => x.id === f)!;
      const hint: Record<string, string> = {
        pdf: 'paginated document with a cover page',
        md: 'Markdown, opens in any editor, Obsidian or Notion',
        txt: 'plain text',
        json: 'structured data for developers',
        csv: 'one row per message, opens in Excel or Sheets',
        html: 'open in a browser: images, video and artifacts play inline',
      };
      return `${baseName}.${fmt.ext}`.padEnd(28) + hint[f];
    }),
  ];
  if (ctx.included.size) {
    lines.push(
      'assets/'.padEnd(28) + 'every image, video, audio file and file from the chat',
      'assets/artifacts/'.padEnd(28) + 'each artifact as an .html you can double-click, plus its source',
    );
  }
  lines.push(
    '_archive/'.padEnd(28) + `backup used to rebuild this export (keep it)`,
    '',
    'REBUILDING',
    '----------',
    `Open the ${APP_NAME} extension → "Rebuild from an export", drop this ZIP in,`,
    'and pick new formats. Nothing is downloaded from the original chat again.',
  );

  const noted = conv.assets.filter((a) => ctx.included.has(a.id) && a.note);
  if (noted.length) {
    lines.push('', 'NOTES ON FILES', '--------------');
    for (const a of noted) lines.push(`- ${a.path}: ${a.note}`);
  }

  const missing = conv.assets.filter((a) => !ctx.included.has(a.id));
  if (missing.length) {
    lines.push('', 'NOT INCLUDED', '------------');
    for (const a of missing) lines.push(`- ${a.title ?? a.fileName} (${kindLabel(a)}): ${a.unavailableReason ?? 'Not available'}`);
  }
  return lines.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n') + '\n';
}

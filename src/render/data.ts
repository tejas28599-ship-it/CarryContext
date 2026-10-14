import { APP_NAME, resolveAssetLinks, speaker, type RenderContext } from './common';
import { markdownToPlain } from './text';

/** JSON output: the (filtered) canonical model with an export header. */
export function renderJson(ctx: RenderContext): string {
  const { conv, meta } = ctx;
  const doc = {
    exportedWith: `${APP_NAME} ${meta.appVersion}`,
    exportedAt: meta.exportedAt,
    ...conv,
    assets: conv.assets.map((a) => ({ ...a, included: ctx.included.has(a.id) })),
  };
  return JSON.stringify(doc, null, 2) + '\n';
}

const csvCell = (v: string | number | null) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV output: one row per message (PRD §6.2). UTF-8 BOM so Excel reads it correctly. */
export function renderCsv(ctx: RenderContext): string {
  const header = ['index', 'role', 'speaker', 'timestamp', 'model', 'text', 'asset_files', 'sources'];
  const rows = ctx.conv.messages.map((m, i) => {
    const text = m.blocks
      .map((b) => {
        if (b.type === 'text') return markdownToPlain(resolveAssetLinks(ctx, b.markdown));
        if (b.type === 'code') return b.code;
        return '';
      })
      .filter(Boolean)
      .join('\n\n');
    const files = m.blocks
      .filter((b) => b.type === 'asset' || b.type === 'artifact')
      .map((b) => {
        const a = ctx.asset((b as { assetId: string }).assetId);
        return a && ctx.included.has(a.id) ? a.path : '';
      })
      .filter(Boolean)
      .join('; ');
    const sources = m.blocks
      .filter((b) => b.type === 'citation')
      .map((b) => (b as { url: string }).url)
      .join('; ');
    return [i + 1, m.role, speaker(ctx, m), m.timestamp, m.model, text, files, sources];
  });
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

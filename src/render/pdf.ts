import { marked, type Token, type Tokens } from 'marked';
import type { Block, Message } from '../core/model';
import { PLATFORM_LABEL } from '../core/model';
import type { ExportSettings } from '../core/settings';
import { displayTime, firstLine, formatBytes } from '../core/util';
import {
  APP_NAME,
  assetCounts,
  assetStatusNote,
  dateRange,
  kindLabel,
  models,
  resolveAssetLinks,
  speaker,
  viewerPath,
  type RenderContext,
} from './common';

// pdfmake document nodes are plain objects; keep the typing loose here.
type Node = Record<string, unknown> | string;
type Inline = Record<string, unknown> | string;

/** Turns a doc definition into PDF bytes (pdfmake in the browser, or in Node for tests). */
export type PdfEngine = (doc: Record<string, unknown>) => Promise<Uint8Array>;

export interface PdfImage {
  dataUrl: string;
  width: number;
  height: number;
}

export interface PdfOptions {
  pageSize: ExportSettings['pageSize'];
  /** Images that can be embedded (PNG/JPEG data: URLs with pixel size), keyed by asset id. */
  images: Map<string, PdfImage>;
}

const C = {
  ink: '#1d1c1a',
  muted: '#6b6862',
  line: '#e2ded7',
  accent: '#c4552d',
  codeBg: '#f5f4f1',
  userBg: '#f3f1ec',
};

/**
 * The bundled fonts cover Latin, Greek and Cyrillic. Emoji and other symbols
 * outside the Basic Multilingual Plane would print as empty boxes, so drop them.
 */
export function pdfSafe(s: string): string {
  return s.replace(/[\u{10000}-\u{10FFFF}]/gu, '').replace(/[︎️‍-]/g, '');
}

// ---------- Markdown → pdfmake ----------

interface Mark {
  bold?: boolean;
  italics?: boolean;
  decoration?: string;
  font?: string;
  color?: string;
  link?: string;
  background?: string;
}

function inlines(tokens: Token[] | undefined, mark: Mark = {}): Inline[] {
  if (!tokens) return [];
  const out: Inline[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'text': {
        const tt = t as Tokens.Text;
        if (tt.tokens?.length) out.push(...inlines(tt.tokens, mark));
        else out.push({ text: pdfSafe(decodeEntities(tt.text)), ...mark });
        break;
      }
      case 'escape':
        out.push({ text: pdfSafe((t as Tokens.Escape).text), ...mark });
        break;
      case 'strong':
        out.push(...inlines((t as Tokens.Strong).tokens, { ...mark, bold: true }));
        break;
      case 'em':
        out.push(...inlines((t as Tokens.Em).tokens, { ...mark, italics: true }));
        break;
      case 'del':
        out.push(...inlines((t as Tokens.Del).tokens, { ...mark, decoration: 'lineThrough' }));
        break;
      case 'codespan':
        out.push({
          text: pdfSafe(decodeEntities((t as Tokens.Codespan).text)),
          ...mark,
          font: 'Mono',
          fontSize: 9,
          background: C.codeBg,
        });
        break;
      case 'link': {
        const l = t as Tokens.Link;
        const external = /^https?:/i.test(l.href);
        const children = inlines(l.tokens, {
          ...mark,
          color: C.accent,
          ...(external ? { link: l.href, decoration: 'underline' } : {}),
        });
        out.push(...children);
        if (!external && l.href && !l.href.startsWith('#')) {
          out.push({ text: ` (${l.href})`, ...mark, color: C.muted, fontSize: 9 });
        }
        break;
      }
      case 'image': {
        const im = t as Tokens.Image;
        out.push({ text: `[image: ${pdfSafe(im.text || im.href)}]`, ...mark, color: C.muted });
        break;
      }
      case 'br':
        out.push('\n');
        break;
      case 'html':
        out.push({ text: pdfSafe((t as Tokens.HTML).text), ...mark });
        break;
      default:
        if ('raw' in t && typeof t.raw === 'string') out.push({ text: pdfSafe(t.raw), ...mark });
    }
  }
  return out;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function codeBlock(code: string, language?: string): Node {
  const lines = pdfSafe(code.replace(/\t/g, '    ').replace(/\n+$/, ''));
  return {
    table: {
      widths: ['*'],
      body: [
        [
          {
            stack: [
              ...(language ? [{ text: language, fontSize: 7.5, color: C.muted, margin: [0, 0, 0, 3] }] : []),
              { text: lines, font: 'Mono', fontSize: 8.5, lineHeight: 1.25, preserveLeadingSpaces: true },
            ],
            fillColor: C.codeBg,
          },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0.5,
      vLineWidth: () => 0.5,
      hLineColor: () => C.line,
      vLineColor: () => C.line,
      paddingLeft: () => 8,
      paddingRight: () => 8,
      paddingTop: () => 6,
      paddingBottom: () => 6,
    },
    margin: [0, 4, 0, 8],
  };
}

function blocksFromTokens(tokens: Token[]): Node[] {
  const out: Node[] = [];
  for (const t of tokens) {
    switch (t.type) {
      case 'heading': {
        const h = t as Tokens.Heading;
        const size = [0, 16, 14, 12.5, 11.5, 11, 11][h.depth];
        out.push({ text: inlines(h.tokens), bold: true, fontSize: size, margin: [0, 8, 0, 4] });
        break;
      }
      case 'paragraph':
        out.push({ text: inlines((t as Tokens.Paragraph).tokens), margin: [0, 0, 0, 6] });
        break;
      case 'text': {
        const tt = t as Tokens.Text;
        out.push({ text: tt.tokens ? inlines(tt.tokens) : pdfSafe(tt.text), margin: [0, 0, 0, 4] });
        break;
      }
      case 'code': {
        const c = t as Tokens.Code;
        out.push(codeBlock(c.text, c.lang?.split(/\s+/)[0]));
        break;
      }
      case 'list': {
        const l = t as Tokens.List;
        const items = l.items.map((it) => {
          const inner = blocksFromTokens(it.tokens);
          if (it.task) {
            const box = it.checked ? '[x] ' : '[ ] ';
            if (inner.length && typeof inner[0] === 'object' && Array.isArray((inner[0] as { text?: unknown }).text)) {
              ((inner[0] as { text: Inline[] }).text).unshift(box);
            } else inner.unshift(box);
          }
          return inner.length === 1 ? inner[0] : { stack: inner };
        });
        out.push(
          l.ordered
            ? { ol: items, start: typeof l.start === 'number' ? l.start : 1, margin: [0, 0, 0, 6] }
            : { ul: items, margin: [0, 0, 0, 6] },
        );
        break;
      }
      case 'blockquote':
        out.push({
          table: { widths: ['*'], body: [[{ stack: blocksFromTokens((t as Tokens.Blockquote).tokens), color: C.muted }]] },
          layout: {
            hLineWidth: () => 0,
            vLineWidth: (i: number) => (i === 0 ? 2 : 0),
            vLineColor: () => C.line,
            paddingLeft: () => 10,
          },
          margin: [0, 2, 0, 8],
        });
        break;
      case 'table': {
        const tb = t as Tokens.Table;
        const header = tb.header.map((c) => ({ text: inlines(c.tokens), bold: true, fillColor: C.codeBg }));
        const rows = tb.rows.map((r) => r.map((c) => ({ text: inlines(c.tokens) })));
        out.push({
          table: { headerRows: 1, widths: header.map(() => '*'), body: [header, ...rows] },
          layout: {
            hLineWidth: () => 0.5,
            vLineWidth: () => 0.5,
            hLineColor: () => C.line,
            vLineColor: () => C.line,
          },
          fontSize: 9,
          margin: [0, 2, 0, 8],
        });
        break;
      }
      case 'hr':
        out.push({
          canvas: [{ type: 'line', x1: 0, y1: 0, x2: 480, y2: 0, lineWidth: 0.5, lineColor: C.line }],
          margin: [0, 6, 0, 10],
        });
        break;
      case 'html':
        out.push({ text: pdfSafe((t as Tokens.HTML).text), margin: [0, 0, 0, 6] });
        break;
      case 'space':
        break;
      default:
        if ('raw' in t && typeof t.raw === 'string' && t.raw.trim()) out.push({ text: pdfSafe(t.raw) });
    }
  }
  return out;
}

export function markdownToPdf(md: string): Node[] {
  return blocksFromTokens(marked.lexer(md, { gfm: true }));
}

// ---------- Conversation → document ----------

function card(lines: Inline[][], opts: { dashed?: boolean } = {}): Node {
  return {
    table: {
      widths: ['*'],
      body: [[{ stack: lines.map((l) => ({ text: l })), fillColor: opts.dashed ? undefined : '#faf9f7' }]],
    },
    layout: {
      hLineWidth: () => 0.6,
      vLineWidth: () => 0.6,
      hLineColor: () => C.line,
      vLineColor: () => C.line,
      hLineStyle: () => (opts.dashed ? { dash: { length: 3 } } : null),
      vLineStyle: () => (opts.dashed ? { dash: { length: 3 } } : null),
      paddingLeft: () => 10,
      paddingRight: () => 10,
      paddingTop: () => 7,
      paddingBottom: () => 7,
    },
    margin: [0, 4, 0, 8],
  };
}

function blockPdf(ctx: RenderContext, b: Block, opts: PdfOptions, contentWidth: number): Node[] {
  switch (b.type) {
    case 'text':
      return markdownToPdf(resolveAssetLinks(ctx, b.markdown));
    case 'code':
      return [codeBlock(b.code, b.language)];
    case 'thinking':
      return [
        { text: 'Thinking', bold: true, fontSize: 9, color: C.muted, margin: [0, 2, 0, 2] },
        { stack: markdownToPdf(b.markdown), color: C.muted, fontSize: 9.5, margin: [8, 0, 0, 6] },
      ];
    case 'tool':
      return [
        { text: `Tool: ${b.name}`, bold: true, fontSize: 9, color: C.muted, margin: [0, 2, 0, 2] },
        ...(b.input ? [codeBlock(b.input)] : []),
        ...(b.output ? [{ text: 'Output', fontSize: 8, color: C.muted }, codeBlock(b.output.slice(0, 4000))] : []),
      ];
    case 'citation':
      return [];
    case 'asset': {
      const a = ctx.asset(b.assetId);
      if (!a) return [];
      const name = pdfSafe(a.title ?? a.fileName);
      const note = assetStatusNote(ctx, a);
      if (note) return [card([[{ text: `${kindLabel(a)} unavailable: `, bold: true }, name], [{ text: note, color: C.muted, fontSize: 9 }]], { dashed: true })];
      const img = a.kind === 'image' ? opts.images.get(a.id) : undefined;
      if (img) {
        // Never enlarge small images; shrink large ones to the page (96 dpi → points).
        const scale = Math.min(1, contentWidth / (img.width * 0.75), 360 / (img.height * 0.75));
        const width = Math.max(1, img.width * 0.75 * scale);
        return [
          { image: img.dataUrl, width, margin: [0, 4, 0, 2] },
          { text: a.path, fontSize: 8, color: C.muted, margin: [0, 0, 0, a.note ? 2 : 8] },
          ...(a.note ? [{ text: `Note: ${pdfSafe(a.note)}`, fontSize: 8.5, italics: true, color: C.muted, margin: [0, 0, 0, 8] }] : []),
        ];
      }
      const label = a.kind === 'video' ? 'Video' : a.kind === 'audio' ? 'Audio' : kindLabel(a);
      const lines: Inline[][] = [[{ text: `${label}: `, bold: true }, name], [{ text: a.path, font: 'Mono', fontSize: 8, color: C.muted }]];
      if (a.note) lines.push([{ text: `Note: ${pdfSafe(a.note)}`, fontSize: 8.5, italics: true, color: C.muted }]);
      return [card(lines)];
    }
    case 'artifact': {
      const a = ctx.asset(b.assetId);
      if (!a) return [];
      const note = assetStatusNote(ctx, a);
      if (note) return [card([[{ text: 'Artifact unavailable: ', bold: true }, pdfSafe(b.title)], [{ text: note, color: C.muted, fontSize: 9 }]], { dashed: true })];
      const lines: Inline[][] = [
        [{ text: 'ARTIFACT  ', color: C.accent, bold: true, fontSize: 8 }, { text: pdfSafe(b.title), bold: true }, { text: `  ${kindLabel(a)}`, color: C.muted, fontSize: 9 }],
        [{ text: 'Open: ', color: C.muted, fontSize: 9 }, { text: viewerPath(a), font: 'Mono', fontSize: 8 }],
      ];
      return [card(lines)];
    }
  }
}

function messagePdf(ctx: RenderContext, m: Message, i: number, opts: PdfOptions, contentWidth: number): Node[] {
  const metaBits = [speaker(ctx, m), m.role === 'assistant' ? m.model : null, displayTime(m.timestamp)].filter(Boolean) as string[];
  const body: Node[] = m.blocks.flatMap((b) => blockPdf(ctx, b, opts, contentWidth));
  const cites = m.blocks.filter((b): b is Extract<Block, { type: 'citation' }> => b.type === 'citation');
  if (cites.length) {
    body.push({ text: 'Sources', bold: true, fontSize: 9, color: C.muted, margin: [0, 4, 0, 2] });
    body.push({
      ol: cites.map((c) => ({ text: pdfSafe(c.title || c.url), link: /^https?:/i.test(c.url) ? c.url : undefined, color: C.accent, fontSize: 9 })),
      margin: [0, 0, 0, 6],
    });
  }

  if (m.role === 'user') {
    const textBlock = m.blocks.find((b) => b.type === 'text') as { markdown: string } | undefined;
    const title = pdfSafe(firstLine(textBlock?.markdown ?? '', 90)) || 'Message';
    return [
      { text: `${i}. ${title}`, tocItem: true, bold: true, fontSize: 12.5, color: C.ink, margin: [0, 14, 0, 1], headlineLevel: 1 },
      { text: metaBits.join(' · '), fontSize: 8.5, color: C.muted, margin: [0, 0, 0, 5] },
      {
        table: { widths: ['*'], body: [[{ stack: body, fillColor: C.userBg }]] },
        layout: {
          hLineWidth: () => 0,
          vLineWidth: () => 0,
          paddingLeft: () => 10,
          paddingRight: () => 10,
          paddingTop: () => 8,
          paddingBottom: () => 4,
        },
        margin: [0, 0, 0, 6],
      },
    ];
  }
  return [
    { text: `${i}. ${metaBits.join(' · ')}`, bold: true, fontSize: 10, color: C.accent, margin: [0, 10, 0, 4], headlineLevel: 1 },
    ...body,
  ];
}

function coverPage(ctx: RenderContext, contentWidth: number): Node[] {
  const { conv, meta } = ctx;
  const c = assetCounts(conv);
  const rows: [string, string][] = [
    ['Platform', PLATFORM_LABEL[conv.platform]],
    ['Model', models(conv).join(', ') || '—'],
    ['Dates', dateRange(conv) || '—'],
    ['Messages', String(conv.messages.length)],
    ['Images', String(c.images)],
    ['Videos', String(c.videos)],
    ['Audio', String(c.audio)],
    ['Artifacts', String(c.artifacts)],
    ['Files', String(c.files)],
    ...(conv.chat.project ? ([['Project', conv.chat.project.name]] as [string, string][]) : []),
    ['Exported', displayTime(meta.exportedAt)],
  ];
  return [
    { text: APP_NAME.toUpperCase(), fontSize: 9, bold: true, color: C.accent, characterSpacing: 1.5, margin: [0, 120, 0, 18] },
    { text: pdfSafe(conv.chat.title), fontSize: 26, bold: true, lineHeight: 1.15, color: C.ink, margin: [0, 0, 0, 10] },
    { text: `A conversation from ${PLATFORM_LABEL[conv.platform]}`, fontSize: 12, color: C.muted, margin: [0, 0, 0, 28] },
    { canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentWidth, y2: 0, lineWidth: 0.8, lineColor: C.line }], margin: [0, 0, 0, 14] },
    {
      table: {
        widths: [90, '*'],
        body: rows.map(([k, v]) => [
          { text: k, color: C.muted, fontSize: 10 },
          { text: pdfSafe(v), fontSize: 10 },
        ]),
      },
      layout: 'noBorders',
    },
    ...(conv.chat.url
      ? [{ text: [{ text: 'Original chat: ', color: C.muted, fontSize: 9 }, { text: conv.chat.url, link: conv.chat.url, color: C.accent, fontSize: 9 }], margin: [0, 14, 0, 0] }]
      : []),
  ];
}

function appendix(ctx: RenderContext): Node[] {
  const assets = ctx.conv.assets;
  if (!assets.length) return [];
  const body = [
    ['File', 'Type', 'From', 'Size', 'Status'].map((h) => ({ text: h, bold: true, fillColor: C.codeBg })),
    ...assets.map((a) => {
      const inc = ctx.included.has(a.id);
      return [
        { text: inc ? (a.kind === 'artifact' ? viewerPath(a) : a.path) : pdfSafe(a.title ?? a.fileName), font: inc ? 'Mono' : undefined, fontSize: 7.5 },
        kindLabel(a),
        a.origin === 'user' ? 'You' : 'AI',
        a.bytes ? formatBytes(a.bytes) : '',
        inc ? (a.note ? { text: `Included. ${pdfSafe(a.note)}`, fontSize: 7.5 } : 'Included') : { text: a.unavailableReason ?? 'Not available', color: C.accent },
      ];
    }),
  ];
  return [
    { text: 'Appendix: assets', fontSize: 16, bold: true, pageBreak: 'before', margin: [0, 0, 0, 10] },
    {
      table: { headerRows: 1, widths: ['*', 70, 30, 50, 90], body },
      layout: { hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => C.line },
      fontSize: 8.5,
    },
  ];
}

export function buildPdfDoc(ctx: RenderContext, opts: PdfOptions): Record<string, unknown> {
  const pageWidth = opts.pageSize === 'LETTER' ? 612 : 595.28;
  const margins: [number, number, number, number] = [56, 60, 56, 56];
  const contentWidth = pageWidth - margins[0] - margins[2];
  const title = pdfSafe(ctx.conv.chat.title);
  const messages = ctx.conv.messages;
  const userCount = messages.filter((m) => m.role === 'user').length;

  const content: Node[] = [...coverPage(ctx, contentWidth)];
  if (messages.length > 10 && userCount > 1) {
    content.push({
      toc: { title: { text: 'Contents', fontSize: 16, bold: true, margin: [0, 0, 0, 12] }, textStyle: { fontSize: 9.5 }, numberStyle: { fontSize: 9.5, color: C.muted } },
      pageBreak: 'before',
    });
  }
  content.push({ text: '', pageBreak: 'after' });
  messages.forEach((m, i) => content.push(...messagePdf(ctx, m, i + 1, opts, contentWidth)));
  content.push(...appendix(ctx));

  return {
    pageSize: opts.pageSize,
    pageMargins: margins,
    info: { title, creator: `${APP_NAME} ${ctx.meta.appVersion}`, producer: APP_NAME },
    defaultStyle: { font: 'Roboto', fontSize: 10.5, lineHeight: 1.3, color: C.ink },
    header: (page: number) =>
      page === 1 ? null : { text: title, fontSize: 8, color: C.muted, margin: [margins[0], 28, margins[2], 0], noWrap: true },
    footer: (page: number, pages: number) =>
      page === 1
        ? { text: `Exported with ${APP_NAME}`, fontSize: 8, color: C.muted, alignment: 'center', margin: [0, 20, 0, 0] }
        : { text: `Page ${page} of ${pages}`, fontSize: 8, color: C.muted, alignment: 'right', margin: [0, 20, margins[2], 0] },
    // Keep a speaker heading with the content under it.
    pageBreakBefore: (node: { headlineLevel?: number }, nodes: { getFollowingNodesOnPage(): unknown[] }) =>
      node.headlineLevel === 1 && nodes.getFollowingNodesOnPage().length === 0,
    content,
  };
}

export async function renderPdf(ctx: RenderContext, opts: PdfOptions, engine: PdfEngine): Promise<Uint8Array> {
  return engine(buildPdfDoc(ctx, opts));
}

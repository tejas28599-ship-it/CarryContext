import type { Block, Message } from '../core/model';
import { PLATFORM_LABEL } from '../core/model';
import { displayTime, escapeHtml } from '../core/util';
import {
  APP_NAME,
  assetSize,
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
import { HL_VARS_DARK, HL_VARS_LIGHT, HLJS_CSS, highlight, markdownToHtml, safeHref } from './mdhtml';

const e = escapeHtml;

function assetHtml(ctx: RenderContext, b: Extract<Block, { type: 'asset' }>): string {
  const a = ctx.asset(b.assetId);
  if (!a) return '';
  const name = a.title ?? a.fileName;
  const note = assetStatusNote(ctx, a);
  if (note) {
    return `<div class="card missing"><strong>${e(kindLabel(a))} unavailable:</strong> ${e(name)}<br><span>${e(note)}</span></div>`;
  }
  const href = e(a.path);
  const noteHtml = a.note ? `<div class="note">${e(a.note)}</div>` : '';
  switch (a.kind) {
    case 'image':
      return `<figure class="media"><a href="${href}" target="_blank"><img src="${href}" alt="${e(name)}" loading="lazy"></a><figcaption>${e(a.fileName)}</figcaption>${noteHtml}</figure>`;
    case 'video':
      return `<figure class="media"><video controls preload="metadata" src="${href}"></video><figcaption>${e(a.fileName)}</figcaption></figure>`;
    case 'audio':
      return `<figure class="media"><audio controls preload="metadata" src="${href}"></audio><figcaption>${e(a.fileName)}</figcaption></figure>`;
    default:
      return `<a class="card file" href="${href}" download><span class="icon">⬇</span><span><strong>${e(name)}</strong><br><span class="muted">${e([a.fileName !== name ? a.fileName : '', kindLabel(a), assetSize(a)].filter(Boolean).join(' · '))}</span>${noteHtml}</span></a>`;
  }
}

function artifactHtml(ctx: RenderContext, b: Extract<Block, { type: 'artifact' }>): string {
  const a = ctx.asset(b.assetId);
  if (!a) return '';
  const note = assetStatusNote(ctx, a);
  if (note) {
    return `<div class="card missing"><strong>Artifact unavailable:</strong> ${e(b.title)}<br><span>${e(note)}</span></div>`;
  }
  const viewer = e(viewerPath(a));
  const source = viewer === e(a.path) ? '' : ` · <a href="${e(a.path)}" target="_blank">Source</a>`;
  return `<div class="card artifact">
  <div class="artifact-head"><span class="badge">Artifact</span><strong>${e(b.title)}</strong><span class="muted">${e(kindLabel(a))}</span></div>
  <div class="artifact-links"><a href="${viewer}" target="_blank">Open in new tab</a>${source}</div>
  <details><summary>Preview here</summary><iframe src="${viewer}" sandbox="allow-scripts allow-popups" loading="lazy" title="${e(b.title)}"></iframe></details>
</div>`;
}

function blockHtml(ctx: RenderContext, b: Block): string {
  switch (b.type) {
    case 'text':
      return `<div class="md">${markdownToHtml(resolveAssetLinks(ctx, b.markdown))}</div>`;
    case 'code':
      return `<pre class="code">${b.language ? `<span class="lang">${e(b.language)}</span>` : ''}<code class="hljs">${highlight(b.code, b.language)}</code></pre>`;
    case 'thinking':
      return `<details class="thinking"><summary>Thinking</summary><div class="md">${markdownToHtml(resolveAssetLinks(ctx, b.markdown))}</div></details>`;
    case 'tool':
      return `<details class="tool"><summary>Tool · ${e(b.name)}</summary>${
        b.input ? `<pre class="code"><code>${e(b.input)}</code></pre>` : ''
      }${b.output ? `<div class="muted small">Output</div><pre class="code"><code>${e(b.output)}</code></pre>` : ''}</details>`;
    case 'citation':
      return '';
    case 'asset':
      return assetHtml(ctx, b);
    case 'artifact':
      return artifactHtml(ctx, b);
  }
}

function messageHtml(ctx: RenderContext, m: Message, i: number): string {
  const meta = [m.role === 'assistant' ? m.model : null, displayTime(m.timestamp)].filter(Boolean);
  const cites = m.blocks.filter((b): b is Extract<Block, { type: 'citation' }> => b.type === 'citation');
  const sources = cites.length
    ? `<div class="sources"><div class="muted small">Sources</div><ol>${cites
        .map((c) => {
          const href = safeHref(c.url);
          return `<li>${href ? `<a href="${e(href)}" target="_blank" rel="noopener noreferrer">${e(c.title || c.url)}</a>` : e(c.title)}</li>`;
        })
        .join('')}</ol></div>`
    : '';
  return `<section class="msg ${m.role}" id="m${i}">
  <header><span class="who">${e(speaker(ctx, m))}</span><span class="muted">${e(meta.join(' · '))}</span><a class="num" href="#m${i}">#${i}</a></header>
  <div class="body">${m.blocks.map((b) => blockHtml(ctx, b)).join('\n')}${sources}</div>
</section>`;
}

export function renderHtml(ctx: RenderContext): string {
  const { conv, meta } = ctx;
  const missing = conv.assets.filter((a) => !ctx.included.has(a.id));
  const sub = [PLATFORM_LABEL[conv.platform], dateRange(conv), models(conv).join(', ')].filter(Boolean);
  const source = conv.chat.url && safeHref(conv.chat.url)
    ? `<a href="${e(conv.chat.url)}" target="_blank" rel="noopener noreferrer">Original chat</a>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data: blob:; media-src *; style-src 'unsafe-inline'; frame-src *">
<meta name="generator" content="${APP_NAME} ${e(meta.appVersion)}">
<title>${e(conv.chat.title)}</title>
<style>
:root{--bg:#fbfaf8;--surface:#ffffff;--ink:#1d1c1a;--muted:#6b6862;--line:#e7e4de;--user:#f1efe9;--accent:#c4552d;--code-bg:#f6f8fa;${HL_VARS_LIGHT}color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#171614;--surface:#1f1e1c;--ink:#ecebe8;--muted:#a3a09a;--line:#34322e;--user:#2a2926;--accent:#e8825c;--code-bg:#0d1117;${HL_VARS_DARK}color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:820px;margin:0 auto;padding:40px 16px 80px}
a{color:var(--accent)}
.top{border-bottom:1px solid var(--line);padding-bottom:24px;margin-bottom:8px}
.top h1{font-size:28px;line-height:1.25;margin:0 0 8px;letter-spacing:-.01em}
.muted{color:var(--muted)}.small{font-size:13px}
.msg{padding:20px 0;border-bottom:1px solid var(--line)}
.msg header{display:flex;gap:10px;align-items:baseline;font-size:13px;margin-bottom:6px}
.msg .who{font-weight:650;font-size:14px}
.msg .num{margin-left:auto;color:var(--muted);text-decoration:none}
.msg.user .body{background:var(--user);border-radius:14px;padding:4px 18px}
.md>:first-child{margin-top:12px}.md>:last-child{margin-bottom:12px}
.md table{border-collapse:collapse;display:block;overflow-x:auto;margin:12px 0}
.md th,.md td{border:1px solid var(--line);padding:6px 10px;text-align:left}
.md blockquote{margin:12px 0;padding-left:14px;border-left:3px solid var(--line);color:var(--muted)}
.md img{max-width:100%;border-radius:8px}
code{font:13.5px/1.55 ui-monospace,"SF Mono",Menlo,Consolas,monospace}
:not(pre)>code{background:var(--code-bg);padding:.1em .35em;border-radius:5px}
pre.code{position:relative;background:var(--code-bg);border:1px solid var(--line);border-radius:10px;padding:14px 16px;overflow-x:auto;margin:12px 0}
pre.code .lang{position:absolute;top:6px;right:10px;font:12px ui-sans-serif,system-ui;color:var(--muted)}
.media{margin:12px 0}.media img,.media video{max-width:100%;border-radius:10px;border:1px solid var(--line);display:block}
.media audio{width:100%}
figcaption{font-size:12px;color:var(--muted);margin-top:4px}
.card{display:flex;gap:12px;align-items:center;border:1px solid var(--line);background:var(--surface);border-radius:12px;padding:12px 14px;margin:12px 0;color:inherit;text-decoration:none}
.card.missing{display:block;border-style:dashed;color:var(--muted)}
.card .icon{font-size:20px}
.artifact{display:block}
.artifact-head{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.badge{font-size:11px;text-transform:uppercase;letter-spacing:.06em;background:var(--accent);color:#fff;border-radius:6px;padding:2px 7px}
.artifact-links{font-size:14px;margin:6px 0}
.artifact iframe{width:100%;height:480px;border:1px solid var(--line);border-radius:8px;background:#fff;margin-top:8px}
details summary{cursor:pointer;color:var(--muted);font-size:14px}
details.thinking,details.tool{margin:12px 0;padding:8px 12px;border-left:3px solid var(--line)}
.sources ol{margin:4px 0 12px;padding-left:22px;font-size:14px}
.missing-list li{color:var(--muted)}
.note{font-size:13px;color:var(--muted);background:var(--user);border-radius:8px;padding:4px 8px;margin-top:6px}
footer{margin-top:32px;font-size:13px;color:var(--muted)}
${HLJS_CSS}
@media print{details{display:block}.artifact iframe{display:none}}
</style>
</head>
<body>
<main>
<div class="top">
  <h1>${e(conv.chat.title)}</h1>
  <div class="muted">${e(sub.join(' · '))}</div>
  <div class="muted small">${e(countsLine(conv))}${source ? ` · ${source}` : ''}</div>
</div>
${conv.messages.map((m, i) => messageHtml(ctx, m, i + 1)).join('\n')}
${
  missing.length
    ? `<section class="msg"><header><span class="who">Not included</span></header><ul class="missing-list">${missing
        .map((a) => `<li>${e(a.title ?? a.fileName)} (${e(kindLabel(a))}): ${e(a.unavailableReason ?? 'Not available')}</li>`)
        .join('')}</ul></section>`
    : ''
}
<footer>Exported with ${APP_NAME} ${e(meta.appVersion)} on ${e(displayTime(meta.exportedAt))}</footer>
</main>
</body>
</html>
`;
}

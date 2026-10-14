import hljs from 'highlight.js/lib/common';
import { Marked, type Tokens } from 'marked';
import { escapeHtml } from '../core/util';

/** Only allow link targets that are safe in an offline file. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^(https?:|mailto:)/i.test(h)) return h;
  if (/^[a-z][a-z0-9+.-]*:/i.test(h)) return null; // javascript:, data:, sandbox:, …
  return h; // relative path (e.g. assets/…) or #anchor
}

export function highlight(code: string, lang: string): string {
  const language = lang && hljs.getLanguage(lang) ? lang : null;
  try {
    return language
      ? hljs.highlight(code, { language, ignoreIllegals: true }).value
      : escapeHtml(code);
  } catch {
    return escapeHtml(code);
  }
}

/**
 * Markdown → HTML for chat content. Raw HTML in a chat is shown as text, never
 * executed, and unsafe links are dropped.
 */
const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html({ text }: Tokens.HTML | Tokens.Tag) {
      return escapeHtml(text);
    },
    code({ text, lang }: Tokens.Code) {
      const language = (lang ?? '').trim().split(/\s+/)[0];
      const label = language ? `<span class="lang">${escapeHtml(language)}</span>` : '';
      return `<pre class="code">${label}<code class="hljs">${highlight(text, language)}</code></pre>\n`;
    },
    link({ href, title, tokens }: Tokens.Link) {
      const inner = this.parser.parseInline(tokens);
      const safe = safeHref(href);
      if (!safe) return inner;
      const t = title ? ` title="${escapeHtml(title)}"` : '';
      const ext = /^https?:/i.test(safe) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${escapeHtml(safe)}"${t}${ext}>${inner}</a>`;
    },
    image({ href, text }: Tokens.Image) {
      const safe = safeHref(href);
      if (!safe) return escapeHtml(text);
      return `<img src="${escapeHtml(safe)}" alt="${escapeHtml(text)}" loading="lazy">`;
    },
  },
});

export function markdownToHtml(md: string): string {
  return marked.parse(md, { async: false }) as string;
}

export const HLJS_CSS = `
.hljs{color:var(--code-fg)}
.hljs-comment,.hljs-quote{color:var(--hl-comment);font-style:italic}
.hljs-keyword,.hljs-selector-tag,.hljs-literal,.hljs-built_in{color:var(--hl-keyword)}
.hljs-string,.hljs-regexp,.hljs-addition,.hljs-attribute{color:var(--hl-string)}
.hljs-number,.hljs-symbol,.hljs-bullet,.hljs-variable,.hljs-template-variable{color:var(--hl-number)}
.hljs-title,.hljs-section,.hljs-name,.hljs-selector-id,.hljs-selector-class{color:var(--hl-title)}
.hljs-type,.hljs-class,.hljs-params,.hljs-meta{color:var(--hl-type)}
.hljs-deletion{color:var(--hl-deletion)}
.hljs-emphasis{font-style:italic}.hljs-strong{font-weight:700}
`;

export const HL_VARS_LIGHT = `--code-fg:#24292f;--hl-comment:#6e7781;--hl-keyword:#cf222e;--hl-string:#0a3069;--hl-number:#0550ae;--hl-title:#8250df;--hl-type:#953800;--hl-deletion:#82071e;`;
export const HL_VARS_DARK = `--code-fg:#e6edf3;--hl-comment:#8b949e;--hl-keyword:#ff7b72;--hl-string:#a5d6ff;--hl-number:#79c0ff;--hl-title:#d2a8ff;--hl-type:#ffa657;--hl-deletion:#ffdcd7;`;

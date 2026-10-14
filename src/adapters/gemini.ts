import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { AssetRegistry } from '../core/assets';
import { SCHEMA_VERSION, type Message } from '../core/model';
import { firstLine } from '../core/util';
import { fetchBytes, sleep } from './net';
import { AdapterError, type Adapter, type AssetLoader, type Capture } from './types';

// Gemini has no stable JSON endpoint we can rely on, so this adapter reads the
// rendered conversation (the DOM). Selectors are grouped here so they're easy
// to update when Gemini changes its markup.
export const SEL = {
  turn: 'user-query, model-response',
  userText: '.query-text-line, .query-text p, .query-text',
  userFile: '.file-preview-container, user-query-file-preview, [data-test-id="uploaded-file"]',
  fileName: '[data-test-id="file-name"], .file-name, .name',
  responseBody: 'message-content .markdown, message-content',
  thoughts: 'model-thoughts .thoughts-content, model-thoughts [data-test-id="thoughts-content"]',
  generatedImage: 'generated-image img, single-image img, .attachment-container img',
  canvasChip: 'immersive-entry-chip, [data-test-id="immersive-entry-chip"]',
  canvasTitle: '[data-test-id="artifact-text"], .title-text, .immersive-title',
  sourceLinks: 'sources-list a[href], .sources-list a[href], source-footnote a[href]',
  noise: 'button, mat-icon, .code-block-decoration button, source-footnote, sources-carousel-inline, sup.superscript, .export-sheets-button, response-element-actions',
  scroller: 'infinite-scroller, .chat-history-scroll-container, [data-test-id="chat-history-container"]',
  title: '.conversation.selected .conversation-title, [data-test-id="conversation"].selected .conversation-title, .selected [data-test-id="conversation-title"]',
  model: '[data-test-id="bard-mode-menu-button"], bard-mode-switcher button',
};

export interface GeminiEnv {
  url(src: string): AssetLoader;
}

function turndown(): TurndownService {
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  td.use(gfm);
  return td;
}

const isIcon = (img: HTMLImageElement) =>
  !!img.closest('[class*="avatar"], [class*="profile"], [class*="icon"], button') ||
  (img.width > 0 && img.width < 32);

function textOf(el: Element | null): string {
  if (!el) return '';
  const h = el as HTMLElement;
  return (typeof h.innerText === 'string' && h.innerText ? h.innerText : el.textContent ?? '').trim();
}

export function parseGeminiDom(
  root: ParentNode,
  env: GeminiEnv,
  info: { chatId: string; title: string | null; model: string | null; url: string },
): Omit<Capture, 'raw'> {
  const reg = new AssetRegistry();
  const loaders = new Map<string, AssetLoader>();
  const messages: Message[] = [];
  const td = turndown();
  const seenSrc = new Set<string>();

  const addMedia = (msg: Message, kind: 'image' | 'video' | 'audio', src: string | null, origin: 'user' | 'ai') => {
    if (!src || seenSrc.has(`${msg.id}|${src}`)) return;
    seenSrc.add(`${msg.id}|${src}`);
    const mime = kind === 'image' ? 'image/png' : kind === 'video' ? 'video/mp4' : 'audio/mpeg';
    const a = reg.add({ kind, origin, mime });
    loaders.set(a.id, env.url(src));
    msg.blocks.push({ type: 'asset', assetId: a.id });
  };

  const turns = Array.from(root.querySelectorAll(SEL.turn));
  turns.forEach((el, i) => {
    const isUser = el.tagName.toLowerCase() === 'user-query';
    const msg: Message = {
      id: `${isUser ? 'u' : 'm'}${i + 1}`,
      role: isUser ? 'user' : 'assistant',
      timestamp: null,
      model: isUser ? null : info.model,
      blocks: [],
    };

    if (isUser) {
      const lines = Array.from(el.querySelectorAll('.query-text-line'));
      const text = lines.length ? lines.map((l) => textOf(l)).join('\n') : textOf(el.querySelector(SEL.userText));
      if (text) msg.blocks.push({ type: 'text', markdown: text });
      for (const img of Array.from(el.querySelectorAll('img')) as HTMLImageElement[]) {
        if (!isIcon(img)) addMedia(msg, 'image', img.getAttribute('src'), 'user');
      }
      for (const f of Array.from(el.querySelectorAll(SEL.userFile))) {
        if (f.querySelector('img')) continue;
        const name = textOf(f.querySelector(SEL.fileName)) || textOf(f) || 'file';
        const link = f.querySelector('a[href]')?.getAttribute('href');
        const a = reg.add({ kind: 'file', origin: 'user', name, title: name });
        if (link) loaders.set(a.id, env.url(link));
        else {
          a.status = 'unavailable';
          a.unavailableReason = "Gemini doesn't offer a download for uploaded documents";
        }
        msg.blocks.push({ type: 'asset', assetId: a.id });
      }
    } else {
      const thoughts = textOf(el.querySelector(SEL.thoughts));
      if (thoughts) msg.blocks.push({ type: 'thinking', markdown: thoughts });

      const body = el.querySelector(SEL.responseBody);
      if (body) {
        const clone = body.cloneNode(true) as Element;
        const media: { kind: 'image' | 'video' | 'audio'; src: string | null }[] = [];
        clone.querySelectorAll('img').forEach((img) => {
          if (!isIcon(img as HTMLImageElement)) media.push({ kind: 'image', src: img.getAttribute('src') });
          img.remove();
        });
        clone.querySelectorAll('video').forEach((v) => {
          media.push({ kind: 'video', src: v.getAttribute('src') ?? v.querySelector('source')?.getAttribute('src') ?? null });
          v.remove();
        });
        clone.querySelectorAll('audio').forEach((v) => {
          media.push({ kind: 'audio', src: v.getAttribute('src') ?? v.querySelector('source')?.getAttribute('src') ?? null });
          v.remove();
        });
        // Code blocks: carry the language label onto <code> so Markdown keeps it.
        clone.querySelectorAll('code-block, .code-block').forEach((cb) => {
          const label = cb.querySelector('.code-block-decoration span') ?? cb.querySelector('.code-block-decoration');
          const lang = textOf(label).split(/\s/)[0]?.toLowerCase();
          const code = cb.querySelector('code');
          if (code && lang) code.classList.add(`language-${lang}`);
          cb.querySelector('.code-block-decoration')?.remove();
        });
        clone.querySelectorAll(SEL.noise).forEach((n) => n.remove());
        const md = td.turndown(clone as HTMLElement).trim();
        if (md) msg.blocks.push({ type: 'text', markdown: md });
        for (const m of media) addMedia(msg, m.kind, m.src, 'ai');
      }

      for (const img of Array.from(el.querySelectorAll(SEL.generatedImage)) as HTMLImageElement[]) {
        if (!body?.contains(img) && !isIcon(img)) addMedia(msg, 'image', img.getAttribute('src'), 'ai');
      }
      for (const v of Array.from(el.querySelectorAll('video'))) {
        if (!body?.contains(v)) addMedia(msg, 'video', v.getAttribute('src') ?? v.querySelector('source')?.getAttribute('src') ?? null, 'ai');
      }

      for (const chip of Array.from(el.querySelectorAll(SEL.canvasChip))) {
        const title = textOf(chip.querySelector(SEL.canvasTitle)) || firstLine(textOf(chip), 60) || 'Canvas';
        const a = reg.add({ kind: 'artifact', origin: 'ai', title, artifact: { kind: 'markdown', language: null } });
        a.status = 'unavailable';
        a.unavailableReason = "Gemini Canvas content isn't part of the chat page yet; open the canvas to copy it";
        msg.blocks.push({ type: 'artifact', assetId: a.id, title, kind: 'markdown' });
      }

      const seen = new Set<string>();
      for (const link of Array.from(el.querySelectorAll(SEL.sourceLinks))) {
        const href = link.getAttribute('href') ?? '';
        if (!/^https?:/i.test(href) || seen.has(href)) continue;
        seen.add(href);
        msg.blocks.push({ type: 'citation', title: textOf(link) || href, url: href });
      }
    }
    if (msg.blocks.length) messages.push(msg);
  });

  const firstUser = messages.find((m) => m.role === 'user')?.blocks.find((b) => b.type === 'text');
  const title = info.title || (firstUser && firstUser.type === 'text' ? firstLine(firstUser.markdown, 70) : '') || 'Gemini chat';

  return {
    conversation: {
      schemaVersion: SCHEMA_VERSION,
      platform: 'gemini',
      chat: { id: info.chatId, title, url: info.url, createdAt: null, updatedAt: null, project: null },
      messages,
      assets: reg.assets,
    },
    loaders,
  };
}

/** Gemini loads older turns as you scroll up. Scroll until nothing new appears. */
async function loadWholeConversation(onProgress?: (msg: string) => void) {
  const scroller = document.querySelector(SEL.scroller) as HTMLElement | null;
  if (!scroller) return;
  let last = -1;
  let stable = 0;
  for (let i = 0; i < 80 && stable < 3; i++) {
    scroller.scrollTop = 0;
    await sleep(700);
    const n = document.querySelectorAll(SEL.turn).length;
    onProgress?.(`Loading full conversation… ${n} messages`);
    stable = n === last ? stable + 1 : 0;
    last = n;
  }
}

export const gemini: Adapter = {
  platform: 'gemini',
  chatId(url) {
    return url.pathname.match(/\/(?:app|gem\/[^/]+)\/([0-9a-z_-]{8,})/i)?.[1] ?? null;
  },
  async capture(url, onProgress) {
    const id = this.chatId(url);
    if (!id) throw new AdapterError('Open a chat first', 'CarryContext exports the chat that is open in this tab.');
    await loadWholeConversation(onProgress);
    const turns = document.querySelectorAll(SEL.turn);
    if (!turns.length) {
      throw new AdapterError("Couldn't read this Gemini chat", 'Gemini may have changed its page. Please report this so we can fix it.');
    }
    const model = textOf(document.querySelector(SEL.model)) || null;
    const parsed = parseGeminiDom(
      document,
      { url: (src) => () => fetchBytes(src) },
      { chatId: id, title: textOf(document.querySelector(SEL.title)) || null, model, url: url.href.split('?')[0] },
    );
    const container = turns[0].closest(SEL.scroller) ?? turns[0].parentElement;
    return { ...parsed, raw: { 'gemini-page.html': container?.outerHTML ?? '' } };
  },
};

import { base64ToBytes } from '../core/util';
import type { AssetLoader, Loaded } from './types';

export class HttpError extends Error {
  constructor(readonly status: number, url: string) {
    super(`HTTP ${status} for ${new URL(url, location.href).pathname}`);
  }
}

export interface BackgroundFetchRequest {
  type: 'cc-fetch';
  url: string;
  headers?: Record<string, string>;
}

export type BackgroundFetchResponse =
  | { ok: true; mime: string; base64: string }
  | { ok: false; status: number; error: string };

export async function fetchJson<T = unknown>(url: string, headers: Record<string, string> = {}): Promise<{ json: T; text: string }> {
  const r = await fetch(url, { credentials: 'include', headers: { accept: 'application/json', ...headers } });
  if (!r.ok) throw new HttpError(r.status, url);
  const text = await r.text();
  return { json: JSON.parse(text) as T, text };
}

/**
 * Fetch file bytes from the page first (keeps the user's sign-in cookies). If the
 * browser blocks it (cross-origin file hosts), ask the extension's background
 * worker, which is allowed to fetch the platform's file domains.
 */
export async function fetchBytes(url: string, headers: Record<string, string> = {}): Promise<Loaded> {
  const absolute = new URL(url, location.href).href;
  try {
    const r = await fetch(absolute, { credentials: 'include', headers });
    if (r.ok) {
      return { data: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get('content-type') ?? undefined };
    }
    if (new URL(absolute).origin === location.origin) throw new HttpError(r.status, absolute);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    // TypeError: blocked by CORS. Fall through to the background worker.
  }
  const res = (await chrome.runtime.sendMessage({ type: 'cc-fetch', url: absolute, headers } satisfies BackgroundFetchRequest)) as
    | BackgroundFetchResponse
    | undefined;
  if (!res) throw new Error('The extension background worker did not respond');
  if (!res.ok) throw new Error(res.error || `HTTP ${res.status}`);
  return { data: base64ToBytes(res.base64), mime: res.mime || undefined };
}

export const textLoader = (text: string, mime = 'text/plain') => async (): Promise<Loaded> => ({
  data: new TextEncoder().encode(text),
  mime,
});

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One way to get a file: a URL to download, or text we already have. */
export type Attempt =
  | { href: string; note?: string; /** Reject HTML/JSON replies (error pages) for binary files. */ strict?: boolean }
  | { text: string; mime?: string; rename?: string; note?: string };

/**
 * Try each source in order and use the first that works, e.g. the original
 * upload, then a preview, then the extracted text (with a note saying so).
 */
export function tryInOrder(attempts: Attempt[], fetcher: (href: string) => Promise<Loaded>): AssetLoader {
  return async () => {
    let lastErr: unknown = new Error('No source available');
    for (const a of attempts) {
      try {
        if ('text' in a) {
          return { data: new TextEncoder().encode(a.text), mime: a.mime ?? 'text/plain', rename: a.rename, note: a.note };
        }
        const r = await fetcher(a.href);
        if (a.strict && /^(text\/html|application\/json)/i.test(r.mime ?? '')) throw new Error('Got a web page instead of the file');
        return { ...r, ...(a.note ? { note: a.note } : {}) };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  };
}

import type { BackgroundFetchRequest, BackgroundFetchResponse } from './adapters/net';
import { bytesToBase64 } from './core/util';

// Hosts the content script may ask us to fetch from (the platforms' file servers).
const ALLOWED_HOSTS = [
  /(^|\.)chatgpt\.com$/,
  /(^|\.)openai\.com$/,
  /(^|\.)oaiusercontent\.com$/,
  /(^|\.)oaistatic\.com$/,
  /(^|\.)claude\.ai$/,
  /(^|\.)anthropic\.com$/,
  /(^|\.)gemini\.google\.com$/,
  /(^|\.)googleusercontent\.com$/,
  /(^|\.)gstatic\.com$/,
];

function allowed(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ALLOWED_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

async function handleFetch(req: BackgroundFetchRequest): Promise<BackgroundFetchResponse> {
  if (!allowed(req.url)) return { ok: false, status: 0, error: 'Host not allowed' };
  try {
    const r = await fetch(req.url, { credentials: 'include', headers: req.headers });
    if (!r.ok) return { ok: false, status: r.status, error: `HTTP ${r.status}` };
    const data = new Uint8Array(await r.arrayBuffer());
    return { ok: true, mime: r.headers.get('content-type') ?? '', base64: bytesToBase64(data) };
  } catch (err) {
    return { ok: false, status: 0, error: (err as Error).message };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only our own content scripts and pages may use this.
  if (sender.id !== chrome.runtime.id) return false;
  if (msg?.type === 'cc-fetch') {
    handleFetch(msg as BackgroundFetchRequest).then(sendResponse);
    return true;
  }
  if (msg?.type === 'cc-open-rebuild') {
    chrome.tabs.create({ url: chrome.runtime.getURL('rebuild.html') });
    return false;
  }
  return false;
});

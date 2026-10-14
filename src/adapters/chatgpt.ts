import { AssetRegistry } from '../core/assets';
import { SCHEMA_VERSION, type ArtifactKind, type Block, type Message } from '../core/model';
import { toIso } from '../core/util';
import { fetchBytes, fetchJson, textLoader } from './net';
import { AdapterError, type Adapter, type AssetLoader, type Capture } from './types';

// ChatGPT's web app reads conversations from /backend-api/conversation/<id>.
// The shape below is what we rely on; unknown fields are ignored.

interface GptPart {
  content_type?: string;
  asset_pointer?: string;
  text?: string;
  audio_asset_pointer?: GptPart;
  video_container_asset_pointer?: GptPart;
  frames_asset_pointers?: GptPart[];
  metadata?: Record<string, unknown>;
}

interface GptMessage {
  id: string;
  author?: { role?: string; name?: string | null };
  create_time?: number | null;
  recipient?: string;
  content?: {
    content_type?: string;
    parts?: (string | GptPart)[];
    text?: string;
    language?: string;
    thoughts?: { summary?: string; content?: string }[];
    result?: string;
  };
  metadata?: Record<string, any>;
}

interface GptNode {
  id: string;
  message?: GptMessage | null;
  parent?: string | null;
  children?: string[];
}

export interface GptConversation {
  title?: string;
  create_time?: number;
  update_time?: number;
  current_node?: string;
  conversation_id?: string;
  gizmo_id?: string | null;
  mapping?: Record<string, GptNode>;
}

export interface GptTextdoc {
  id: string;
  title?: string;
  content?: string;
  version?: number;
  textdoc_type?: string;
}

export interface ChatGPTEnv {
  /** Loader for a file pointer such as "file-service://file-abc" or "sediment://file_abc". */
  file(pointer: string): AssetLoader;
  /** Loader for a code-interpreter file such as "/mnt/data/report.csv". */
  sandbox(messageId: string, path: string): AssetLoader;
}

/** The branch currently shown in the UI: walk up from current_node. */
export function visibleBranch(data: GptConversation): GptNode[] {
  const mapping = data.mapping ?? {};
  let id = data.current_node;
  if (!id || !mapping[id]) {
    // Fall back to following the last child from the root.
    let root = Object.values(mapping).find((n) => !n.parent);
    while (root?.children?.length) root = mapping[root.children[root.children.length - 1]];
    id = root?.id;
  }
  const chain: GptNode[] = [];
  const seen = new Set<string>();
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    chain.push(mapping[id]);
    id = mapping[id].parent ?? undefined;
  }
  return chain.reverse();
}

function canvasKind(type: string | undefined): { kind: ArtifactKind; language: string | null } {
  const t = (type ?? 'document').toLowerCase();
  if (t === 'document') return { kind: 'markdown', language: null };
  if (t.startsWith('code/')) {
    const lang = t.slice(5);
    if (lang === 'react') return { kind: 'react', language: 'jsx' };
    if (lang === 'html') return { kind: 'html', language: 'html' };
    return { kind: 'code', language: lang };
  }
  return { kind: 'markdown', language: null };
}

/** Replace ChatGPT's inline citation markers with readable links, collect sources. */
export function cleanCitations(text: string, meta: Record<string, any> | undefined): { text: string; sources: { title: string; url: string }[] } {
  const sources: { title: string; url: string }[] = [];
  const seen = new Set<string>();
  const add = (title: unknown, url: unknown) => {
    if (typeof url !== 'string' || !/^https?:/i.test(url) || seen.has(url)) return;
    seen.add(url);
    sources.push({ title: typeof title === 'string' && title ? title : url, url });
  };

  let out = text;
  const refs: any[] = Array.isArray(meta?.content_references) ? meta!.content_references : [];
  for (const ref of [...refs].sort((a, b) => (b?.matched_text?.length ?? 0) - (a?.matched_text?.length ?? 0))) {
    if (typeof ref?.matched_text === 'string' && ref.matched_text) {
      const alt = typeof ref.alt === 'string' ? ref.alt : '';
      out = out.split(ref.matched_text).join(alt);
    }
    for (const item of ref?.items ?? []) {
      add(item?.title, item?.url);
      for (const s of item?.supporting_websites ?? []) add(s?.title, s?.url);
    }
    if (ref?.url) add(ref.title, ref.url);
    for (const s of ref?.sources ?? []) add(s?.title, s?.url);
  }
  for (const c of Array.isArray(meta?.citations) ? meta!.citations : []) add(c?.metadata?.title, c?.metadata?.url);

  out = out
    .replace(/[^]*/g, '')
    .replace(/【[^】]*】/g, '')
    .replace(/[-]/g, '');
  return { text: out, sources };
}

const pointerId = (p: string) => p.replace(/^[a-z-]+:\/\//, '');

export function parseChatGPT(
  data: GptConversation,
  textdocs: GptTextdoc[] | null,
  env: ChatGPTEnv,
  chatId: string,
): Omit<Capture, 'raw'> {
  const reg = new AssetRegistry();
  const loaders = new Map<string, AssetLoader>();
  const messages: Message[] = [];

  // Uploaded file names/types, keyed by file id.
  const attachmentInfo = new Map<string, { name?: string; mime?: string }>();
  for (const node of Object.values(data.mapping ?? {})) {
    for (const att of node.message?.metadata?.attachments ?? []) {
      if (att?.id) attachmentInfo.set(att.id, { name: att.name, mime: att.mime_type ?? att.mimeType });
    }
  }

  interface Doc { assetId: string; content: string; textdocId?: string }
  const docs: Doc[] = [];
  let lastDoc: Doc | null = null;
  let pendingDoc: Doc | null = null;

  let turn: Message | null = null;
  const startTurn = (role: 'user' | 'assistant', m: GptMessage) => {
    turn = { id: m.id, role, timestamp: toIso(m.create_time), model: null, blocks: [] };
    messages.push(turn);
    return turn;
  };
  const assistantTurn = (m: GptMessage): Message => {
    const t = turn && turn.role === 'assistant' ? turn : startTurn('assistant', m);
    if (!t.model && m.metadata?.model_slug) t.model = m.metadata.model_slug;
    if (!t.timestamp) t.timestamp = toIso(m.create_time);
    return t;
  };

  const addPointer = (t: Message, part: GptPart, origin: 'user' | 'ai', fallbackKind: 'image' | 'audio' | 'video') => {
    const pointer = part.asset_pointer;
    if (!pointer) return;
    const info = attachmentInfo.get(pointerId(pointer));
    const a = reg.add({
      kind: fallbackKind,
      origin,
      mime: info?.mime ?? (fallbackKind === 'image' ? 'image/png' : fallbackKind === 'audio' ? 'audio/wav' : 'video/mp4'),
      ...(info?.name && origin === 'user' ? { title: info.name } : {}),
    });
    loaders.set(a.id, env.file(pointer));
    t.blocks.push({ type: 'asset', assetId: a.id });
    return pointerId(pointer);
  };

  const addParts = (t: Message, parts: (string | GptPart)[], origin: 'user' | 'ai', textAllowed: boolean, meta?: Record<string, any>) => {
    const used = new Set<string>();
    for (const p of parts) {
      if (typeof p === 'string') {
        if (!textAllowed || !p.trim()) continue;
        const { text, sources } = cleanCitations(p, meta);
        if (text.trim()) t.blocks.push({ type: 'text', markdown: text.trim() });
        for (const s of sources) t.blocks.push({ type: 'citation', ...s });
        continue;
      }
      switch (p.content_type) {
        case 'image_asset_pointer': {
          const id = addPointer(t, p, origin, 'image');
          if (id) used.add(id);
          break;
        }
        case 'audio_transcription':
          if (p.text?.trim()) t.blocks.push({ type: 'text', markdown: `*(voice)* ${p.text.trim()}` });
          break;
        case 'audio_asset_pointer':
          addPointer(t, p, origin, 'audio');
          break;
        case 'real_time_user_audio_video_asset_pointer':
          if (p.audio_asset_pointer) addPointer(t, p.audio_asset_pointer, origin, 'audio');
          if (p.video_container_asset_pointer) addPointer(t, p.video_container_asset_pointer, origin, 'video');
          break;
      }
    }
    return used;
  };

  for (const node of visibleBranch(data)) {
    const m = node.message;
    if (!m) continue;
    const role = m.author?.role;
    const ct = m.content?.content_type;
    const meta = m.metadata ?? {};
    if (role === 'system') continue;
    if (meta.is_visually_hidden_from_conversation) continue;
    if (ct === 'user_editable_context' || ct === 'model_editable_context') continue;

    if (role === 'user') {
      const t = startTurn('user', m);
      const used = addParts(t, m.content?.parts ?? [], 'user', true);
      // Uploaded files that aren't inline images.
      for (const att of meta.attachments ?? []) {
        if (!att?.id || used.has(att.id)) continue;
        const mime: string = att.mime_type ?? att.mimeType ?? '';
        const isImage = mime.startsWith('image/');
        const a = reg.add({
          kind: isImage ? 'image' : 'file',
          origin: 'user',
          mime: mime || undefined,
          name: att.name,
          title: att.name,
        });
        loaders.set(a.id, env.file(`file-service://${att.id}`));
        t.blocks.push({ type: 'asset', assetId: a.id });
      }
      continue;
    }

    const t = assistantTurn(m);
    const recipient = m.recipient ?? 'all';
    const authorName = m.author?.name ?? '';

    // Canvas responses tell us which textdoc was just created or edited.
    if (role === 'tool' && authorName.startsWith('canmore.') && meta.canvas?.textdoc_id) {
      if (pendingDoc && !pendingDoc.textdocId) pendingDoc.textdocId = meta.canvas.textdoc_id;
      pendingDoc = null;
      continue;
    }

    switch (ct) {
      case 'text': {
        const raw = (m.content?.parts ?? []).filter((p): p is string => typeof p === 'string').join('\n');
        if (role === 'tool') {
          if (raw.trim()) t.blocks.push({ type: 'tool', name: authorName || 'tool', output: raw.trim() });
          break;
        }
        const { text, sources } = cleanCitations(raw, meta);
        // Code-interpreter download links: sandbox:/mnt/data/… → bundled file.
        const md = text.replace(/\(sandbox:([^)\s]+)\)/g, (_, path: string) => {
          const name = path.split('/').pop() || 'file';
          const a = reg.add({ kind: 'file', origin: 'ai', name, title: name });
          loaders.set(a.id, env.sandbox(m.id, path));
          return `(cc-asset:${a.id})`;
        });
        if (md.trim()) t.blocks.push({ type: 'text', markdown: md.trim() });
        for (const s of sources) t.blocks.push({ type: 'citation', ...s });
        break;
      }
      case 'code': {
        const code = m.content?.text ?? '';
        if (recipient === 'canmore.create_textdoc') {
          try {
            const spec = JSON.parse(code) as { name?: string; type?: string; content?: string };
            const k = canvasKind(spec.type);
            const a = reg.add({ kind: 'artifact', origin: 'ai', title: spec.name || 'Canvas', artifact: k });
            const doc: Doc = { assetId: a.id, content: spec.content ?? '' };
            docs.push(doc);
            lastDoc = pendingDoc = doc;
            t.blocks.push({ type: 'artifact', assetId: a.id, title: spec.name || 'Canvas', kind: k.kind });
          } catch {
            t.blocks.push({ type: 'tool', name: recipient, input: code });
          }
        } else if (recipient === 'canmore.update_textdoc') {
          try {
            const spec = JSON.parse(code) as { updates?: { pattern: string; replacement: string; multiple?: boolean }[] };
            if (lastDoc) {
              for (const u of spec.updates ?? []) {
                try {
                  lastDoc.content = lastDoc.content.replace(new RegExp(u.pattern, u.multiple ? 'gs' : 's'), () => u.replacement);
                } catch {
                  /* pattern not valid in JS; the textdocs endpoint usually has the final text */
                }
              }
              pendingDoc = lastDoc;
            }
          } catch {
            /* ignore malformed update */
          }
        } else if (recipient.startsWith('canmore.')) {
          // comments on a canvas: nothing to export
        } else if (code.trim()) {
          t.blocks.push({ type: 'tool', name: recipient === 'all' ? 'code' : recipient, input: code });
        }
        break;
      }
      case 'execution_output': {
        const out = m.content?.text ?? '';
        if (out.trim()) t.blocks.push({ type: 'tool', name: authorName || 'python', output: out.trim() });
        for (const r of meta.aggregate_result?.messages ?? []) {
          if (r?.message_type === 'image' && typeof r.image_url === 'string') {
            const a = reg.add({ kind: 'image', origin: 'ai', mime: 'image/png' });
            loaders.set(a.id, env.file(r.image_url));
            t.blocks.push({ type: 'asset', assetId: a.id });
          }
        }
        break;
      }
      case 'multimodal_text':
        addParts(t, m.content?.parts ?? [], 'ai', role === 'assistant', meta);
        break;
      case 'thoughts': {
        const md = (m.content?.thoughts ?? [])
          .map((th) => [th.summary ? `**${th.summary}**` : '', th.content ?? ''].filter(Boolean).join('\n\n'))
          .filter(Boolean)
          .join('\n\n');
        if (md) t.blocks.push({ type: 'thinking', markdown: md });
        break;
      }
      case 'reasoning_recap':
        break;
      default: {
        const text = m.content?.text ?? m.content?.result ?? (m.content?.parts ?? []).filter((p) => typeof p === 'string').join('\n');
        if (typeof text === 'string' && text.trim()) {
          t.blocks.push({ type: 'tool', name: authorName || ct || 'tool', output: text.trim() });
        }
      }
    }
  }

  // Canvas: prefer the final saved version when ChatGPT gives it to us.
  const byTextdoc = new Map((textdocs ?? []).map((d) => [d.id, d]));
  for (const doc of docs) {
    const saved = doc.textdocId ? byTextdoc.get(doc.textdocId) : undefined;
    const content = typeof saved?.content === 'string' ? saved.content : doc.content;
    loaders.set(doc.assetId, textLoader(content));
  }

  const nonEmpty = messages.filter((m) => m.blocks.length > 0);
  return {
    conversation: {
      schemaVersion: SCHEMA_VERSION,
      platform: 'chatgpt',
      chat: {
        id: chatId,
        title: data.title?.trim() || 'Untitled chat',
        url: `https://chatgpt.com/c/${chatId}`,
        createdAt: toIso(data.create_time),
        updatedAt: toIso(data.update_time),
        project: null,
      },
      messages: nonEmpty,
      assets: reg.assets,
    },
    loaders,
  };
}

async function downloadUrl(paths: string[], headers: Record<string, string>): Promise<string> {
  let lastErr: unknown;
  for (const p of paths) {
    try {
      const { json } = await fetchJson<{ download_url?: string; status?: string; error_message?: string }>(p, headers);
      if (json.download_url) return json.download_url;
      lastErr = new Error(json.error_message || 'No download link returned');
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('File not available');
}

export const chatgpt: Adapter = {
  platform: 'chatgpt',
  chatId(url) {
    return url.pathname.match(/\/c\/([0-9a-f-]{20,})/i)?.[1] ?? null;
  },
  async capture(url, onProgress) {
    const id = this.chatId(url);
    if (!id) throw new AdapterError('Open a chat first', 'CarryContext exports the chat that is open in this tab.');
    onProgress?.('Reading chat…');
    const { json: session } = await fetchJson<{ accessToken?: string }>('/api/auth/session');
    if (!session?.accessToken) throw new AdapterError('Sign in to ChatGPT first');
    const headers = { authorization: `Bearer ${session.accessToken}` };

    const { json: data, text } = await fetchJson<GptConversation>(`/backend-api/conversation/${id}`, headers);
    let textdocs: GptTextdoc[] | null = null;
    let textdocsRaw: string | null = null;
    try {
      const r = await fetchJson<GptTextdoc[] | { textdocs?: GptTextdoc[] }>(`/backend-api/conversation/${id}/textdocs`, headers);
      textdocs = Array.isArray(r.json) ? r.json : r.json.textdocs ?? null;
      textdocsRaw = r.text;
    } catch {
      /* no canvases, or the endpoint changed: fall back to rebuilding from edits */
    }

    const env: ChatGPTEnv = {
      file: (pointer) => async () => {
        const fileId = pointerId(pointer);
        const link = await downloadUrl(
          [
            `/backend-api/files/download/${fileId}?conversation_id=${id}&inline=false`,
            `/backend-api/files/${fileId}/download`,
          ],
          headers,
        );
        const sameOrigin = new URL(link, location.href).origin === location.origin;
        return fetchBytes(link, sameOrigin ? headers : {});
      },
      sandbox: (messageId, path) => async () => {
        const link = await downloadUrl(
          [`/backend-api/conversation/${id}/interpreter/download?message_id=${messageId}&sandbox_path=${encodeURIComponent(path)}`],
          headers,
        );
        const sameOrigin = new URL(link, location.href).origin === location.origin;
        return fetchBytes(link, sameOrigin ? headers : {});
      },
    };

    const parsed = parseChatGPT(data, textdocs, env, id);
    const raw: Record<string, string> = { 'chatgpt-conversation.json': text };
    if (textdocsRaw) raw['chatgpt-textdocs.json'] = textdocsRaw;
    return { ...parsed, raw };
  },
};

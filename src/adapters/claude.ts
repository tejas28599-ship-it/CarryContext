import { AssetRegistry, kindForMime, mimeForName } from '../core/assets';
import { SCHEMA_VERSION, type ArtifactKind, type Message } from '../core/model';
import { toIso } from '../core/util';
import { fetchBytes, fetchJson, textLoader, tryInOrder, type Attempt } from './net';
import { AdapterError, type Adapter, type AssetLoader, type Capture } from './types';

// claude.ai reads conversations from
// /api/organizations/<org>/chat_conversations/<id>?tree=True&rendering_mode=messages&render_all_tools=true

interface ClaudeContent {
  type: string;
  text?: string;
  thinking?: string;
  name?: string;
  input?: Record<string, any>;
  content?: any;
  citations?: { url?: string; title?: string }[];
}

interface ClaudeFile {
  file_kind?: string;
  file_uuid?: string;
  file_name?: string;
  preview_url?: string;
  thumbnail_url?: string;
  preview_asset?: { url?: string };
  document_asset?: { url?: string };
  thumbnail_asset?: { url?: string };
}

interface ClaudeMessage {
  uuid: string;
  sender: 'human' | 'assistant' | string;
  text?: string;
  content?: ClaudeContent[];
  created_at?: string;
  parent_message_uuid?: string;
  index?: number;
  attachments?: { file_name?: string; file_type?: string; file_size?: number; extracted_content?: string }[];
  files?: ClaudeFile[];
  files_v2?: ClaudeFile[];
}

export interface ClaudeConversation {
  uuid: string;
  name?: string;
  created_at?: string;
  updated_at?: string;
  model?: string | null;
  project_uuid?: string | null;
  project?: { uuid?: string; name?: string } | null;
  current_leaf_message_uuid?: string;
  chat_messages?: ClaudeMessage[];
}

export interface ClaudeEnv {
  /** Loader for a URL the claude.ai app uses (relative or absolute). */
  url(href: string): AssetLoader;
  /** The signed-in organization, used to build file download URLs. */
  org?: string;
}

const ARTIFACT_TYPES: Record<string, ArtifactKind> = {
  'application/vnd.ant.react': 'react',
  'text/html': 'html',
  'image/svg+xml': 'svg',
  'application/vnd.ant.mermaid': 'mermaid',
  'text/markdown': 'markdown',
  'application/vnd.ant.code': 'code',
};

/** The branch currently shown in the UI. */
export function claudeBranch(data: ClaudeConversation): ClaudeMessage[] {
  const all = data.chat_messages ?? [];
  const byId = new Map(all.map((m) => [m.uuid, m]));
  const leaf = data.current_leaf_message_uuid;
  if (leaf && byId.has(leaf)) {
    const chain: ClaudeMessage[] = [];
    const seen = new Set<string>();
    let cur: ClaudeMessage | undefined = byId.get(leaf);
    while (cur && !seen.has(cur.uuid)) {
      seen.add(cur.uuid);
      chain.push(cur);
      cur = cur.parent_message_uuid ? byId.get(cur.parent_message_uuid) : undefined;
    }
    return chain.reverse();
  }
  return [...all].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

function toolResultText(content: any): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((c) => (typeof c?.text === 'string' ? c.text : typeof c?.title === 'string' ? `${c.title}${c.url ? ` (${c.url})` : ''}` : ''))
    .filter(Boolean)
    .join('\n');
}

export function parseClaude(data: ClaudeConversation, env: ClaudeEnv): Omit<Capture, 'raw'> {
  const reg = new AssetRegistry();
  const loaders = new Map<string, AssetLoader>();
  const messages: Message[] = [];
  const model = data.model ?? null;

  // Artifacts are created and then edited across turns; keep the latest text.
  const artifacts = new Map<string, { assetId: string; content: string; title: string }>();
  // Files Claude wrote with its file tools, keyed by path.
  const created = new Map<string, { assetId: string; content: string }>();

  for (const m of claudeBranch(data)) {
    const role = m.sender === 'human' ? 'user' : 'assistant';
    const msg: Message = {
      id: m.uuid,
      role,
      timestamp: toIso(m.created_at),
      model: role === 'assistant' ? model : null,
      blocks: [],
    };
    const origin = role === 'user' ? 'user' : 'ai';

    const content = m.content?.length ? m.content : m.text ? [{ type: 'text', text: m.text }] : [];
    for (const c of content) {
      switch (c.type) {
        case 'text': {
          if (c.text?.trim()) msg.blocks.push({ type: 'text', markdown: c.text.trim() });
          const seen = new Set<string>();
          for (const cite of c.citations ?? []) {
            const url = (cite as any)?.url ?? (cite as any)?.details?.url;
            if (typeof url === 'string' && /^https?:/i.test(url) && !seen.has(url)) {
              seen.add(url);
              msg.blocks.push({ type: 'citation', title: (cite as any).title ?? url, url });
            }
          }
          break;
        }
        case 'thinking':
          if (c.thinking?.trim()) msg.blocks.push({ type: 'thinking', markdown: c.thinking.trim() });
          break;
        case 'tool_use': {
          const input = c.input ?? {};
          if (c.name === 'artifacts') {
            const id: string = input.id ?? input.title ?? `artifact-${artifacts.size + 1}`;
            const existing = artifacts.get(id);
            const command: string = input.command ?? (existing ? 'update' : 'create');
            if (!existing || command === 'create') {
              const kind = ARTIFACT_TYPES[input.type] ?? (input.language ? 'code' : 'markdown');
              const title = input.title || 'Artifact';
              const a = reg.add({
                kind: 'artifact',
                origin: 'ai',
                title,
                artifact: { kind, language: input.language ?? (kind === 'react' ? 'jsx' : null) },
              });
              artifacts.set(id, { assetId: a.id, content: input.content ?? '', title });
              msg.blocks.push({ type: 'artifact', assetId: a.id, title, kind });
            } else if (command === 'update' && typeof input.old_str === 'string') {
              existing.content = existing.content.replace(input.old_str, () => input.new_str ?? '');
            } else if (command === 'rewrite' || typeof input.content === 'string') {
              existing.content = input.content ?? existing.content;
            }
          } else if (c.name === 'create_file' && typeof input.path === 'string') {
            const name = input.path.split('/').pop() || 'file';
            const prior = created.get(input.path);
            if (prior) {
              prior.content = input.file_text ?? '';
            } else {
              const mime = mimeForName(name);
              const a = reg.add({ kind: 'file', origin: 'ai', name, title: name, mime: mime === 'application/octet-stream' ? 'text/plain' : mime });
              created.set(input.path, { assetId: a.id, content: input.file_text ?? '' });
              msg.blocks.push({ type: 'asset', assetId: a.id });
            }
          } else if (c.name === 'str_replace' && created.has(input.path)) {
            const f = created.get(input.path)!;
            f.content = f.content.replace(input.old_str ?? '', () => input.new_str ?? '');
          } else if (c.name === 'present_files') {
            // Just shows already-created files.
          } else {
            const shown = input.code ?? input.query ?? input.command ?? input.url ?? JSON.stringify(input, null, 2);
            msg.blocks.push({ type: 'tool', name: c.name ?? 'tool', input: String(shown) });
          }
          break;
        }
        case 'tool_result': {
          const out = toolResultText(c.content);
          if (out.trim()) msg.blocks.push({ type: 'tool', name: c.name ?? 'result', output: out.trim() });
          break;
        }
      }
    }

    // Images and documents attached to the message. Try the original file
    // first, then Claude's preview, and say which one we got.
    const byName = new Map<string, Attempt[]>();
    for (const f of [...(m.files_v2 ?? m.files ?? [])]) {
      const name = f.file_name ?? 'file';
      const isImage = f.file_kind === 'image';
      const mime = mimeForName(name);
      const a = reg.add({
        kind: isImage ? 'image' : kindForMime(mime),
        origin,
        name: isImage ? undefined : name,
        mime: isImage && !mime.startsWith('image/') ? 'image/png' : mime,
        title: name,
      });
      const tries: Attempt[] = [];
      const strict = !/json|html/i.test(mime);
      if (f.document_asset?.url) tries.push({ href: f.document_asset.url, strict });
      if (f.file_uuid && env.org) tries.push({ href: `/api/${env.org}/files/${f.file_uuid}/contents`, strict });
      if (isImage) {
        const preview = f.preview_asset?.url ?? f.preview_url;
        const thumb = f.thumbnail_asset?.url ?? f.thumbnail_url;
        if (preview) tries.push({ href: preview, note: "Claude's preview of the image; the original file wasn't available." });
        if (thumb) tries.push({ href: thumb, note: "A small thumbnail; the original image wasn't available." });
      }
      byName.set(name, tries);
      loaders.set(a.id, tryInOrder(tries, (href) => env.url(href)()));
      if (!tries.length) {
        a.status = 'unavailable';
        a.unavailableReason = "Claude didn't provide a download for this file";
      }
      msg.blocks.push({ type: 'asset', assetId: a.id });
    }

    // Pasted text and documents. Claude stores their extracted text; for
    // non-text files, try the original first and fall back to that text.
    for (const att of m.attachments ?? []) {
      const name = att.file_name || 'pasted-text.txt';
      const isText = /^text\//.test(att.file_type ?? '') || /\.(txt|md|csv|json|js|ts|py|html|css|xml|ya?ml)$/i.test(name);
      const text = typeof att.extracted_content === 'string' ? att.extracted_content : null;
      const fallback: Attempt | null =
        text === null
          ? null
          : isText
            ? { text, mime: mimeForName(name) === 'application/octet-stream' ? 'text/plain' : mimeForName(name) }
            : {
                text,
                rename: `${name}.extracted.txt`,
                note: "The original file wasn't available, so this is the full text Claude extracted from it.",
              };

      // Same document already listed above: add the text as its last resort.
      const existing = byName.get(name);
      if (existing && fallback) {
        existing.push(fallback);
        const a = reg.assets.find((x) => x.title === name && msg.blocks.some((b) => b.type === 'asset' && b.assetId === x.id));
        if (a && a.status === 'unavailable') {
          a.status = 'ok';
          a.unavailableReason = null;
        }
        continue;
      }

      const id = (att as { id?: string; file_uuid?: string }).file_uuid ?? (att as { id?: string }).id;
      const tries: Attempt[] = [];
      if (!isText && id && env.org) tries.push({ href: `/api/${env.org}/files/${id}/contents`, strict: !/json|html/i.test(name) });
      if (fallback) tries.push(fallback);
      const mime = isText ? 'text/plain' : mimeForName(name);
      const a = reg.add({ kind: 'file', origin, name, title: name, mime });
      if (tries.length) {
        loaders.set(a.id, tryInOrder(tries, (href) => env.url(href)()));
      } else {
        a.status = 'unavailable';
        a.unavailableReason = 'Claude saved neither the file nor its text';
      }
      msg.blocks.push({ type: 'asset', assetId: a.id });
    }

    if (msg.blocks.length) messages.push(msg);
  }

  for (const art of artifacts.values()) loaders.set(art.assetId, textLoader(art.content));
  for (const f of created.values()) loaders.set(f.assetId, textLoader(f.content));

  const project = data.project?.uuid
    ? { id: data.project.uuid, name: data.project.name ?? '' }
    : data.project_uuid
      ? { id: data.project_uuid, name: '' }
      : null;

  return {
    conversation: {
      schemaVersion: SCHEMA_VERSION,
      platform: 'claude',
      chat: {
        id: data.uuid,
        title: data.name?.trim() || 'Untitled chat',
        url: `https://claude.ai/chat/${data.uuid}`,
        createdAt: toIso(data.created_at),
        updatedAt: toIso(data.updated_at),
        project: project?.name ? project : null,
      },
      messages,
      assets: reg.assets,
    },
    loaders,
  };
}

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

async function organizationId(): Promise<string> {
  const fromCookie = readCookie('lastActiveOrg');
  if (fromCookie) return fromCookie;
  const { json } = await fetchJson<{ uuid: string; capabilities?: string[] }[]>('/api/organizations');
  const org = json.find((o) => o.capabilities?.includes('chat')) ?? json[0];
  if (!org) throw new AdapterError('Sign in to Claude first');
  return org.uuid;
}

export const claude: Adapter = {
  platform: 'claude',
  chatId(url) {
    return url.pathname.match(/\/chat\/([0-9a-f-]{36})/i)?.[1] ?? null;
  },
  async capture(url, onProgress) {
    const id = this.chatId(url);
    if (!id) throw new AdapterError('Open a chat first', 'CarryContext exports the chat that is open in this tab.');
    onProgress?.('Reading chat…');
    const org = await organizationId();
    const { json, text } = await fetchJson<ClaudeConversation>(
      `/api/organizations/${org}/chat_conversations/${id}?tree=True&rendering_mode=messages&render_all_tools=true`,
    );
    const parsed = parseClaude(json, { org, url: (href) => () => fetchBytes(href) });
    return { ...parsed, raw: { 'claude-conversation.json': text } };
  },
};

// Canonical conversation model (PRD §8). Every platform adapter produces this
// shape, and every renderer reads only this shape.

export const SCHEMA_VERSION = 1;

export type Platform = 'chatgpt' | 'claude' | 'gemini';

export const PLATFORM_LABEL: Record<Platform, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
};

export type Role = 'user' | 'assistant' | 'system' | 'tool';

export type ArtifactKind = 'html' | 'react' | 'svg' | 'mermaid' | 'markdown' | 'code';

export type Block =
  | { type: 'text'; markdown: string }
  | { type: 'code'; language: string; code: string }
  | { type: 'asset'; assetId: string }
  | { type: 'artifact'; assetId: string; title: string; kind: ArtifactKind }
  | { type: 'citation'; title: string; url: string }
  | { type: 'thinking'; markdown: string }
  | { type: 'tool'; name: string; input?: string; output?: string };

export interface Message {
  id: string;
  role: Role;
  timestamp: string | null;
  model: string | null;
  blocks: Block[];
}

export type AssetKind = 'image' | 'video' | 'audio' | 'file' | 'artifact';
export type AssetOrigin = 'user' | 'ai';
export type AssetStatus = 'ok' | 'unavailable' | 'excluded';

export interface Asset {
  id: string;
  kind: AssetKind;
  origin: AssetOrigin;
  /** Path inside the export, e.g. "assets/images/img-002-generated.png". */
  path: string;
  fileName: string;
  mime: string;
  bytes: number;
  sha256: string | null;
  status: AssetStatus;
  unavailableReason: string | null;
  /** Human title (artifacts, uploaded file names). */
  title?: string;
  /** Something the reader should know, e.g. "this is the extracted text, not the original". */
  note?: string;
  artifact?: { kind: ArtifactKind; language: string | null };
}

export interface Chat {
  id: string;
  title: string;
  url: string;
  createdAt: string | null;
  updatedAt: string | null;
  project: { id: string; name: string } | null;
}

export interface Conversation {
  schemaVersion: number;
  platform: Platform;
  chat: Chat;
  messages: Message[];
  assets: Asset[];
}

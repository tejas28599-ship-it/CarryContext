import type { Conversation, Platform } from '../core/model';

export interface Loaded {
  data: Uint8Array;
  mime?: string;
  /** Save under this file name instead (e.g. a text fallback for a PDF). */
  rename?: string;
  /** Shown next to the file in every format, e.g. "this is the extracted text". */
  note?: string;
}

/** Fetches one asset's bytes when the export runs (links expire, so never earlier). */
export type AssetLoader = () => Promise<Loaded>;

export interface Capture {
  conversation: Conversation;
  loaders: Map<string, AssetLoader>;
  /** Original platform responses, saved to _archive/raw/<name>. */
  raw: Record<string, string>;
}

export interface Adapter {
  platform: Platform;
  /** The current chat's id, or null if this page isn't a chat. */
  chatId(url: URL): string | null;
  capture(url: URL, onProgress?: (msg: string) => void): Promise<Capture>;
}

export class AdapterError extends Error {
  constructor(message: string, readonly hint?: string) {
    super(message);
  }
}

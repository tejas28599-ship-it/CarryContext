import { unzipSync } from 'fflate';
import type { Conversation } from './model';
import { ARCHIVE_DIR, type Manifest } from './pipeline';
import { fromUtf8, sha256Hex } from './util';

export interface IntegrityReport {
  checked: number;
  missing: string[];
  changed: string[];
}

export interface LoadedExport {
  manifest: Manifest;
  conversation: Conversation;
  raw: Record<string, string>;
  assetData: Map<string, Uint8Array>;
  integrity: IntegrityReport;
}

export class RebuildError extends Error {}

/** Read an export ZIP back (PRD §7, R-6 and R-8). Works with exports nested one folder deep. */
export async function readExport(zip: Uint8Array): Promise<LoadedExport> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip);
  } catch {
    throw new RebuildError("This file isn't a valid ZIP.");
  }

  const manifestPath = Object.keys(entries).find((p) => p === `${ARCHIVE_DIR}/manifest.json` || p.endsWith(`/${ARCHIVE_DIR}/manifest.json`));
  if (!manifestPath) {
    throw new RebuildError("This ZIP has no _archive/manifest.json, so it wasn't made by CarryContext (or the backup was removed).");
  }
  const root = manifestPath.slice(0, -`${ARCHIVE_DIR}/manifest.json`.length);
  const get = (p: string) => entries[root + p];

  const manifest = JSON.parse(fromUtf8(entries[manifestPath])) as Manifest;
  if (manifest.app !== 'CarryContext') throw new RebuildError('This archive was not made by CarryContext.');
  const convBytes = get(`${ARCHIVE_DIR}/conversation.json`);
  if (!convBytes) throw new RebuildError('The backup is missing _archive/conversation.json.');
  const conversation = JSON.parse(fromUtf8(convBytes)) as Conversation;

  const integrity: IntegrityReport = { checked: 0, missing: [], changed: [] };
  for (const f of manifest.files) {
    const data = get(f.path);
    if (!data) {
      integrity.missing.push(f.path);
      continue;
    }
    integrity.checked++;
    if ((await sha256Hex(data)) !== f.sha256) integrity.changed.push(f.path);
  }

  const assetData = new Map<string, Uint8Array>();
  for (const a of conversation.assets) {
    const data = get(a.path);
    if (data && a.status === 'ok') assetData.set(a.id, data);
  }

  const raw: Record<string, string> = {};
  const rawPrefix = `${root}${ARCHIVE_DIR}/raw/`;
  for (const [p, data] of Object.entries(entries)) {
    if (p.startsWith(rawPrefix) && !p.endsWith('/')) raw[p.slice(rawPrefix.length)] = fromUtf8(data);
  }

  return { manifest, conversation, raw, assetData, integrity };
}

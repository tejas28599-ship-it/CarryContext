import type { AssetLoader } from '../adapters/types';
import { extForMime } from './assets';
import type { Conversation } from './model';
import { safeFileName, sha256Hex, splitExt } from './util';

/**
 * Download the chosen assets (PRD FR-4/FR-5). Anything that fails is marked
 * unavailable with the reason instead of being silently dropped.
 */
export async function downloadAssets(
  conv: Conversation,
  loaders: Map<string, AssetLoader>,
  wanted: (assetId: string) => boolean,
  onProgress?: (done: number, total: number) => void,
  concurrency = 4,
): Promise<Map<string, Uint8Array>> {
  const data = new Map<string, Uint8Array>();
  const queue = conv.assets.filter((a) => a.status === 'ok' && wanted(a.id));
  const total = queue.length;
  let done = 0;
  onProgress?.(0, total);

  const work = async () => {
    for (let a = queue.shift(); a; a = queue.shift()) {
      const load = loaders.get(a.id);
      try {
        if (!load) throw new Error('No way to download this file');
        let loaded;
        try {
          loaded = await load();
        } catch {
          await new Promise((r) => setTimeout(r, 800));
          loaded = await load(); // one retry
        }
        data.set(a.id, loaded.data);
        a.bytes = loaded.data.length;
        a.sha256 = await sha256Hex(loaded.data);
        if (loaded.note) a.note = loaded.note;
        const mime = loaded.mime?.split(';')[0].trim();
        if (loaded.rename) {
          // A fallback (e.g. extracted text instead of the original PDF): name it honestly.
          a.fileName = safeFileName(loaded.rename);
          a.path = a.path.slice(0, a.path.lastIndexOf('/') + 1) + a.fileName;
          if (mime) a.mime = mime;
        } else if (mime && a.kind !== 'artifact' && a.kind !== 'file' && mime !== a.mime) {
          // e.g. a generated image that turned out to be WebP: fix the extension.
          const ext = extForMime(mime);
          if (ext) {
            a.mime = mime;
            const [stem] = splitExt(a.fileName);
            a.fileName = stem + ext;
            a.path = a.path.slice(0, a.path.lastIndexOf('/') + 1) + a.fileName;
          }
        }
      } catch (err) {
        a.status = 'unavailable';
        a.unavailableReason = `Download failed: ${(err as Error).message || 'unknown error'}`;
      }
      onProgress?.(++done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, work));
  onProgress?.(total, total);
  return data;
}

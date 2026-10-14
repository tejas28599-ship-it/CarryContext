import type { Asset, Block, Conversation } from './model';
import type { ContentOptions, ExportSettings } from './settings';

/** Which content toggle controls an asset. */
export function assetCategory(a: Asset): keyof ContentOptions {
  if (a.kind === 'artifact') return 'artifacts';
  if (a.origin === 'user') return 'uploads';
  if (a.kind === 'image') return 'aiImages';
  if (a.kind === 'video') return 'aiVideo';
  if (a.kind === 'audio') return 'aiAudio';
  return 'generatedFiles';
}

export interface View {
  /** Conversation trimmed to the chosen range and content. */
  conversation: Conversation;
  /** Assets the export writes (selected and actually available). */
  included: Set<string>;
}

/**
 * Applies the user's choices (PRD §6.1). Assets the user turned off disappear
 * from the transcript; assets that couldn't be fetched stay and are marked.
 */
export function applySettings(
  conv: Conversation,
  settings: ExportSettings,
  hasData: (assetId: string) => boolean,
): View {
  const inc = settings.include;
  const byId = new Map(conv.assets.map((a) => [a.id, a]));
  const wanted = (id: string) => {
    const a = byId.get(id);
    return !!a && inc[assetCategory(a)];
  };

  let messages = conv.messages;
  if (settings.range) {
    const from = Math.max(1, settings.range.from);
    const to = Math.min(messages.length, settings.range.to);
    messages = messages.slice(from - 1, to);
  }
  if (settings.who === 'user') messages = messages.filter((m) => m.role === 'user');
  if (settings.who === 'assistant') messages = messages.filter((m) => m.role !== 'user');

  const keepBlock = (b: Block): boolean => {
    switch (b.type) {
      case 'text':
      case 'code':
        return inc.messages;
      case 'thinking':
        return inc.thinking;
      case 'citation':
        return inc.citations;
      case 'tool':
        return inc.tools;
      case 'asset':
      case 'artifact':
        return wanted(b.assetId);
    }
  };

  const filtered = messages
    .map((m) => ({ ...m, blocks: m.blocks.filter(keepBlock) }))
    .filter((m) => m.blocks.length > 0);

  const referenced = new Set<string>();
  for (const m of filtered) {
    for (const b of m.blocks) {
      if (b.type === 'asset' || b.type === 'artifact') referenced.add(b.assetId);
      if (b.type === 'text' || b.type === 'thinking') {
        for (const id of linkedAssetIds(b.markdown)) if (wanted(id)) referenced.add(id);
      }
    }
  }

  const included = new Set<string>();
  const assets = conv.assets
    .filter((a) => referenced.has(a.id))
    .map((a): Asset => {
      if (a.status === 'ok' && hasData(a.id)) {
        included.add(a.id);
        return a;
      }
      if (a.status === 'ok') {
        return { ...a, status: 'unavailable', unavailableReason: 'Not included in the original export' };
      }
      return a;
    });

  return { conversation: { ...conv, messages: filtered, assets }, included };
}

/** Text can link to an asset with `cc-asset:<id>` (e.g. a ChatGPT sandbox download link). */
export const ASSET_LINK = /cc-asset:([a-z]+-\d{3})/g;

export function linkedAssetIds(markdown: string): string[] {
  return Array.from(markdown.matchAll(ASSET_LINK), (m) => m[1]);
}

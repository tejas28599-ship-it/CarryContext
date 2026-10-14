export type Format = 'pdf' | 'md' | 'txt' | 'json' | 'csv' | 'html';

export const FORMATS: { id: Format; label: string; ext: string }[] = [
  { id: 'pdf', label: 'PDF', ext: 'pdf' },
  { id: 'md', label: 'Markdown', ext: 'md' },
  { id: 'txt', label: 'TXT', ext: 'txt' },
  { id: 'json', label: 'JSON', ext: 'json' },
  { id: 'csv', label: 'CSV', ext: 'csv' },
  { id: 'html', label: 'HTML', ext: 'html' },
];

export interface ContentOptions {
  messages: boolean;
  uploads: boolean;
  aiImages: boolean;
  aiVideo: boolean;
  aiAudio: boolean;
  artifacts: boolean;
  generatedFiles: boolean;
  citations: boolean;
  thinking: boolean;
  tools: boolean;
}

export const CONTENT_LABELS: { id: keyof ContentOptions; label: string }[] = [
  { id: 'messages', label: 'Messages' },
  { id: 'uploads', label: 'My uploads (images, files)' },
  { id: 'aiImages', label: 'AI images' },
  { id: 'aiVideo', label: 'AI video' },
  { id: 'aiAudio', label: 'AI audio' },
  { id: 'artifacts', label: 'Artifacts / Canvas' },
  { id: 'generatedFiles', label: 'Generated files' },
  { id: 'citations', label: 'Sources & citations' },
  { id: 'thinking', label: 'Reasoning / thinking' },
  { id: 'tools', label: 'Tool steps (code runs, searches)' },
];

export type Who = 'all' | 'user' | 'assistant';

export interface ExportSettings {
  formats: Format[];
  include: ContentOptions;
  /** 1-based inclusive message range, or null for all messages. */
  range: { from: number; to: number } | null;
  /** Whose messages to export: everyone's, only the user's, or only the AI's. */
  who: Who;
  /** Always produce a ZIP with the backup archive, even for a single text file. */
  alwaysZip: boolean;
  pageSize: 'A4' | 'LETTER';
}

export const DEFAULT_SETTINGS: ExportSettings = {
  formats: ['pdf', 'md'],
  include: {
    messages: true,
    uploads: true,
    aiImages: true,
    aiVideo: true,
    aiAudio: true,
    artifacts: true,
    generatedFiles: true,
    citations: true,
    thinking: true,
    tools: true,
  },
  range: null,
  who: 'all',
  alwaysZip: false,
  pageSize: 'A4',
};

export function normalizeSettings(s: Partial<ExportSettings> | undefined): ExportSettings {
  const formats = (s?.formats ?? DEFAULT_SETTINGS.formats).filter((f) =>
    FORMATS.some((x) => x.id === f),
  );
  return {
    formats: formats.length ? formats : DEFAULT_SETTINGS.formats,
    include: { ...DEFAULT_SETTINGS.include, ...(s?.include ?? {}) },
    range: s?.range ?? null,
    who: s?.who === 'user' || s?.who === 'assistant' ? s.who : 'all',
    alwaysZip: s?.alwaysZip ?? false,
    pageSize: s?.pageSize === 'LETTER' ? 'LETTER' : 'A4',
  };
}

export const allIncluded = (inc: ContentOptions) => CONTENT_LABELS.every(({ id }) => inc[id]);
export const noneIncluded = (inc: ContentOptions) => CONTENT_LABELS.every(({ id }) => !inc[id]);
export const setAllIncluded = (on: boolean): ContentOptions =>
  Object.fromEntries(CONTENT_LABELS.map(({ id }) => [id, on])) as unknown as ContentOptions;

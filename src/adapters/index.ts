import { chatgpt } from './chatgpt';
import { claude } from './claude';
import { gemini } from './gemini';
import type { Adapter } from './types';

export function adapterFor(url: URL): Adapter | null {
  const host = url.hostname;
  if (host === 'chatgpt.com' || host === 'chat.openai.com') return chatgpt;
  if (host === 'claude.ai') return claude;
  if (host === 'gemini.google.com') return gemini;
  return null;
}

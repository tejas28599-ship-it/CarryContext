import { describe, expect, it } from 'vitest';
import { parseChatGPT, type GptConversation } from '../src/adapters/chatgpt';
import { parseClaude, type ClaudeConversation } from '../src/adapters/claude';
import { fixture } from './helpers';

const stubGpt = {
  file: (p: string) => async () => ({ data: new TextEncoder().encode(p) }),
  sandbox: (m: string, p: string) => async () => ({ data: new TextEncoder().encode(`${m}:${p}`) }),
};

describe('ChatGPT adapter', () => {
  const data = fixture<GptConversation>('chatgpt.json');
  const { conversation: conv, loaders } = parseChatGPT(data, null, stubGpt, 'abc');

  it('follows the visible branch only', () => {
    const text = JSON.stringify(conv.messages);
    expect(text).not.toContain('old branch');
    expect(text).toContain('Make an image of option 1');
  });

  it('merges tool and assistant steps into one turn and skips hidden system messages', () => {
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(conv.messages[1].model).toBe('gpt-5');
  });

  it('captures uploads, generated images, charts, sandbox files and canvas', () => {
    const summary = conv.assets.map((a) => `${a.kind}:${a.origin}:${a.path}`);
    expect(summary).toEqual([
      'image:user:assets/images/img-001-upload.png',
      'file:user:assets/files/brand brief.pdf',
      'image:ai:assets/images/img-002-generated.png',
      'file:ai:assets/files/palette.csv',
      'image:ai:assets/images/img-003-generated.png',
      'artifact:ai:assets/artifacts/bean-there-landing.jsx',
    ]);
    expect(conv.assets.every((a) => loaders.has(a.id))).toBe(true);
  });

  it('cleans citation markers and keeps the sources', () => {
    const t = conv.messages[1].blocks.find((b) => b.type === 'text' && b.markdown.includes('three directions'));
    expect(t && t.type === 'text' && t.markdown).toContain('([Dribbble](https://dribbble.com/tags/coffee))');
    expect(JSON.stringify(conv)).not.toMatch(/[-]|【/);
    expect(conv.messages[1].blocks).toContainEqual({ type: 'citation', title: 'Coffee logos on Dribbble', url: 'https://dribbble.com/tags/coffee' });
  });

  it('turns sandbox links into bundled-file links', () => {
    const t = conv.messages[1].blocks.find((b) => b.type === 'text' && b.markdown.includes('palette'));
    expect(t && t.type === 'text' && t.markdown).toBe('I saved the palette: [Download palette](cc-asset:file-002)');
  });

  it('applies canvas edits, and prefers the saved textdoc when available', async () => {
    const art = conv.assets.find((a) => a.kind === 'artifact')!;
    const text = new TextDecoder().decode((await loaders.get(art.id)!()).data);
    expect(text).toContain('Coffees: {n}');
    expect(art.artifact).toEqual({ kind: 'react', language: 'jsx' });

    const withSaved = parseChatGPT(data, [{ id: 'td-1', content: 'FINAL VERSION' }], stubGpt, 'abc');
    const a2 = withSaved.conversation.assets.find((a) => a.kind === 'artifact')!;
    expect(new TextDecoder().decode((await withSaved.loaders.get(a2.id)!()).data)).toBe('FINAL VERSION');
  });

  it('keeps reasoning as thinking blocks', () => {
    expect(conv.messages[1].blocks[0]).toEqual({ type: 'thinking', markdown: '**Exploring styles**\n\nConsider warm colors and a bean shape.' });
  });
});

describe('Claude adapter', () => {
  const data = fixture<ClaudeConversation>('claude.json');
  const { conversation: conv, loaders } = parseClaude(data, { url: (h) => async () => ({ data: new TextEncoder().encode(h) }) });
  const load = async (title: string) => loaders.get(conv.assets.find((a) => a.title === title)!.id)!();

  it('follows the visible branch', () => {
    expect(JSON.stringify(conv.messages)).not.toContain('OLD BRANCH');
    expect(conv.messages).toHaveLength(4);
    expect(conv.messages[1].model).toBe('claude-opus-5-5');
  });

  it('captures uploads, artifacts and created files', () => {
    expect(conv.assets.map((a) => `${a.kind}:${a.origin}:${a.path}`)).toEqual([
      'image:user:assets/images/img-001-upload.png',
      'file:user:assets/files/research.pdf',
      'file:user:assets/files/notes.md',
      'file:user:assets/files/plan.docx',
      'file:user:assets/files/scan.pdf',
      'artifact:ai:assets/artifacts/pomodoro-timer.jsx',
      'artifact:ai:assets/artifacts/session-flow.mmd',
      'file:ai:assets/files/README.md',
    ]);
  });

  it('never drops an upload: original first, then labelled extracted text, else a reason', async () => {
    // No org known: only Claude's own text is available for the PDF and the Word file.
    const pdf = await load('research.pdf');
    expect(new TextDecoder().decode(pdf.data)).toContain('25 minute intervals');
    expect(pdf.rename).toBe('research.pdf.extracted.txt');
    expect(pdf.note).toMatch(/full text Claude extracted/);
    expect((await load('plan.docx')).rename).toBe('plan.docx.extracted.txt');
    expect((await load('notes.md')).rename).toBeUndefined(); // text files are their own original

    const scan = conv.assets.find((a) => a.title === 'scan.pdf')!;
    expect(scan.status).toBe('unavailable');
    expect(scan.unavailableReason).toBe('Claude saved neither the file nor its text');
  });

  it('prefers the original file when Claude serves it, and labels previews', async () => {
    const withOrg = parseClaude(data, {
      org: 'org-1',
      url: (h) => async () => {
        if (h.includes('/f-pdf/contents')) return { data: new TextEncoder().encode('%PDF-original'), mime: 'application/pdf' };
        if (h.includes('/f-docx/contents')) return { data: new TextEncoder().encode('<html>login</html>'), mime: 'text/html' };
        if (h.includes('/contents')) throw new Error('HTTP 404');
        return { data: new TextEncoder().encode(h), mime: 'image/png' };
      },
    });
    const get = (t: string) => withOrg.loaders.get(withOrg.conversation.assets.find((a) => a.title === t)!.id)!();
    const pdf = await get('research.pdf');
    expect(new TextDecoder().decode(pdf.data)).toBe('%PDF-original');
    expect(pdf.note).toBeUndefined();
    // An HTML error page is not mistaken for the Word file.
    expect((await get('plan.docx')).rename).toBe('plan.docx.extracted.txt');
    const img = await get('mockup.png');
    expect(img.note).toMatch(/preview of the image/);
  });

  it('applies artifact updates across turns', async () => {
    const timer = conv.assets.find((a) => a.title === 'Pomodoro Timer')!;
    const text = new TextDecoder().decode((await loaders.get(timer.id)!()).data);
    expect(text).toContain('useState(3000)');
  });

  it('keeps citations, thinking and tool steps', () => {
    const last = conv.messages[3].blocks;
    expect(last).toContainEqual({ type: 'citation', title: 'Pomodoro Technique - Wikipedia', url: 'https://en.wikipedia.org/wiki/Pomodoro_Technique' });
    expect(last.some((b) => b.type === 'tool' && b.name === 'web_search')).toBe(true);
    expect(conv.messages[1].blocks[0]).toEqual({ type: 'thinking', markdown: 'User wants a simple React timer.' });
  });
});

// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { parseGeminiDom } from '../src/adapters/gemini';

const PAGE = `
<infinite-scroller>
  <user-query>
    <div class="query-text"><p class="query-text-line">Draw a cat astronaut</p><p class="query-text-line">and explain orbits</p></div>
    <div class="file-preview-container"><span class="file-name">orbits.pdf</span></div>
  </user-query>
  <model-response>
    <message-content><div class="markdown">
      <p>Here is your <strong>cat</strong>:</p>
      <img src="https://lh3.googleusercontent.com/gen-cat=s1024" width="512">
      <code-block><div class="code-block-decoration"><span>Python</span><button>Copy</button></div><pre><code>print("orbit")</code></pre></code-block>
      <p>Orbits follow Kepler's laws.<source-footnote><sup class="superscript">1</sup></source-footnote></p>
    </div></message-content>
    <video src="blob:https://gemini.google.com/vid-1"></video>
    <immersive-entry-chip><span data-test-id="artifact-text">Orbit essay</span></immersive-entry-chip>
    <sources-list><a href="https://en.wikipedia.org/wiki/Kepler%27s_laws_of_planetary_motion">Kepler's laws</a></sources-list>
  </model-response>
</infinite-scroller>`;

describe('Gemini adapter (DOM)', () => {
  document.body.innerHTML = PAGE;
  const { conversation: conv } = parseGeminiDom(
    document,
    { url: (s) => async () => ({ data: new TextEncoder().encode(s) }) },
    { chatId: 'abc123def', title: null, model: '2.5 Pro', url: 'https://gemini.google.com/app/abc123def' },
  );

  it('reads user and model turns in order', () => {
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(conv.messages[0].blocks[0]).toEqual({ type: 'text', markdown: 'Draw a cat astronaut\nand explain orbits' });
    expect(conv.chat.title).toBe('Draw a cat astronaut');
  });

  it('converts the response to Markdown with fenced code and no UI noise', () => {
    const t = conv.messages[1].blocks.find((b) => b.type === 'text');
    const md = t && t.type === 'text' ? t.markdown : '';
    expect(md).toContain('Here is your **cat**:');
    expect(md).toContain('```python\nprint("orbit")\n```');
    expect(md).not.toContain('Copy');
    expect(md).not.toMatch(/laws\.\s*1/);
  });

  it('collects images, video, canvas and sources', () => {
    expect(conv.assets.map((a) => `${a.kind}:${a.origin}:${a.status}`)).toEqual([
      'file:user:unavailable',
      'image:ai:ok',
      'video:ai:ok',
      'artifact:ai:unavailable',
    ]);
    expect(conv.messages[1].blocks).toContainEqual({
      type: 'citation',
      title: "Kepler's laws",
      url: 'https://en.wikipedia.org/wiki/Kepler%27s_laws_of_planetary_motion',
    });
  });
});

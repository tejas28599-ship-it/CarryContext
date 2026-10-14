import { transform } from 'sucrase';
import type { Asset } from '../core/model';
import { escapeHtml } from '../core/util';
import { HL_VARS_DARK, HL_VARS_LIGHT, HLJS_CSS, highlight, markdownToHtml } from './mdhtml';

export type LibName = 'react' | 'react-dom' | 'tailwind' | 'mermaid';

/** Shared offline libraries, written once to assets/artifacts/_lib/. */
export const LIB_FILES: Record<LibName, string> = {
  react: 'react.production.min.js',
  'react-dom': 'react-dom.production.min.js',
  tailwind: 'tailwind.js',
  mermaid: 'mermaid.min.js',
};

export const LIB_DIR = 'assets/artifacts/_lib';

export interface Viewer {
  html: string;
  libs: LibName[];
}

const e = escapeHtml;
const lib = (n: LibName) => `<script src="_lib/${LIB_FILES[n]}"></script>`;
/** Safe to place inside a <script> element. */
const scriptSafe = (s: string) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const jsonInScript = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

const page = (title: string, head: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
${head}
</head>
<body>
${body}
</body>
</html>
`;

const DOC_STYLE = `<style>
:root{--bg:#fff;--ink:#1d1c1a;--muted:#6b6862;--line:#e7e4de;--code-bg:#f6f8fa;${HL_VARS_LIGHT}color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#171614;--ink:#ecebe8;--muted:#a3a09a;--line:#34322e;--code-bg:#0d1117;${HL_VARS_DARK}color-scheme:dark}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:820px;margin:0 auto;padding:40px 16px}
pre{background:var(--code-bg);border:1px solid var(--line);border-radius:10px;padding:14px 16px;overflow-x:auto}
code{font:13.5px/1.55 ui-monospace,"SF Mono",Menlo,Consolas,monospace}
table{border-collapse:collapse}th,td{border:1px solid var(--line);padding:6px 10px}
a{color:#c4552d}img{max-width:100%}
${HLJS_CSS}
</style>`;

function reactViewer(title: string, source: string): Viewer {
  let compiled: string | null = null;
  let error: string | null = null;
  try {
    compiled = transform(source, {
      transforms: ['jsx', 'typescript', 'imports'],
      production: true,
    }).code;
  } catch (err) {
    error = `This component couldn't be compiled: ${(err as Error).message}`;
  }

  const fallback = `
function showSource(msg){
  var root=document.getElementById('root');
  root.innerHTML='';
  var note=document.createElement('div');
  note.className='cc-note';note.textContent=msg;
  var pre=document.createElement('pre');pre.className='cc-src';
  pre.textContent=document.getElementById('cc-source').textContent;
  root.appendChild(note);root.appendChild(pre);
}`;

  const runner = compiled
    ? `
(function(){
  ${fallback}
  var iconStub = new Proxy({}, { get: function(_, name){
    if (name === '__esModule') return true;
    return function Icon(p){ var s=(p&&p.size)||24; return React.createElement('span',{'aria-hidden':true,style:{display:'inline-block',width:s,height:s}}); };
  }});
  var modules = { 'react': React, 'react-dom': ReactDOM, 'react-dom/client': ReactDOM, 'lucide-react': iconStub };
  function require(name){
    if (Object.prototype.hasOwnProperty.call(modules, name)) return modules[name];
    throw new Error('MISSING_LIB:' + name);
  }
  var module = { exports: {} };
  try {
    (function(require, module, exports, React){
${scriptSafe(compiled)}
    })(require, module, module.exports, React);
    var Comp = module.exports.default || module.exports;
    if (typeof Comp !== 'function') {
      var named = Object.keys(module.exports).map(function(k){ return module.exports[k]; }).filter(function(v){ return typeof v === 'function'; });
      Comp = named[0];
    }
    if (!Comp) throw new Error('No component exported');
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Comp));
  } catch (err) {
    var m = String(err && err.message || err);
    if (m.indexOf('MISSING_LIB:') === 0) {
      showSource('This artifact uses the library "' + m.slice(12) + '", which isn\\'t available offline. Its source code is shown below.');
    } else {
      showSource('This artifact couldn\\'t run offline (' + m + '). Its source code is shown below.');
    }
  }
})();`
    : `(function(){${fallback}showSource(${jsonInScript(error)});})();`;

  const head = `${lib('tailwind')}
${lib('react')}
${lib('react-dom')}
<style>body{margin:0}.cc-note{font:14px system-ui,sans-serif;background:#fff7e6;color:#5c3d00;border-bottom:1px solid #f0d9a8;padding:10px 16px}.cc-src{margin:0;padding:16px;font:13px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap}</style>`;
  const body = `<div id="root"></div>
<script type="text/plain" id="cc-source">${e(source)}</script>
<script>${runner}</script>`;
  return { html: page(title, head, body), libs: ['tailwind', 'react', 'react-dom'] };
}

/**
 * Build the double-clickable viewer for an artifact (PRD §6.4).
 * Returns null for HTML artifacts, whose source file is already the viewer.
 */
export function renderArtifactViewer(asset: Asset, source: string): Viewer | null {
  const kind = asset.artifact?.kind ?? 'code';
  const title = asset.title ?? asset.fileName;
  switch (kind) {
    case 'html':
      return null;
    case 'react':
      return reactViewer(title, source);
    case 'svg':
      return {
        html: page(title, '<style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#fff}svg{max-width:100%;height:auto}</style>', source),
        libs: [],
      };
    case 'mermaid':
      return {
        html: page(
          title,
          `${lib('mermaid')}<style>body{margin:0;padding:24px;font-family:system-ui,sans-serif}</style>`,
          `<pre class="mermaid">${e(source)}</pre>\n<script>mermaid.initialize({ startOnLoad: true, securityLevel: 'strict' });</script>`,
        ),
        libs: ['mermaid'],
      };
    case 'markdown':
      return { html: page(title, DOC_STYLE, `<main>${markdownToHtml(source)}</main>`), libs: [] };
    case 'code': {
      const lang = asset.artifact?.language ?? '';
      return {
        html: page(
          title,
          DOC_STYLE,
          `<main><h1 style="font-size:20px">${e(title)}</h1><pre><code class="hljs">${highlight(source, lang)}</code></pre></main>`,
        ),
        libs: [],
      };
    }
  }
}

export const PANEL_CSS = `
:host{all:initial}
*{box-sizing:border-box}
.root{
  --bg:#fffdfa;--surface:#f6f3ee;--ink:#1d1c1a;--muted:#6b6862;--line:#e5e0d8;
  --accent:#c4552d;--accent-ink:#fff;--accent-soft:#f8e6dd;--danger:#b42318;--ok:#2f7d4f;
  font:13.5px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);
}
@media (prefers-color-scheme:dark){.root{
  --bg:#1f1e1c;--surface:#2a2926;--ink:#ecebe8;--muted:#a3a09a;--line:#3a3834;
  --accent:#e8825c;--accent-ink:#1a120e;--accent-soft:#3b2a22;--danger:#f97066;--ok:#6fcf97;
}}
.launcher{
  position:fixed;right:20px;bottom:104px;z-index:2147483646;width:40px;height:40px;border-radius:12px;
  border:1px solid var(--line);background:var(--bg);color:var(--accent);cursor:pointer;
  display:grid;place-items:center;box-shadow:0 4px 14px rgba(0,0,0,.12);transition:transform .15s ease, box-shadow .15s ease;
}
.launcher:hover{transform:translateY(-1px);box-shadow:0 6px 18px rgba(0,0,0,.16)}
.launcher:focus-visible,.btn:focus-visible,.chip:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible,.x:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.launcher svg{width:20px;height:20px}
.panel{
  position:fixed;right:20px;bottom:20px;z-index:2147483647;width:368px;max-width:calc(100vw - 32px);
  max-height:calc(100vh - 40px);overflow:auto;background:var(--bg);border:1px solid var(--line);
  border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.22);
}
.head{display:flex;align-items:flex-start;gap:10px;padding:16px 16px 12px;border-bottom:1px solid var(--line)}
.brand{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
.title{font-size:15px;font-weight:650;line-height:1.3;margin-top:2px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.sub{color:var(--muted);font-size:12.5px;margin-top:2px}
.x{margin-left:auto;flex:none;border:0;background:transparent;color:var(--muted);cursor:pointer;width:28px;height:28px;border-radius:8px;font-size:18px;line-height:1}
.x:hover{background:var(--surface);color:var(--ink)}
.body{padding:14px 16px 16px;display:flex;flex-direction:column;gap:16px}
.label{font-size:11.5px;font-weight:650;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{border:1px solid var(--line);background:var(--bg);color:var(--ink);border-radius:999px;padding:5px 11px;font:inherit;font-size:13px;cursor:pointer}
.label-row{display:flex;align-items:baseline;justify-content:space-between}
.label-row .link{margin-bottom:8px}
.chip[aria-pressed="true"],.chip[aria-checked="true"]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.checks{display:grid;grid-template-columns:1fr;gap:2px}
.check{display:flex;align-items:center;gap:9px;padding:5px 2px;cursor:pointer;border-radius:6px}
.check input{accent-color:var(--accent);width:15px;height:15px;margin:0}
.check .n{margin-left:auto;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.check.zero{color:var(--muted)}
.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.row input[type=number]{width:64px;padding:5px 7px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
select{padding:5px 7px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
details summary{cursor:pointer;color:var(--muted);font-size:12.5px}
details .opts{display:flex;flex-direction:column;gap:10px;margin-top:10px}
.found{background:var(--surface);border-radius:10px;padding:9px 11px;color:var(--muted);font-size:12.5px}
.btn{width:100%;border:0;border-radius:11px;padding:11px 14px;background:var(--accent);color:var(--accent-ink);font:inherit;font-weight:650;font-size:14px;cursor:pointer}
.btn:disabled{opacity:.55;cursor:default}
.btn.secondary{background:var(--surface);color:var(--ink)}
.progress{display:flex;flex-direction:column;gap:10px;padding:6px 0}
.bar{height:6px;border-radius:99px;background:var(--surface);overflow:hidden}
.bar>i{display:block;height:100%;width:0;background:var(--accent);transition:width .25s ease}
.bar.indet>i{width:35%;animation:slide 1.1s ease-in-out infinite}
@keyframes slide{0%{transform:translateX(-100%)}100%{transform:translateX(290%)}}
@media (prefers-reduced-motion:reduce){.bar.indet>i{animation:none;width:100%;opacity:.5}}
.msg{font-size:13px}
.err{color:var(--danger);font-weight:600}
.okline{color:var(--ok);font-weight:650}
.note{color:var(--muted);font-size:12.5px}
.warn{font-size:12.5px;background:var(--accent-soft);border-radius:10px;padding:9px 11px}
.warn ul{margin:6px 0 0;padding-left:18px}
.link{background:none;border:0;padding:0;color:var(--accent);font:inherit;font-size:12.5px;cursor:pointer;text-decoration:underline}
`;

export const LOGO_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4 3v-3h-.5A2.5 2.5 0 0 1 4 13.5z"/><path d="M12 8v5m0 0-2-2m2 2 2-2"/></svg>`;

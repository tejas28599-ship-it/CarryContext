import { adapterFor } from '../adapters';

const msg = document.getElementById('msg')!;
const title = document.getElementById('title')!;
const open = document.getElementById('open') as HTMLButtonElement;

document.getElementById('rebuild')!.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('rebuild.html') });
  window.close();
});

async function openPanel(tabId: number) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: 'cc-open-panel' });
    if (res?.ok) window.close();
    else msg.textContent = 'Open a chat (not the home page) to export it.';
  } catch {
    msg.textContent = 'Reload this page once so CarryContext can connect to it, then try again.';
  }
}

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ? new URL(tab.url) : null;
  const adapter = url ? adapterFor(url) : null;
  if (!tab?.id || !url || !adapter) {
    title.textContent = 'Nothing to export here';
    msg.textContent = 'Open a chat on chatgpt.com, claude.ai or gemini.google.com.';
    return;
  }
  if (!adapter.chatId(url)) {
    msg.textContent = 'Open a chat (not the home page) to export it.';
    return;
  }
  msg.textContent = 'Choose formats and what to include, then export.';
  open.hidden = false;
  open.addEventListener('click', () => openPanel(tab.id!));
  open.focus();
})();

/* ============================================================
   Web Reading Tracker — service worker
   Owns every write to storage so the popup, the context menu
   and the keyboard shortcut can't disagree about the format.
   ============================================================ */

const KEY = 'wrt_items';

/* ---------- storage helpers ---------- */
async function getItems() {
  const { [KEY]: items } = await chrome.storage.local.get(KEY);
  return Array.isArray(items) ? items : [];
}

async function setItems(items) {
  await chrome.storage.local.set({ [KEY]: items });
  chrome.runtime.sendMessage({ type: 'ITEMS_CHANGED' }).catch(() => {});
}

/* Saves an item, or merges into the existing one if the same URL
   was captured before — re-reading a page shouldn't create a duplicate. */
async function saveItem(item) {
  const items = await getItems();
  const existing = items.findIndex(i => i.url === item.url);

  if (existing !== -1 && item.kind === 'page') {
    items[existing] = { ...items[existing], ...item, id: items[existing].id, savedAt: items[existing].savedAt, read: items[existing].read, updatedAt: Date.now() };
  } else {
    items.unshift(item);
  }

  await setItems(items);
  return item;
}

function makeItem(fields) {
  return {
    id: crypto.randomUUID(),
    savedAt: Date.now(),
    updatedAt: Date.now(),
    read: false,
    note: '',
    ...fields
  };
}

/* ---------- badge feedback ---------- */
async function flashBadge(text, colour) {
  await chrome.action.setBadgeBackgroundColor({ color: colour });
  await chrome.action.setBadgeText({ text });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 1600);
}

/* ============================================================
   PAGE EXTRACTOR
   Injected into the tab. Must be self-contained — it runs in the
   page's world and can't reach anything defined in this file.
   ============================================================ */
function extractFromPage() {
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();

  const selection = clean(window.getSelection()?.toString());

  // Score candidate containers by how much prose they hold.
  function mainText() {
    const candidates = [...document.querySelectorAll('article, main, [role="main"], .post, .entry-content, .article-body')];
    let best = null, bestScore = 0;

    for (const el of candidates) {
      const score = [...el.querySelectorAll('p')].reduce((n, p) => n + p.innerText.length, 0);
      if (score > bestScore) { bestScore = score; best = el; }
    }

    if (!best) {
      // Fall back to whichever ancestor holds the densest cluster of paragraphs.
      const paras = [...document.querySelectorAll('p')].filter(p => p.innerText.trim().length > 60);
      const groups = new Map();
      for (const p of paras) {
        const parent = p.parentElement;
        if (!parent) continue;
        groups.set(parent, (groups.get(parent) || 0) + p.innerText.length);
      }
      best = [...groups.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || document.body;
    }

    return clean([...best.querySelectorAll('p')].map(p => p.innerText).join(' ')) || clean(document.body.innerText);
  }

  const meta = n =>
    document.querySelector(`meta[property="og:${n}"]`)?.content ||
    document.querySelector(`meta[name="${n}"]`)?.content || '';

  const full = selection || mainText();
  const words = full ? full.split(/\s+/).length : 0;

  return {
    url: location.href.split('#')[0],
    title: clean(meta('title') || document.title) || location.hostname,
    site: clean(meta('site_name')) || location.hostname.replace(/^www\./, ''),
    description: clean(meta('description')),
    text: full,
    excerpt: full.slice(0, 600),
    wordCount: words,
    minutes: Math.max(1, Math.round(words / 220)),
    kind: selection ? 'selection' : 'page'
  };
}

/* ---------- toast shown in the page after a capture ---------- */
function showToast(message) {
  document.getElementById('wrt-toast')?.remove();
  const el = document.createElement('div');
  el.id = 'wrt-toast';
  el.textContent = message;
  Object.assign(el.style, {
    position: 'fixed', bottom: '22px', right: '22px', zIndex: 2147483647,
    background: '#0F2231', color: '#fff', padding: '12px 18px',
    borderRadius: '10px', font: '500 13px/1.4 system-ui, sans-serif',
    boxShadow: '0 8px 28px rgba(0,0,0,.28)', borderLeft: '3px solid #00A88F',
    opacity: '0', transform: 'translateY(8px)', transition: 'opacity .22s, transform .22s'
  });
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'none'; });
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 240);
  }, 2000);
}

/* ============================================================
   CAPTURE
   ============================================================ */
async function captureTab(tab) {
  if (!tab?.id || !/^https?:/.test(tab.url || '')) {
    await flashBadge('—', '#B0392B');
    return { ok: false, reason: 'Chrome pages and local files can\'t be captured.' };
  }

  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractFromPage
    });

    if (!result || !result.text) {
      await flashBadge('—', '#B0392B');
      return { ok: false, reason: 'No readable text found on this page.' };
    }

    const item = makeItem({ ...result, favicon: tab.favIconUrl || '' });
    await saveItem(item);
    await flashBadge('✓', '#00A88F');

    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: showToast,
      args: [result.kind === 'selection' ? 'Selection saved' : 'Page saved to Reading Tracker']
    }).catch(() => {});

    return { ok: true, item };
  } catch (e) {
    await flashBadge('—', '#B0392B');
    return { ok: false, reason: 'This page blocks extensions from reading it.' };
  }
}

/* ---------- context menu ---------- */
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'wrt-save-selection',
      title: 'Save selection to Reading Tracker',
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: 'wrt-save-page',
      title: 'Save this page to Reading Tracker',
      contexts: ['page']
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'wrt-save-selection' && info.selectionText) {
    const text = info.selectionText.replace(/\s+/g, ' ').trim();
    const words = text.split(/\s+/).length;
    const item = makeItem({
      url: (info.pageUrl || tab.url).split('#')[0],
      title: tab.title || 'Untitled',
      site: new URL(tab.url).hostname.replace(/^www\./, ''),
      favicon: tab.favIconUrl || '',
      description: '',
      text,
      excerpt: text.slice(0, 600),
      wordCount: words,
      minutes: Math.max(1, Math.round(words / 220)),
      kind: 'selection'
    });
    await saveItem(item);
    await flashBadge('✓', '#00A88F');
    chrome.scripting.executeScript({ target: { tabId: tab.id }, func: showToast, args: ['Selection saved'] }).catch(() => {});
  } else if (info.menuItemId === 'wrt-save-page') {
    captureTab(tab);
  }
});

/* ---------- keyboard shortcut ---------- */
chrome.commands.onCommand.addListener(async command => {
  if (command !== 'capture-page') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  captureTab(tab);
});

/* ---------- messages from the popup ---------- */
chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  (async () => {
    if (msg.type === 'CAPTURE') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      respond(await captureTab(tab));
    } else if (msg.type === 'GET_ITEMS') {
      respond(await getItems());
    } else if (msg.type === 'UPDATE_ITEM') {
      const items = await getItems();
      const i = items.findIndex(x => x.id === msg.id);
      if (i !== -1) { items[i] = { ...items[i], ...msg.patch, updatedAt: Date.now() }; await setItems(items); }
      respond({ ok: i !== -1 });
    } else if (msg.type === 'DELETE_ITEM') {
      await setItems((await getItems()).filter(x => x.id !== msg.id));
      respond({ ok: true });
    } else if (msg.type === 'CLEAR_ALL') {
      await setItems([]);
      respond({ ok: true });
    }
  })();
  return true; // keep the channel open for the async respond
});

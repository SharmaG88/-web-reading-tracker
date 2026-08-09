/* ============================================================
   Web Reading Tracker — popup
   ============================================================ */

const $ = id => document.getElementById(id);
const send = msg => chrome.runtime.sendMessage(msg);

let items = [];
let filter = 'all';
let query = '';

/* ---------- utilities ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 604800) return Math.floor(s / 86400) + 'd ago';
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function toast(text) {
  const el = $('status');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.hidden = true; }, 1900);
}

function download(filename, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  chrome.downloads
    ? chrome.downloads.download({ url, filename })
    : Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ---------- rendering ---------- */
function visible() {
  const q = query.toLowerCase();
  return items.filter(i => {
    if (filter === 'unread' && i.read) return false;
    if (filter === 'read' && !i.read) return false;
    if (filter === 'selection' && i.kind !== 'selection') return false;
    if (!q) return true;
    return (i.title + ' ' + i.site + ' ' + i.text).toLowerCase().includes(q);
  });
}

function renderStats() {
  const unread = items.filter(i => !i.read);
  const words = unread.reduce((n, i) => n + (i.wordCount || 0), 0);
  const mins = unread.reduce((n, i) => n + (i.minutes || 0), 0);
  $('stat-total').textContent = items.length;
  $('stat-unread').textContent = unread.length;
  $('stat-words').textContent = words > 999 ? (words / 1000).toFixed(1) + 'k' : words;
  $('stat-time').textContent = mins > 59 ? Math.round(mins / 60) + 'h' : mins + 'm';
}

function render() {
  renderStats();
  const rows = visible();
  const list = $('list');

  $('empty').hidden = items.length !== 0;
  list.innerHTML = '';

  if (items.length && !rows.length) {
    list.innerHTML = '<p class="empty">No saved items match that.</p>';
    return;
  }

  for (const i of rows) {
    const card = document.createElement('article');
    card.className = 'card' + (i.read ? ' is-read' : '');
    card.innerHTML = `
      <div class="card-head">
        <img class="fav" src="${esc(i.favicon)}" alt="" onerror="this.style.visibility='hidden'">
        <h3><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a></h3>
      </div>
      <div class="meta">
        <span>${esc(i.site)}</span>
        <span>·</span>
        <span>${ago(i.savedAt)}</span>
        <span>·</span>
        <span>${i.minutes} min</span>
        ${i.kind === 'selection' ? '<span class="tag clip">Clip</span>' : ''}
      </div>
      <p class="excerpt">${esc(i.excerpt)}</p>
      <div class="card-actions">
        <button class="mini toggle ${i.read ? 'on' : ''}">${i.read ? 'Read' : 'Mark read'}</button>
        <button class="mini expand">Full text</button>
        <button class="mini copy">Copy</button>
        <button class="mini del">Delete</button>
      </div>`;

    const excerpt = card.querySelector('.excerpt');

    card.querySelector('.toggle').addEventListener('click', async () => {
      await send({ type: 'UPDATE_ITEM', id: i.id, patch: { read: !i.read } });
      i.read = !i.read;
      render();
    });

    card.querySelector('.expand').addEventListener('click', e => {
      const open = excerpt.classList.toggle('open');
      excerpt.textContent = open ? i.text : i.excerpt;
      e.target.textContent = open ? 'Collapse' : 'Full text';
    });

    card.querySelector('.copy').addEventListener('click', async e => {
      await navigator.clipboard.writeText(`${i.title}\n${i.url}\n\n${i.text}`);
      e.target.textContent = 'Copied';
      setTimeout(() => { e.target.textContent = 'Copy'; }, 1400);
    });

    card.querySelector('.del').addEventListener('click', async () => {
      await send({ type: 'DELETE_ITEM', id: i.id });
      items = items.filter(x => x.id !== i.id);
      render();
      toast('Deleted');
    });

    list.appendChild(card);
  }
}

/* ---------- data ---------- */
async function load() {
  items = (await send({ type: 'GET_ITEMS' })) || [];
  render();
}

/* ---------- events ---------- */
$('capture').addEventListener('click', async e => {
  const btn = e.target;
  btn.disabled = true;
  btn.textContent = 'Capturing…';

  const res = await send({ type: 'CAPTURE' });

  btn.disabled = false;
  btn.textContent = 'Capture page';

  if (res?.ok) { await load(); toast('Saved'); }
  else toast(res?.reason || 'Could not capture this page');
});

$('search').addEventListener('input', e => { query = e.target.value.trim(); render(); });

$('chips').addEventListener('click', e => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  filter = chip.dataset.filter;
  document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
  render();
});

$('export-md').addEventListener('click', () => {
  if (!items.length) return toast('Nothing to export');
  const md = ['# Reading list', '', `_${items.length} items · exported ${new Date().toLocaleDateString()}_`, '']
    .concat(items.map(i => [
      `## ${i.title}`,
      `[${i.site}](${i.url}) · ${new Date(i.savedAt).toLocaleDateString()} · ${i.minutes} min · ${i.read ? 'read' : 'unread'}`,
      '',
      i.text,
      ''
    ].join('\n')))
    .join('\n');
  download('reading-list.md', md, 'text/markdown');
  toast('Markdown exported');
});

$('export-json').addEventListener('click', () => {
  if (!items.length) return toast('Nothing to export');
  download('reading-list.json', JSON.stringify(items, null, 2), 'application/json');
  toast('JSON exported');
});

$('clear').addEventListener('click', async e => {
  if (e.target.dataset.armed !== '1') {
    e.target.dataset.armed = '1';
    e.target.textContent = 'Sure?';
    setTimeout(() => { e.target.dataset.armed = '0'; e.target.textContent = 'Clear all'; }, 3000);
    return;
  }
  await send({ type: 'CLEAR_ALL' });
  items = [];
  e.target.dataset.armed = '0';
  e.target.textContent = 'Clear all';
  render();
  toast('Library cleared');
});

chrome.runtime.onMessage.addListener(msg => { if (msg.type === 'ITEMS_CHANGED') load(); });

load();

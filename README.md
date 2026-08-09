# Web Reading Tracker

A Chrome extension that captures webpage text in a single click, so articles, notes and reference material land somewhere you can actually find them again.

Built with vanilla JavaScript and the Chrome Extension APIs — no framework, no build step, no bundler.

---

## What it does

Save a whole article, or select a passage and save just that. Everything lands in a local library you can search, filter and mark as read. Nothing leaves your machine.

| | |
|---|---|
| **Three ways to capture** | The popup button, `Ctrl+Shift+S`, or right-click → save page / save selection |
| **Readable text extraction** | Scores candidate containers (`<article>`, `<main>`, densest paragraph cluster) rather than dumping the whole DOM, so navigation and footers stay out |
| **Reading queue** | Unread/read state, word count, and an estimated time-to-read at 220 wpm |
| **Search** | Across titles, sites and full captured text |
| **Filters** | All · Unread · Read · Clips (selections only) |
| **Export** | Markdown for notes apps, JSON for anything else |
| **Deduplication** | Re-capturing a page updates the existing entry instead of stacking copies |
| **Dark mode** | Follows the system setting |

---

## Install

Not on the Chrome Web Store — load it unpacked:

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select this folder
4. Pin the extension so the icon stays visible

Works in any Chromium browser — Chrome, Edge, Brave, Arc.

---

## Files

```
manifest.json    Manifest V3 config, permissions, keyboard shortcut
background.js    Service worker — extraction, storage, context menus
popup.html       Library UI
popup.css        Styles (light + dark)
popup.js         Render, search, filter, export
icons/           16 / 48 / 128 px
```

---

## How it works

**Storage.** Everything sits in `chrome.storage.local` under one key. The service worker owns every write, so the popup, context menu and keyboard shortcut can't disagree about the record shape.

**Extraction.** `extractFromPage` is injected into the tab on demand via `chrome.scripting.executeScript` — there's no always-on content script. It checks for a selection first; failing that, it scores semantic containers by how much paragraph text they hold and falls back to the densest paragraph cluster on the page.

**Permissions.** `activeTab` and `scripting` mean the extension can only read a page when you explicitly act on it. There are no host permissions, so it has no standing access to your browsing.

**Record shape:**

```js
{
  id, url, title, site, favicon,
  text, excerpt, wordCount, minutes,
  kind: 'page' | 'selection',
  read: false, note: '',
  savedAt, updatedAt
}
```

---

## Limitations

- Chrome blocks extensions on `chrome://` pages, the Web Store, and other extensions' pages. Capturing there fails with a message rather than silently.
- Extraction is heuristic. It handles article-shaped pages well and struggles on heavy single-page apps that render prose into non-semantic containers.
- Storage is local and not synced. Export to JSON before moving browsers.

---

## Possible next steps

- Tags and a note field per item (the record already carries `note`)
- Full-text highlighting of search matches
- A dedicated library page for larger screens, via `chrome_url_overrides`
- Sync through `chrome.storage.sync` (needs chunking — the quota is 8 KB per item)

---

## Author

**Gagan Sharma** — [github.com/SharmaG88](https://github.com/SharmaG88)

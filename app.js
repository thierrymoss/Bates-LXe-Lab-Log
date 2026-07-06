// ── Clock ──
function updateClock() {
  const now = new Date();
  document.getElementById('live-clock').textContent =
    now.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }) +
    ' · ' + now.toLocaleTimeString('en-US', { hour12: false });
}
updateClock();
setInterval(updateClock, 1000);

// ── Data store ──
// Each entry: { id, title, author, body, images:[{dataUrl,name}], date: Date, tsLabel: string }
let entries = [];
let entryCounter = 0;
const storageStatusEl = document.getElementById('storage-status');

// ── Image handling ──
let pendingImages = [];
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const previewStrip = document.getElementById('preview-strip');

function handleFiles(files) {
  Array.from(files).forEach(file => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const img = { dataUrl: ev.target.result, name: file.name };
      pendingImages.push(img);
      addPreviewThumb(img, pendingImages.length - 1);
    };
    reader.readAsDataURL(file);
  });
  fileInput.value = '';
}

function addPreviewThumb(img, idx) {
  const wrap = document.createElement('div');
  wrap.className = 'preview-thumb';
  wrap.dataset.idx = idx;
  const el = document.createElement('img');
  el.src = img.dataUrl; el.alt = img.name;
  const btn = document.createElement('button');
  btn.textContent = '✕';
  btn.addEventListener('click', () => {
    pendingImages.splice(+wrap.dataset.idx, 1);
    wrap.remove();
    document.querySelectorAll('.preview-thumb').forEach((el, i) => { el.dataset.idx = i; });
  });
  wrap.appendChild(el); wrap.appendChild(btn);
  previewStrip.appendChild(wrap);
}

dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault(); dropZone.classList.remove('drag-over');
  handleFiles(e.dataTransfer.files);
});
fileInput.addEventListener('change', () => handleFiles(fileInput.files));

// ── Local storage via server ──
const submitBtn = document.getElementById('submit-btn');
submitBtn.addEventListener('click', () => submitEntry());

let serverAvailable = false;
async function checkServer() {
  try {
    const res = await fetch('/api/entries');
    serverAvailable = res.ok;
  } catch (err) {
    serverAvailable = false;
  }

  if (serverAvailable) {
    updateStorageStatus('Local log service available — using Log Entries folder.', true);
    submitBtn.disabled = false;
    await loadEntriesFromFolder();
  } else {
    updateStorageStatus('Local log service unavailable. Run: python server.py', false);
    submitBtn.disabled = false;
  }
}

checkServer();

function updateStorageStatus(message, ready = false) {
  storageStatusEl.textContent = message;
  storageStatusEl.classList.toggle('ready', ready);
}

async function loadEntriesFromFolder() {
  try {
    const response = await fetch('/api/entries');
    if (!response.ok) throw new Error('Unable to load entries');
    const loaded = await response.json();

    loaded.forEach(e => {
      e.date = new Date(e.date);
      if (!e.tsLabel) {
        const d = new Date(e.date);
        e.tsLabel = d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }) +
          ' · ' + d.toLocaleTimeString('en-US', { hour12: false });
      }
      if (!Array.isArray(e.images)) e.images = [];
    });

    loaded.sort((a, b) => b.date - a.date);
    entries = loaded;
    entryCounter = Math.max(entryCounter, 0, ...entries.map(e => Number(e.id) || 0));
    applyFilter();
    updateStorageStatus(`Loaded ${entries.length} entries from the Log Entries folder.`, true);
  } catch (err) {
    console.error(err);
    updateStorageStatus('Unable to reach the local log service.', false);
  }
}

async function saveEntryToFolder(entry) {
  try {
    submitBtn.disabled = true;
    const response = await fetch('/api/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry)
    });

    if (!response.ok) throw new Error('Unable to save entry');
    const data = await response.json();
    updateStorageStatus('Entry saved to the Log Entries folder.', true);

    if (data && data.entry) {
      const srv = data.entry;
      srv.date = new Date(srv.date);
      if (!srv.tsLabel) {
        const d = new Date(srv.date);
        srv.tsLabel = d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }) +
          ' · ' + d.toLocaleTimeString('en-US', { hour12: false });
      }
      if (!Array.isArray(srv.images)) srv.images = [];

      const idx = entries.findIndex(e => String(e.id) === String(srv.id));
      if (idx !== -1) {
        entries[idx] = srv;
      } else {
        entries.unshift(srv);
      }
      entryCounter = Math.max(entryCounter, Number(srv.id) || 0);
      applyFilter();
    }

    return true;
  } catch (err) {
    console.error(err);
    updateStorageStatus('Unable to save the entry.', false);
    return false;
  } finally {
    submitBtn.disabled = false;
  }
}

async function submitEntry() {
  const title = document.getElementById('entry-title').value.trim();
  const author = document.getElementById('entry-author').value.trim();
  const body = document.getElementById('entry-body').value.trim();
  if (!author) {
    updateStorageStatus('Author(s) is required.', false);
    return;
  }
  if (!title && !body && pendingImages.length === 0) return;

  entryCounter++;
  const now = new Date();
  const tsLabel = now.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
    + ' · ' + now.toLocaleTimeString('en-US', { hour12: false });

  const entry = { id: entryCounter, title, author, body, images: [...pendingImages], date: now, tsLabel };
  entries.unshift(entry);
  applyFilter();

  const saved = await saveEntryToFolder(entry);
  if (!saved) {
    updateStorageStatus('Entry shown in the session log, but could not be saved to disk.', false);
    return;
  }

  document.getElementById('entry-title').value = '';
  document.getElementById('entry-body').value = '';
  pendingImages = [];
  previewStrip.innerHTML = '';

  await loadEntriesFromFolder();
}

// ── Date filter ──
const filterFrom = document.getElementById('filter-from');
const filterTo = document.getElementById('filter-to');
const searchInput = document.getElementById('entry-search');
const filterBadge = document.getElementById('filter-badge');
const noResults = document.getElementById('no-results');

filterFrom.addEventListener('change', applyFilter);
filterTo.addEventListener('change', applyFilter);
searchInput.addEventListener('input', applyFilter);

document.getElementById('btn-clear-filter').addEventListener('click', () => {
  filterFrom.value = '';
  filterTo.value = '';
  searchInput.value = '';
  applyFilter();
});

function toLocalDateString(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function applyFilter() {
  const from = filterFrom.value;
  const to = filterTo.value;
  const query = searchInput.value.trim().toLowerCase();
  const isFiltered = from || to || query;

  filterBadge.classList.toggle('visible', !!isFiltered);

  const visible = entries.filter(e => {
    const ds = toLocalDateString(e.date);
    if (from && ds < from) return false;
    if (to && ds > to) return false;
    if (query) {
      const haystack = [e.title, e.author, e.body]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  renderFeed(visible);

  const countEl = document.getElementById('entry-count');
  if (isFiltered) {
    countEl.textContent = `${visible.length} of ${entries.length} entries`;
  } else {
    countEl.textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
  }

  document.getElementById('empty-state').style.display = entries.length === 0 ? 'flex' : 'none';
  noResults.style.display = (entries.length > 0 && visible.length === 0) ? 'block' : 'none';
}

function renderFeed(list) {
  document.querySelectorAll('.entry').forEach(el => el.remove());
  const anchor = document.getElementById('no-results');

  for (let i = list.length - 1; i >= 0; i--) {
    const article = buildEntryEl(list[i]);
    anchor.insertAdjacentElement('afterend', article);
  }
}

function buildEntryEl(e) {
  const article = document.createElement('article');
  article.className = 'entry';
  article.dataset.entryId = e.id;

  const imgHtml = e.images.length > 0
    ? `<div class="entry-images">${e.images.map(i =>
        `<img src="${i.dataUrl}" alt="${escHtml(i.name)}" title="${escHtml(i.name)}" />`).join('')}</div>`
    : '';

  article.innerHTML = `
      <div class="entry-meta">
        <span class="entry-ts">${e.tsLabel}</span>
        ${e.author ? `<span class="entry-author">${escHtml(e.author)}</span>` : ''}
        <span class="entry-id">#${String(e.id).padStart(4, '0')}</span>
      </div>
      ${e.title ? `<div class="entry-title">${escHtml(e.title)}</div>` : ''}
      ${e.body  ? `<div class="entry-body">${escHtml(e.body)}</div>` : ''}
      ${imgHtml}`;

  article.querySelectorAll('.entry-images img').forEach(img => {
    img.addEventListener('click', () => openLightbox(img.src));
  });

  return article;
}

function escHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

const lightbox = document.getElementById('lightbox');
const lightboxImg = document.getElementById('lightbox-img');

function openLightbox(src) { lightboxImg.src = src; lightbox.classList.add('open'); }

document.getElementById('lightbox-close').addEventListener('click', () => lightbox.classList.remove('open'));
lightbox.addEventListener('click', e => { if (e.target === lightbox) lightbox.classList.remove('open'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') lightbox.classList.remove('open'); });

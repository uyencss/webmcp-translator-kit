// WebMCP Translator Kit — Popup Module: Error Log View
// Fetches, deduplicates, renders error log items, and handles log clearing.

export const NON_RETRYABLE_LOG_CODES = Object.freeze(new Set(['ABORTED', 'SITE_NOT_ALLOWED']));

export function isRetryableLogCode(code) {
  return !NON_RETRYABLE_LOG_CODES.has(String(code || '').trim().toUpperCase());
}

export function deduplicateLogEntries(entries = []) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const grouped = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const prev = grouped[grouped.length - 1];
    const sameAsPrev = prev &&
      (prev.code || 'ERROR') === (entry.code || 'ERROR') &&
      (prev.model || '') === (entry.model || '') &&
      (prev.message || '') === (entry.message || '');
    if (sameAsPrev) {
      prev.count = (prev.count || 1) + 1;
    } else {
      grouped.push({ ...entry, count: typeof entry.count === 'number' && entry.count > 1 ? entry.count : 1 });
    }
  }
  return grouped;
}

export async function fetchErrorLogEntries({ sendMsg }) {
  let entries = [];
  try {
    const resp = await sendMsg({ action: 'GET_ERROR_LOG' });
    if (resp && resp.ok && Array.isArray(resp.entries) && resp.entries.length > 0) {
      entries = resp.entries;
    }
  } catch {}

  if (entries.length === 0 && typeof chrome !== 'undefined' && chrome.storage) {
    if (chrome.storage.local) {
      try {
        const stored = await chrome.storage.local.get(['errorLog']);
        if (Array.isArray(stored?.errorLog) && stored.errorLog.length > 0) {
          entries = stored.errorLog;
        }
      } catch {}
    }
    if (entries.length === 0 && chrome.storage.session) {
      try {
        const stored = await chrome.storage.session.get(['errorLog']);
        if (Array.isArray(stored?.errorLog) && stored.errorLog.length > 0) {
          entries = stored.errorLog;
        }
      } catch {}
    }
  }
  return entries;
}

export function renderEmptyLogState(logList, t, currentUiLocale) {
  if (!logList) return;
  logList.innerHTML = '';
  const emptyDiv = document.createElement('div');
  emptyDiv.className = 'log-empty';
  emptyDiv.textContent = t(currentUiLocale, 'log_empty');
  logList.appendChild(emptyDiv);
}

export async function clearErrorLogs({ logList, sendMsg, t, currentUiLocale }) {
  await sendMsg({ action: 'CLEAR_ERROR_LOG' });
  renderEmptyLogState(logList, t, currentUiLocale);
}

export function renderLogEntryItem(entry, idx, highlightFirst, retryBtn) {
  const code = entry.code || 'ERROR';
  const isAborted = String(code || '').trim().toUpperCase() === 'ABORTED';
  const item = document.createElement('div');
  item.className = 'log-item'
    + (idx === 0 && highlightFirst ? ' highlight' : '')
    + (isAborted ? ' is-aborted' : '');

  const header = document.createElement('div');
  header.className = 'log-item-header';

  const timeSpan = document.createElement('span');
  timeSpan.className = 'log-time log-item-time';
  try {
    const d = new Date(entry.time);
    timeSpan.textContent = isNaN(d.getTime()) ? String(entry.time || '') : d.toLocaleTimeString();
  } catch {
    timeSpan.textContent = String(entry.time || '');
  }

  const codeSpan = document.createElement('span');
  codeSpan.className = 'log-code log-item-code';
  codeSpan.textContent = code;

  header.appendChild(timeSpan);
  header.appendChild(codeSpan);

  if (typeof entry.count === 'number' && entry.count > 1) {
    const countSpan = document.createElement('span');
    countSpan.className = 'log-count';
    countSpan.textContent = `×${entry.count}`;
    header.appendChild(countSpan);
  }

  if (retryBtn) header.appendChild(retryBtn);

  item.appendChild(header);

  if (entry.model) {
    const metaRow = document.createElement('div');
    metaRow.className = 'log-item-meta';
    const modelSpan = document.createElement('span');
    modelSpan.className = 'log-model log-item-model';
    modelSpan.textContent = entry.model;
    modelSpan.title = entry.model;
    metaRow.appendChild(modelSpan);
    item.appendChild(metaRow);
  }

  const msgDiv = document.createElement('div');
  msgDiv.className = 'log-message log-item-msg';
  msgDiv.textContent = entry.message || '';

  item.appendChild(msgDiv);
  return item;
}

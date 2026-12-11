'use strict';

const MAX_OVERVIEW_HISTORY = 100;
const MAX_POST_HISTORY = 300;

async function appendHistory(storageKey, items, maxLen) {
  const stored = await chrome.storage.local.get([storageKey]);
  const history = Array.isArray(stored[storageKey]) ? stored[storageKey] : [];
  const next = [...items, ...history].slice(0, maxLen);
  await chrome.storage.local.set({ [storageKey]: next });
}

async function postJson(url, body, authToken) {
  const headers = { 'Content-Type': 'application/json' };
  if (authToken && String(authToken).trim()) {
    headers.Authorization = `Bearer ${String(authToken).trim()}`;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text().catch(() => '');
  return { ok: res.ok, status: res.status, text: text.slice(0, 200) };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'PUSH_SYNC_RECORD') {
    (async () => {
      const { payload, webhookUrl, authToken, saveLocalOnly } = msg;
      if (!payload || typeof payload !== 'object') {
        sendResponse({ ok: false, error: '无效的数据载荷' });
        return;
      }
      if (saveLocalOnly || !webhookUrl) {
        await appendHistory('syncHistory', [{ ...payload, delivery: 'local_only' }], MAX_OVERVIEW_HISTORY);
        sendResponse({ ok: true, localOnly: true });
        return;
      }
      try {
        const res = await postJson(webhookUrl, payload, authToken);
        if (!res.ok) {
          sendResponse({ ok: false, status: res.status, error: `HTTP ${res.status}: ${res.text}` });
          return;
        }
        await appendHistory('syncHistory', [{ ...payload, delivery: 'webhook_ok' }], MAX_OVERVIEW_HISTORY);
        sendResponse({ ok: true, status: res.status });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    })();
    return true;
  }

  if (msg?.type === 'PUSH_POST_RECORDS') {
    (async () => {
      const { records, webhookUrl, authToken, saveLocalOnly } = msg;
      if (!Array.isArray(records) || records.length === 0) {
        sendResponse({ ok: false, error: '没有可同步的作品明细' });
        return;
      }
      if (saveLocalOnly || !webhookUrl) {
        await appendHistory(
          'postHistory',
          records.map((r) => ({ ...r, delivery: 'local_only' })),
          MAX_POST_HISTORY
        );
        sendResponse({ ok: true, localOnly: true, syncedCount: records.length });
        return;
      }

      let syncedCount = 0;
      const delivered = [];
      try {
        // Send one flat JSON record per post so zero-code Feishu Bitable Webhook adds 1 row per post directly.
        for (const rec of records) {
          const res = await postJson(webhookUrl, rec, authToken);
          if (!res.ok) {
            if (delivered.length > 0) {
              await appendHistory('postHistory', delivered, MAX_POST_HISTORY);
            }
            sendResponse({
              ok: false,
              syncedCount,
              error: `已成功 ${syncedCount}/${records.length} 条，第 ${syncedCount + 1} 条失败 (HTTP ${res.status})`,
            });
            return;
          }
          syncedCount += 1;
          delivered.push({ ...rec, delivery: 'webhook_ok' });
        }
        await appendHistory('postHistory', delivered, MAX_POST_HISTORY);
        sendResponse({ ok: true, syncedCount });
      } catch (err) {
        if (delivered.length > 0) {
          await appendHistory('postHistory', delivered, MAX_POST_HISTORY);
        }
        sendResponse({ ok: false, syncedCount, error: err?.message || String(err) });
      }
    })();
    return true;
  }

  return false;
});

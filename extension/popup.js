(() => {
  'use strict';

  const P = globalThis.SocialSyncParser;
  const METRIC_LABELS = {
    followers: '粉丝数',
    views: '播放 / 阅读',
    impressions: '曝光 / 展现',
    likes: '点赞 / 获赞',
    comments: '评论数',
    favorites: '收藏数',
    shares: '分享 / 转发',
    profile_clicks: '主页访问',
  };

  const state = {
    mode: 'overview', // 'overview' | 'posts'
    tabId: null,
    platform: '',
    platformLabel: '未识别',
    sourceUrl: '',
    date: P.todayCst(),
    metrics: {},
    posts: [],
    captureMode: 'manual_click',
  };

  const $ = (id) => document.getElementById(id);

  function setStatus(text, kind = '') {
    const el = $('status-bar');
    el.textContent = text;
    el.className = `status-bar${kind ? ' ' + kind : ''}`;
  }

  function switchMode(mode) {
    state.mode = mode;
    const isOverview = mode === 'overview';
    $('tab-overview').classList.toggle('active', isOverview);
    $('tab-overview').setAttribute('aria-selected', String(isOverview));
    $('tab-posts').classList.toggle('active', !isOverview);
    $('tab-posts').setAttribute('aria-selected', String(!isOverview));
    $('panel-overview').classList.toggle('hidden', !isOverview);
    $('panel-posts').classList.toggle('hidden', isOverview);
    $('sync-btn').textContent = isOverview
      ? '同步账号总览到飞书'
      : `同步 ${state.posts.length} 条作品明细到飞书`;
  }

  function renderMetrics(metrics) {
    const grid = $('metrics-grid');
    grid.innerHTML = '';
    const entries = Object.entries(metrics || {}).filter(([, v]) => Number.isFinite(v));
    if (entries.length === 0) {
      const div = document.createElement('div');
      div.className = 'empty-hint';
      div.textContent = '暂未自动识别到总览指标，可点「重新识别」或用下方「粘贴后台文字解析」。';
      grid.appendChild(div);
      return;
    }
    for (const [k, v] of entries) {
      const tile = document.createElement('div');
      tile.className = 'metric-tile';
      const label = document.createElement('div');
      label.className = 'metric-label';
      label.textContent = METRIC_LABELS[k] || k;
      const val = document.createElement('div');
      val.className = 'metric-value';
      val.textContent = Number(v).toLocaleString('en-US');
      tile.appendChild(label);
      tile.appendChild(val);
      grid.appendChild(tile);
    }
  }

  function renderPosts(posts) {
    const list = $('posts-list');
    list.innerHTML = '';
    $('post-count-pill').textContent = String(posts.length);
    if (state.mode === 'posts') {
      $('sync-btn').textContent = `同步 ${posts.length} 条作品明细到飞书`;
    }
    if (posts.length === 0) {
      const div = document.createElement('div');
      div.className = 'empty-hint';
      div.textContent = '当前页未识别到作品卡片/表格行，请打开「作品管理 / 笔记管理 / 动态管理」页后重扫。';
      list.appendChild(div);
      return;
    }
    for (const p of posts) {
      const row = document.createElement('div');
      row.className = 'post-row';
      const title = document.createElement('div');
      title.className = 'post-title';
      title.title = p.post_title;
      title.textContent = p.post_title;
      const meta = document.createElement('div');
      meta.className = 'post-meta';
      const parts = [];
      if (p.published_at) parts.push(p.published_at);
      if (p.impressions !== null) parts.push(`曝 ${p.impressions}`);
      if (p.views !== null) parts.push(`播 ${p.views}`);
      if (p.likes !== null) parts.push(`赞 ${p.likes}`);
      if (p.comments !== null) parts.push(`评 ${p.comments}`);
      if (p.favorites !== null) parts.push(`藏 ${p.favorites}`);
      if (p.shares !== null) parts.push(`转 ${p.shares}`);
      meta.textContent = parts.join(' · ') || '已识别作品';
      row.appendChild(title);
      row.appendChild(meta);
      list.appendChild(row);
    }
  }

  async function refreshHistoryMeta() {
    const { syncHistory = [], postHistory = [] } = await chrome.storage.local.get(['syncHistory', 'postHistory']);
    $('history-meta').textContent = `本地缓存：账号总览 ${syncHistory.length} 条，作品明细 ${postHistory.length} 条。`;
  }

  async function loadSavedSettings() {
    const stored = await chrome.storage.local.get([
      'webhookUrl',
      'postsWebhookUrl',
      'authToken',
      'operator',
      'recentBrands',
      'accountBrandMap',
    ]);
    $('webhook-input').value = stored.webhookUrl || '';
    $('posts-webhook-input').value = stored.postsWebhookUrl || '';
    $('token-input').value = stored.authToken || '';
    $('operator-input').value = stored.operator || '';

    const list = $('brand-list');
    list.innerHTML = '';
    for (const b of stored.recentBrands || []) {
      const opt = document.createElement('option');
      opt.value = b;
      list.appendChild(opt);
    }
    return stored;
  }

  async function rememberBrandMapping(brand, accountName, operator, platform = '') {
    const stored = await chrome.storage.local.get(['recentBrands', 'accountBrandMap', 'platformAccountMap']);
    const recentBrands = Array.isArray(stored.recentBrands) ? stored.recentBrands : [];
    const map = stored.accountBrandMap && typeof stored.accountBrandMap === 'object' ? stored.accountBrandMap : {};
    const platformMap =
      stored.platformAccountMap && typeof stored.platformAccountMap === 'object' ? stored.platformAccountMap : {};

    if (brand && !recentBrands.includes(brand)) {
      recentBrands.unshift(brand);
    }
    if (accountName && brand) {
      map[accountName] = brand;
    }
    if (platform && accountName) {
      platformMap[platform] = accountName;
    }
    await chrome.storage.local.set({
      recentBrands: recentBrands.slice(0, 30),
      accountBrandMap: map,
      platformAccountMap: platformMap,
      operator: operator || '',
    });
  }

  async function ensureWebhookOriginPermission(webhookUrl) {
    if (!webhookUrl || !chrome?.permissions?.contains) return true;
    try {
      const u = new URL(webhookUrl);
      const originPattern = `${u.protocol}//${u.hostname}/*`;
      const hasPerm = await chrome.permissions.contains({ origins: [originPattern] });
      if (hasPerm) return true;
      return await chrome.permissions.request({ origins: [originPattern] });
    } catch {
      return true;
    }
  }

  async function inspectActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      $('platform-badge').textContent = '无活动标签页';
      return;
    }
    state.tabId = tab.id;
    state.sourceUrl = tab.url || '';

    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'INSPECT_STUDIO_PAGE' });
      if (!res?.ok) {
        $('platform-badge').textContent = '非创作者后台';
        renderMetrics({});
        renderPosts([]);
        setStatus(res?.error || '请打开抖音/小红书/视频号/X 创作者后台，或用下方粘贴文本解析。');
        return;
      }

      state.platform = res.platform;
      state.platformLabel = res.platformLabel;
      state.date = res.date || P.todayCst();
      state.metrics = res.metrics || {};
      state.posts = Array.isArray(res.posts) ? res.posts : [];
      state.captureMode = 'manual_click';

      $('platform-badge').textContent = res.platformLabel;
      $('period-select').value = res.period || '7d';
      const { accountBrandMap = {}, platformAccountMap = {} } = await chrome.storage.local.get([
        'accountBrandMap',
        'platformAccountMap',
      ]);
      const resolvedAccount = res.accountName || platformAccountMap[res.platform] || '';
      if (res.accountName && res.platform) {
        platformAccountMap[res.platform] = res.accountName;
        await chrome.storage.local.set({ platformAccountMap });
      }
      if (resolvedAccount) {
        $('account-input').value = resolvedAccount;
        if (accountBrandMap[resolvedAccount] && !$('brand-input').value.trim()) {
          $('brand-input').value = accountBrandMap[resolvedAccount];
        }
      }
      renderMetrics(state.metrics);
      renderPosts(state.posts);

      if (res.isPostListRoute && state.posts.length > 0) {
        switchMode('posts');
        setStatus(`已识别当前页 ${state.posts.length} 条作品明细，核对品牌与账号后点击同步。`);
      } else {
        switchMode('overview');
        setStatus(
          Object.keys(state.metrics).length > 0
            ? '已读取当前页指标，请核对品牌与账号后点击同步。'
            : '已识别后台；若要抓单条作品请切到「作品/笔记管理」页，或用下方粘贴解析。'
        );
      }
    } catch {
      $('platform-badge').textContent = '非创作者后台';
      renderMetrics({});
      renderPosts([]);
      setStatus('当前页面未注入采集脚本（可刷新创作者后台页面，或用下方粘贴文本解析）。');
    }
  }

  async function handleSync(saveLocalOnly) {
    const brand = $('brand-input').value.trim();
    const accountName = $('account-input').value.trim();
    const operator = $('operator-input').value.trim();
    const period = $('period-select').value;
    const overviewWebhook = $('webhook-input').value.trim();
    const postsWebhook = $('posts-webhook-input').value.trim() || overviewWebhook;
    const authToken = $('token-input').value.trim();

    if (!brand) {
      setStatus('请先填写「品牌」名称（可自由自定义）。', 'err');
      $('brand-input').focus();
      return;
    }
    if (!accountName) {
      setStatus('请先核对或填写「账号名称」，防止串号。', 'err');
      $('account-input').focus();
      return;
    }

    await rememberBrandMapping(brand, accountName, operator, state.platform);

    if (state.mode === 'posts') {
      if (state.posts.length === 0) {
        setStatus('当前没有可同步的作品明细，请切到作品/笔记管理页重扫。', 'err');
        return;
      }
      if (!saveLocalOnly && !postsWebhook) {
        setStatus('请先在下方设置填入飞书 Webhook URL，或点「仅存本地」。', 'err');
        return;
      }
      $('sync-btn').disabled = true;
      setStatus(`正在同步 ${state.posts.length} 条作品明细...`);
      const records = state.posts.map((post) =>
        P.buildPostPayload({
          date: state.date,
          brand,
          platform: state.platform || 'manual_paste',
          accountName,
          operator,
          captureMode: state.captureMode === 'paste_fallback' ? 'post_paste_fallback' : 'post_list_click',
          sourceUrl: state.sourceUrl,
          post,
        })
      );
      const res = await chrome.runtime.sendMessage({
        type: 'PUSH_POST_RECORDS',
        records,
        webhookUrl: postsWebhook,
        authToken,
        saveLocalOnly,
      });
      $('sync-btn').disabled = false;
      if (!res?.ok) {
        setStatus(`同步中断：${res?.error || '网络错误'}`, 'err');
        return;
      }
      await refreshHistoryMeta();
      const msg = res.localOnly
        ? `已存本地 ${res.syncedCount} 条作品明细 ✓`
        : `已同步 ${res.syncedCount} 条作品明细到飞书 ✓`;
      setStatus(msg, 'ok');
      if (state.tabId) {
        chrome.tabs.sendMessage(state.tabId, { type: 'SHOW_SYNC_TOAST', message: msg }).catch(() => {});
      }
      return;
    }

    if (Object.keys(state.metrics).length === 0) {
      setStatus('当前没有可同步的账号指标，请先重新识别或粘贴文本解析。', 'err');
      return;
    }
    if (!saveLocalOnly && !overviewWebhook) {
      setStatus('请先在下方设置填入飞书 Webhook URL，或点「仅存本地」。', 'err');
      return;
    }

    $('sync-btn').disabled = true;
    setStatus(saveLocalOnly ? '正在保存到本地...' : '正在同步到飞书 / Webhook...');

    const payload = P.buildSyncPayload({
      date: state.date,
      brand,
      platform: state.platform || 'manual_paste',
      accountName,
      operator,
      period,
      captureMode: state.captureMode,
      sourceUrl: state.sourceUrl,
      metrics: state.metrics,
    });

    const res = await chrome.runtime.sendMessage({
      type: 'PUSH_SYNC_RECORD',
      payload,
      webhookUrl: overviewWebhook,
      authToken,
      saveLocalOnly,
    });

    $('sync-btn').disabled = false;

    if (!res?.ok) {
      setStatus(`同步失败：${res?.error || '网络错误'}`, 'err');
      return;
    }

    await refreshHistoryMeta();
    const msg = res.localOnly
      ? `已存本地 ✓ (${brand} · ${accountName})`
      : `已同步到飞书 ✓ (${brand} · ${accountName})`;
    setStatus(msg, 'ok');

    if (state.tabId) {
      chrome.tabs.sendMessage(state.tabId, { type: 'SHOW_SYNC_TOAST', message: msg }).catch(() => {});
    }
  }

  function downloadCsv(filename, csvContent) {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $('tab-overview').addEventListener('click', () => switchMode('overview'));
  $('tab-posts').addEventListener('click', () => switchMode('posts'));
  $('rescan-btn').addEventListener('click', () => inspectActiveTab());
  $('rescan-posts-btn').addEventListener('click', () => inspectActiveTab());
  $('sync-btn').addEventListener('click', () => handleSync(false));
  $('save-local-btn').addEventListener('click', () => handleSync(true));

  $('parse-text-btn').addEventListener('click', () => {
    const raw = $('fallback-text').value.trim();
    if (!raw) {
      setStatus('请先粘贴后台页面文本。', 'err');
      return;
    }
    if (state.mode === 'posts') {
      const blocks = raw.split(/\n\s*\n+/).map((s) => s.trim()).filter(Boolean);
      const posts = P.extractPostsFromBlocks(blocks, state.platform);
      if (posts.length === 0) {
        setStatus('未识别出作品块，请确保每条作品之间留有空行且包含标题与数据。', 'err');
        return;
      }
      state.posts = posts;
      state.captureMode = 'paste_fallback';
      renderPosts(posts);
      setStatus(`已从粘贴文本识别出 ${posts.length} 条作品明细 ✓`, 'ok');
      return;
    }

    const parsed = P.extractMetricsFromText(raw, state.platform);
    if (Object.keys(parsed).length === 0) {
      setStatus('未能从粘贴文本中识别到数字指标，请确认包含粉丝/播放/点赞等字段。', 'err');
      return;
    }
    state.metrics = parsed;
    state.captureMode = 'paste_fallback';
    $('period-select').value = P.detectPeriodLabel(raw);
    renderMetrics(parsed);
    setStatus(`已从粘贴文本识别出 ${Object.keys(parsed).length} 项指标，请核对后同步。`, 'ok');
  });

  $('save-config-btn').addEventListener('click', async () => {
    const webhookUrl = $('webhook-input').value.trim();
    const postsWebhookUrl = $('posts-webhook-input').value.trim();
    const authToken = $('token-input').value.trim();
    // Request optional host permission inside direct user gesture for custom HTTPS domains.
    if (webhookUrl) await ensureWebhookOriginPermission(webhookUrl);
    if (postsWebhookUrl && postsWebhookUrl !== webhookUrl) {
      await ensureWebhookOriginPermission(postsWebhookUrl);
    }
    await chrome.storage.local.set({
      webhookUrl,
      postsWebhookUrl,
      authToken,
    });
    setStatus('Webhook 配置已保存 ✓', 'ok');
  });

  $('export-csv-btn').addEventListener('click', async () => {
    const { syncHistory = [] } = await chrome.storage.local.get(['syncHistory']);
    if (syncHistory.length === 0) {
      setStatus('本地暂无账号总览记录可导出。', 'err');
      return;
    }
    downloadCsv(`social-overview-${P.todayCst()}.csv`, P.recordsToCsv(syncHistory));
    setStatus(`已导出 ${syncHistory.length} 条账号总览 CSV ✓`, 'ok');
  });

  $('export-posts-csv-btn').addEventListener('click', async () => {
    const { postHistory = [] } = await chrome.storage.local.get(['postHistory']);
    if (postHistory.length === 0) {
      setStatus('本地暂无作品明细记录可导出。', 'err');
      return;
    }
    downloadCsv(`social-posts-${P.todayCst()}.csv`, P.postsToCsv(postHistory));
    setStatus(`已导出 ${postHistory.length} 条作品明细 CSV ✓`, 'ok');
  });

  (async () => {
    await loadSavedSettings();
    await refreshHistoryMeta();
    await inspectActiveTab();
  })();
})();

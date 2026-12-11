(() => {
  'use strict';

  const P = globalThis.SocialSyncParser;
  if (!P) return;

  function isDouyinHome() {
    const path = location.pathname.toLowerCase().replace(/\/+$/, '');
    return path === '' || path === '/creator-micro/home' || path === '/home';
  }

  function detectVisibleAccountName(platform) {
    if (platform === 'douyin') {
      if (isDouyinHome()) {
        const name = document.querySelector('main.creator-home-redesign [class^="header-"] [class^="name-"]');
        const txt = (name?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 48);
        if (txt) return txt;
      }
      const candidates = document.querySelectorAll(
        '[class*="user-name"], [class*="nickname"], [class*="account"], header [class*="name"], aside [class*="name"]'
      );
      for (const el of candidates) {
        const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
        if (text && text.length >= 2 && text.length <= 48) return text;
      }
    }

    if (platform === 'xiaohongshu') {
      const candidates = document.querySelectorAll(
        '[class*="user-name"], [class*="account-name"], [class*="name-box"], header [class*="name"]'
      );
      for (const el of candidates) {
        const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
        if (text && text.length >= 2 && text.length <= 48) return text;
      }
    }

    if (platform === 'weixin_channels') {
      const candidates = document.querySelectorAll(
        '.finder-nickname, [class*="nickname"], [class*="finder-name"], [class*="account-name"], header [class*="name"]'
      );
      for (const el of candidates) {
        const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
        if (text && text.length >= 2 && text.length <= 48) return text;
      }
    }

    if (platform === 'x') {
      const el = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
      const text = (el?.textContent || '').trim().replace(/\s+/g, ' ');
      if (text && text.length <= 60) return text;
    }

    return '';
  }

  function extractOverviewFromCurrentDom(platform) {
    if (platform === 'douyin' && isDouyinHome()) {
      const dashboard = document.getElementById('creator-home-left-content-id');
      const tab = dashboard?.querySelector('[role="tab"][aria-selected="true"]');
      const periodText = dashboard?.querySelector('[role="combobox"]')?.innerText || '';
      if (tab?.innerText?.trim() === '账号总览') {
        const panel = document.getElementById(tab.getAttribute('aria-controls'));
        const homeMetrics = P.extractDouyinHomeTextMetrics(panel?.innerText || '');
        if (Object.keys(homeMetrics).length > 0) {
          return {
            metrics: homeMetrics,
            period: P.detectPeriodLabel(periodText || '近7天'),
          };
        }
      }
    }

    const rawText = (document.body?.innerText || '').slice(0, 16000);
    return {
      metrics: P.extractMetricsFromText(rawText, platform),
      period: P.detectPeriodLabel(rawText),
    };
  }

  function extractPostsFromCurrentDom(platform) {
    const selectorsByPlatform = {
      douyin: [
        '[class*="video-card"]',
        '[class*="content-card"]',
        '[class*="aweme-card"]',
        '[class*="list-item"]',
        'table tbody tr',
        '[role="row"]',
      ],
      xiaohongshu: [
        '.note',
        '[class*="note-item"]',
        '[class*="note-card"]',
        '[class*="content-item"]',
        'table tbody tr',
        '[role="row"]',
      ],
      weixin_channels: [
        '.post-item',
        '[class*="post-item"]',
        '[class*="feed-item"]',
        '[class*="video-item"]',
        'table tbody tr',
        '[role="row"]',
      ],
      x: [
        'article',
        'table tbody tr',
        '[role="row"]',
      ],
    };

    const selectors = selectorsByPlatform[platform] || ['table tbody tr', '[role="row"]'];
    const blocks = [];
    const seenEls = new Set();

    for (const sel of selectors) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        if (seenEls.has(el)) continue;
        const text = (el.innerText || '').trim();
        if (text.length < 10 || text.length > 1200) continue;
        seenEls.add(el);

        const linkEl = el.querySelector('a[href]');
        const titleEl = el.querySelector(
          '[class*="title"], [class*="desc"], [class*="caption"], [class*="name"], h3, h4'
        );
        blocks.push({
          text,
          url: linkEl?.href || '',
          title: (titleEl?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 120),
        });
      }
      if (blocks.length >= 50) break;
    }

    return P.extractPostsFromBlocks(blocks).slice(0, 50);
  }

  function showToast(message, isError = false) {
    const existing = document.getElementById('social-feishu-sync-toast');
    if (existing) existing.remove();

    const pill = document.createElement('div');
    pill.id = 'social-feishu-sync-toast';
    pill.style.cssText = [
      'position:fixed',
      'right:18px',
      'bottom:18px',
      'z-index:2147483647',
      'background:#111318',
      'color:#f8fafc',
      `border:1px solid ${isError ? '#dc2626' : '#10b981'}`,
      'border-radius:6px',
      'padding:8px 14px',
      'font:500 12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      'box-shadow:0 12px 28px -8px rgba(15,23,42,0.28)',
      'display:flex',
      'align-items:center',
      'gap:8px',
      'cursor:pointer',
    ].join(';');

    const textSpan = document.createElement('span');
    textSpan.textContent = message;
    const closeBtn = document.createElement('span');
    closeBtn.textContent = '×';
    closeBtn.style.opacity = '0.7';
    pill.appendChild(textSpan);
    pill.appendChild(closeBtn);
    pill.addEventListener('click', () => pill.remove());
    document.body.appendChild(pill);

    setTimeout(() => pill.remove(), 5500);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'INSPECT_STUDIO_PAGE') {
      const info = P.detectPlatformFromUrl(location.hostname, location.pathname);
      if (!info.platform) {
        sendResponse({ ok: false, error: '当前页面不是受支持的创作者后台' });
        return false;
      }
      const accountName = detectVisibleAccountName(info.platform);
      const { metrics, period } = extractOverviewFromCurrentDom(info.platform);
      const posts = extractPostsFromCurrentDom(info.platform);
      sendResponse({
        ok: true,
        platform: info.platform,
        platformLabel: info.label,
        isAnalyticsRoute: info.isAnalyticsRoute,
        isPostListRoute: info.isPostListRoute,
        accountName,
        period,
        metrics,
        posts,
        url: location.href,
        date: P.todayCst(),
      });
      return false;
    }

    if (msg?.type === 'SHOW_SYNC_TOAST') {
      showToast(msg.message || 'Done', Boolean(msg.isError));
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();

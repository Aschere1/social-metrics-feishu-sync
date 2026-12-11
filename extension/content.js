(() => {
  'use strict';

  const P = globalThis.SocialSyncParser;
  if (!P) return;

  function collectAccessibleRoots(platform) {
    const roots = [document];
    if (platform === 'weixin_channels') {
      // WeChat Channels renders sub-pages (post list, statistics) inside Wujie open Shadow DOM.
      for (const host of document.querySelectorAll('wujie-app')) {
        if (host.shadowRoot) roots.push(host.shadowRoot);
      }
    }
    return roots;
  }

  function queryAllInRoots(roots, selector) {
    const out = [];
    for (const root of roots) {
      try {
        out.push(...root.querySelectorAll(selector));
      } catch {
        // ignore invalid selector in root
      }
    }
    return out;
  }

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
      const roots = collectAccessibleRoots(platform);
      const candidates = queryAllInRoots(
        roots,
        '.finder-nickname, .user-nickname, [class*="nickname"], [class*="finder-name"], [class*="account-name"], header [class*="name"]'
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
      const imgAlt = (el?.querySelector('img[alt]')?.getAttribute('alt') || '').trim();
      if (imgAlt && imgAlt.length <= 60) return imgAlt;
      const ariaChild = (el?.querySelector('[aria-label]')?.getAttribute('aria-label') || '').trim();
      if (ariaChild && ariaChild.length <= 60) return ariaChild;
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
        if (homeMetrics.followers === undefined) {
          const fansBox = document.getElementById('guide_home_fans');
          const headerFollowers = P.extractDouyinHomeTextMetrics(fansBox?.innerText || '').followers;
          if (Number.isFinite(headerFollowers)) {
            homeMetrics.followers = headerFollowers;
          }
        }
        if (Object.keys(homeMetrics).length > 0) {
          return {
            metrics: homeMetrics,
            period: P.detectPeriodLabel(periodText || '近7天'),
          };
        }
      }
    }

    if (platform === 'xiaohongshu') {
      const statCard = [...document.querySelectorAll('.home-card-wrapper, section, div')].find(
        (el) =>
          (el.innerText || '').includes('笔记数据总览') &&
          (el.innerText || '').includes('点赞数') &&
          (el.innerText || '').length < 900
      );
      if (statCard) {
        const activePeriodEl = statCard.querySelector('.d-segment-item.active, [aria-selected="true"]');
        const periodText = activePeriodEl?.innerText || '';
        const cardMetrics = P.extractMetricsFromText(statCard.innerText || '', 'xiaohongshu');
        // Also extract total followers from the creator profile header block (avoiding recommendation feeds below)
        const profileBlock = [...document.querySelectorAll('div, section')].find(
          (el) =>
            (el.innerText || '').includes('关注数') &&
            (el.innerText || '').includes('粉丝数') &&
            (el.innerText || '').includes('获赞与收藏') &&
            (el.innerText || '').length < 300
        );
        if (profileBlock && cardMetrics.followers === undefined) {
          const headerMetrics = P.extractMetricsFromText(profileBlock.innerText || '', 'xiaohongshu');
          if (Number.isFinite(headerMetrics.followers)) {
            cardMetrics.followers = headerMetrics.followers;
          }
        }
        if (Object.keys(cardMetrics).length > 0) {
          return {
            metrics: cardMetrics,
            period: P.detectPeriodLabel(periodText || '近7日'),
          };
        }
      }
    }

    if (platform === 'weixin_channels') {
      const roots = collectAccessibleRoots(platform);
      const parts = [];
      for (const root of roots) {
        const txt = ((root === document ? document.body : root.body || root)?.innerText || '').trim();
        if (txt) parts.push(txt);
      }
      const combinedText = parts.join('\n').slice(0, 16000);
      const metrics = P.extractMetricsFromText(combinedText, 'weixin_channels');

      // Home page's "新增 ❤️" card uses an SVG icon (#icon-heart) with no text label for likes.
      if (metrics.likes === undefined) {
        const dataItems = queryAllInRoots(roots, '.data-item');
        for (const item of dataItems) {
          const hasHeart = [...item.querySelectorAll('use')].some(
            (u) => (u.getAttribute('xlink:href') || u.getAttribute('href') || '') === '#icon-heart'
          );
          if (hasHeart) {
            const valEl = item.querySelector('.data, .count, [class*="num"]');
            const num = P.parseCompactNum(valEl?.innerText || '');
            if (num !== null) {
              metrics.likes = num;
              break;
            }
          }
        }
      }

      // Prefer "昨日数据" over filter chips ("近7天 / 近30天") lower on statistics pages.
      const period = /昨日数据/.test(combinedText) ? '1d' : P.detectPeriodLabel(combinedText);
      return { metrics, period };
    }

    const rawText = (document.body?.innerText || '').slice(0, 16000);
    return {
      metrics: P.extractMetricsFromText(rawText, platform),
      period: P.detectPeriodLabel(rawText),
    };
  }

  function extractXhsNoteUrl(el) {
    const raw = el.getAttribute('data-impression') || '';
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw);
      const noteId = parsed?.noteTarget?.value?.noteId;
      if (noteId) return `https://www.xiaohongshu.com/explore/${noteId}`;
    } catch {
      const m = raw.match(/"noteId"\s*:\s*"([a-zA-Z0-9]+)"/);
      if (m?.[1]) return `https://www.xiaohongshu.com/explore/${m[1]}`;
    }
    return '';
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
        '.note-card',
        '.note',
        '[class*="note-item"]',
        '[class*="content-item"]',
        'table tbody tr',
        '[role="row"]',
      ],
      weixin_channels: [
        '.post-feed-item',
        '.post-item',
        '[class*="post-item"]',
        '[class*="feed-item"]',
        '[class*="video-item"]',
        'table tbody tr',
        '[role="row"]',
      ],
      x: [
        'ul > li',
        'article',
        'table tbody tr',
        '[role="row"]',
      ],
    };

    const roots = collectAccessibleRoots(platform);
    const selectors = selectorsByPlatform[platform] || ['table tbody tr', '[role="row"]'];
    const blocks = [];
    const seenEls = new Set();

    for (const sel of selectors) {
      const els = queryAllInRoots(roots, sel);
      for (const el of els) {
        if (seenEls.has(el)) continue;
        const text = (el.innerText || '').trim();
        if (text.length < 10 || text.length > 1200) continue;
        if (platform === 'x' && sel === 'ul > li') {
          // Guard against nav/tab list items: only keep analytics post rows
          const hasAnalyticsLink = Boolean(el.querySelector('a[href*="/account_analytics/content/"]'));
          const hasDate = /20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}/.test(text);
          if (!hasAnalyticsLink && !hasDate) continue;
        }
        seenEls.add(el);

        const linkEl = el.querySelector('a[href]');
        const titleEl =
          platform === 'xiaohongshu'
            ? el.querySelector('.note-card__title, [class*="title"]')
            : platform === 'weixin_channels'
              ? el.querySelector('.post-title, [class*="title"]')
              : platform === 'x'
                ? null
                : el.querySelector('[class*="title"], [class*="desc"], [class*="caption"], [class*="name"], h3, h4');
        const url = linkEl?.href || (platform === 'xiaohongshu' ? extractXhsNoteUrl(el) : '');
        blocks.push({
          text,
          url,
          title: (titleEl?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 120),
          platform,
        });
      }
      if (blocks.length >= 50) break;
    }

    return P.extractPostsFromBlocks(blocks, platform).slice(0, 50);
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

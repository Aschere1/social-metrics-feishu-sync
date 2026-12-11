(function (root) {
  'use strict';

  const CST_OFFSET_MS = 8 * 60 * 60 * 1000;

  function todayCst(nowMs = Date.now()) {
    return new Date(nowMs + CST_OFFSET_MS).toISOString().slice(0, 10);
  }

  function parseCompactNum(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const cleaned = String(raw).replace(/[,，\s+]/g, '').trim();
    const m = cleaned.match(/^(\d+(?:\.\d+)?)(亿|万|w|k|m)?$/i);
    if (!m) return null;
    const base = Number(m[1]);
    if (!Number.isFinite(base)) return null;
    const unit = (m[2] || '').toLowerCase();
    if (unit === '亿') return Math.round(base * 100000000);
    if (unit === '万' || unit === 'w') return Math.round(base * 10000);
    if (unit === 'k') return Math.round(base * 1000);
    if (unit === 'm') return Math.round(base * 1000000);
    return base;
  }

  function detectPlatformFromUrl(hostname, pathname = '/') {
    const host = String(hostname || '').toLowerCase();
    const path = String(pathname || '/').toLowerCase();

    if (host === 'creator.douyin.com') {
      const isPostListRoute =
        path.includes('/content/manage') ||
        path.includes('/data/stats/video') ||
        path.includes('/manage');
      const isAnalyticsRoute =
        path === '/' ||
        path.includes('/home') ||
        path.includes('/data') ||
        path.includes('/creator-micro');
      return { platform: 'douyin', label: '抖音', isAnalyticsRoute, isPostListRoute };
    }

    if (host === 'creator.xiaohongshu.com') {
      const isPostListRoute =
        path.includes('/notemanage') ||
        path.includes('/note') ||
        path.includes('/content') ||
        path.includes('/statistics/data-analysis');
      const isAnalyticsRoute =
        path === '/' ||
        path.includes('/home') ||
        path.includes('/statistics') ||
        path.includes('/data');
      return { platform: 'xiaohongshu', label: '小红书', isAnalyticsRoute, isPostListRoute };
    }

    if (host === 'channels.weixin.qq.com') {
      const isPostListRoute =
        path.includes('/post/list') ||
        path.includes('/statistic/post') ||
        path.includes('/feed');
      const isAnalyticsRoute =
        path === '/' ||
        path.includes('/platform') ||
        path.includes('/statistic') ||
        path.includes('/home');
      return { platform: 'weixin_channels', label: '视频号', isAnalyticsRoute, isPostListRoute };
    }

    if (host === 'analytics.x.com' || host === 'x.com') {
      const isPostListRoute = path.includes('/content') || path.includes('/tweets');
      const isAnalyticsRoute =
        host === 'analytics.x.com' ||
        path.includes('/account_analytics') ||
        path.includes('/analytics');
      return { platform: 'x', label: 'X', isAnalyticsRoute, isPostListRoute };
    }

    return { platform: '', label: '未识别平台', isAnalyticsRoute: false, isPostListRoute: false };
  }

  function detectPeriodLabel(rawText) {
    const text = String(rawText || '');
    if (/近\s*30\s*[日天]|last\s*30\s*days|30d/i.test(text)) return '30d';
    if (/近\s*14\s*[日天]|last\s*14\s*days|14d/i.test(text)) return '14d';
    if (/近\s*7\s*[日天]|last\s*7\s*days|7d/i.test(text)) return '7d';
    if (/昨日|昨天|yesterday|近\s*1\s*[日天]/i.test(text)) return '1d';
    return '7d';
  }

  function extractDouyinHomeTextMetrics(panelText) {
    const lines = String(panelText || '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const keys = new Map([
      ['粉丝数', 'followers'],
      ['总粉丝', 'followers'],
      ['播放量', 'views'],
      ['视频播放', 'views'],
      ['主页访问量', 'profile_clicks'],
      ['主页访问', 'profile_clicks'],
      ['作品点赞', 'likes'],
      ['点赞', 'likes'],
      ['作品评论', 'comments'],
      ['评论', 'comments'],
      ['作品分享', 'shares'],
      ['分享', 'shares'],
      ['作品收藏', 'favorites'],
      ['收藏', 'favorites'],
    ]);
    const metrics = {};
    for (let i = 0; i < lines.length; i += 1) {
      const key = keys.get(lines[i]);
      if (!key || metrics[key] !== undefined) continue;
      const value = parseCompactNum(lines[i + 1]);
      if (value !== null) metrics[key] = value;
    }
    return metrics;
  }

  function extractMetricsFromText(rawText, platform = '') {
    const text = String(rawText || '').slice(0, 16000);
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && l.length <= 80);

    const rules = [
      {
        key: 'followers',
        re: /^(?:粉丝数?|总粉丝|当前粉丝|关注者|净增粉丝|总关注数?|Followers?)$/i,
        inline: /(?:粉丝数?|总粉丝|当前粉丝|总关注数?|^[ \t]*Followers?)[\s:：]*([\d.,]+(?:\s*[亿万wkKmM])?)/im,
      },
      {
        key: 'views',
        re: /^(?:视频播放|作品播放|播放量?|浏览量?|阅读量?|观看次数?|总播放量?|内容播放|Views?)$/i,
        inline: /(?:视频播放|作品播放|总播放量?|播放量?|浏览量?|阅读量?|观看次数?|Views?)[\s:：]*([\d.,]+(?:\s*[亿万wkKmM])?)/i,
      },
      {
        key: 'impressions',
        re: /^(?:曝光量?|展现量?|内容曝光|推荐曝光|Impressions?)$/i,
        inline: /(?:曝光量?|展现量?|内容曝光|Impressions?)[\s:：]*([\d.,]+(?:\s*[亿万wkKmM])?)/i,
      },
      {
        key: 'likes',
        re: /^(?:点赞数?|获?赞|作品点赞|赞与收藏|推荐\/?点赞|喜欢|Likes?)$/i,
        inline: /(?:作品点赞|点赞数?|获?赞|Likes?)[\s:：]*([\d.,]+(?:\s*[亿万wkKmM])?)/i,
      },
      {
        key: 'comments',
        re: /^(?:评论数?|新增评论|作品评论|评论|Replies|Comments?)$/i,
        inline: /(?:作品评论|评论数?|评论|Replies|Comments?)[\s:：]*([\d.,]+(?:\s*[亿万wkKmM])?)/i,
      },
      {
        key: 'favorites',
        re: /^(?:收藏数?|新增收藏|作品收藏|收藏|Bookmarks?|Favorites?)$/i,
        inline: /(?:作品收藏|收藏数?|收藏|Bookmarks?|Favorites?)[\s:：]*([\d.,]+(?:\s*[亿万wkKmM])?)/i,
      },
      {
        key: 'shares',
        re: /^(?:分享数?|转发数?|作品分享|分享|转发|Reposts?|Shares?)$/i,
        inline: /(?:作品分享|分享数?|转发数?|分享|转发|Reposts?|Shares?)[\s:：]*([\d.,]+(?:\s*[亿万wkKmM])?)/i,
      },
      {
        key: 'profile_clicks',
        re: /^(?:主页访问量?|主页访问|主页点击|主页浏览|Profile\s*visits?)$/i,
        inline: /(?:主页访问量?|主页访问|主页点击|Profile\s*visits?)[\s:：]*([\d.,]+(?:\s*[亿万wkKmM])?)/i,
      },
    ];

    const metrics = {};

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const rule of rules) {
        if (metrics[rule.key] !== undefined) continue;
        if (rule.re.test(line)) {
          const nextNum = parseCompactNum(lines[i + 1]);
          const prevNum = parseCompactNum(lines[i - 1]);
          const picked = nextNum !== null ? nextNum : prevNum;
          if (picked !== null && picked >= 0) {
            metrics[rule.key] = picked;
          }
        }
      }
    }

    if (platform === 'x' && metrics.followers === undefined) {
      const ratio = text.match(
        /^[ \t]*Verified followers\s+([\d.,]+(?:[ \t]*[km])?)(?:\s+\1)?\s*\/\s*([\d.,]+(?:[ \t]*[km])?)(?=\s|$)/im
      );
      const verified = parseCompactNum(ratio?.[1]);
      const total = parseCompactNum(ratio?.[2]);
      if (verified !== null && total !== null && total >= verified) {
        metrics.followers = total;
      }
    }

    for (const rule of rules) {
      if (metrics[rule.key] !== undefined) continue;
      const m = text.match(rule.inline);
      if (m && m[1]) {
        const val = parseCompactNum(m[1].replace(/\s+/g, ''));
        if (val !== null && val >= 0) {
          metrics[rule.key] = val;
        }
      }
    }

    return metrics;
  }

  function extractDateFromText(text) {
    const s = String(text || '');
    const iso = s.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?(?:\s+(\d{1,2}:\d{2}))?/);
    if (iso) {
      const y = iso[1];
      const m = iso[2].padStart(2, '0');
      const d = iso[3].padStart(2, '0');
      return iso[4] ? `${y}-${m}-${d} ${iso[4]}` : `${y}-${m}-${d}`;
    }
    const md = s.match(/(?:发布于|发表于|发布时间[:：]?\s*)(\d{1,2})[-/.月](\d{1,2})(?:日)?(?:\s+(\d{1,2}:\d{2}))?/);
    if (md) {
      const year = todayCst().slice(0, 4);
      const m = md[1].padStart(2, '0');
      const d = md[2].padStart(2, '0');
      return md[3] ? `${year}-${m}-${d} ${md[3]}` : `${year}-${m}-${d}`;
    }
    return '';
  }

  function isNoiseLine(line) {
    return (
      !line ||
      line.length <= 1 ||
      /^(?:编辑|删除|置顶|查看数据|数据分析|详情|操作|更多|已发布|审核中|公开可见|仅自己可见|定时发布|转发|分享|点赞|评论|收藏|播放|观看|阅读|曝光|展现|完播率|推广|加热|去推广|\d{1,2}:\d{2})$/i.test(
        line
      ) ||
      /^发布[于时]/.test(line) ||
      /^20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}/.test(line) ||
      parseCompactNum(line) !== null ||
      /^\d+(?:\.\d+)?%$/.test(line)
    );
  }

  function parsePostCardText(cardText, fallbackUrl = '', fallbackTitle = '') {
    const raw = String(cardText || '').trim();
    if (!raw) return null;

    const lines = raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const publishedAt = extractDateFromText(raw);
    const metrics = extractMetricsFromText(raw);

    // Completion rate / CTR optional extraction
    const completionMatch = raw.match(/(?:完播率|完整播放率)[\s:：]*(\d+(?:\.\d+)?%)/i);
    const completionRate = completionMatch ? completionMatch[1] : '';

    // Pick title: prefer explicit fallbackTitle, else first non-noise line with >= 4 chars
    let title = String(fallbackTitle || '').trim();
    if (!title) {
      for (const line of lines) {
        if (!isNoiseLine(line) && line.length >= 4) {
          title = line.slice(0, 120);
          break;
        }
      }
    }

    const metricCount = Object.keys(metrics).length;
    if (!title || (metricCount === 0 && !publishedAt)) return null;

    // Fallback positional compact numbers when a row has icons without text labels (e.g. XHS/Douyin icon-only counters)
    if (metricCount === 0) {
      const nums = lines.map((l) => parseCompactNum(l)).filter((n) => n !== null);
      if (nums.length >= 2) {
        metrics.views = nums[0];
        metrics.likes = nums[1];
        if (nums[2] !== undefined) metrics.comments = nums[2];
        if (nums[3] !== undefined) metrics.favorites = nums[3];
        if (nums[4] !== undefined) metrics.shares = nums[4];
      }
    }

    if (Object.keys(metrics).length === 0) return null;

    return {
      post_title: title,
      published_at: publishedAt,
      post_url: String(fallbackUrl || '').trim(),
      views: Number.isFinite(metrics.views) ? metrics.views : null,
      impressions: Number.isFinite(metrics.impressions) ? metrics.impressions : null,
      likes: Number.isFinite(metrics.likes) ? metrics.likes : null,
      comments: Number.isFinite(metrics.comments) ? metrics.comments : null,
      favorites: Number.isFinite(metrics.favorites) ? metrics.favorites : null,
      shares: Number.isFinite(metrics.shares) ? metrics.shares : null,
      completion_rate: completionRate,
    };
  }

  function extractPostsFromBlocks(blocks) {
    const seen = new Set();
    const posts = [];
    for (const block of blocks || []) {
      const text = typeof block === 'string' ? block : block?.text || '';
      const url = typeof block === 'object' ? block?.url || '' : '';
      const title = typeof block === 'object' ? block?.title || '' : '';
      const parsed = parsePostCardText(text, url, title);
      if (!parsed) continue;
      const dedupeKey = `${parsed.post_title}|${parsed.published_at}|${parsed.views ?? ''}|${parsed.likes ?? ''}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      posts.push(parsed);
    }
    return posts;
  }

  function buildSyncPayload({
    date,
    brand,
    platform,
    accountName,
    operator = '',
    period = '7d',
    captureMode = 'manual_click',
    sourceUrl = '',
    metrics = {},
    notes = '',
  }) {
    return {
      record_type: 'account_overview',
      date: date || todayCst(),
      brand: String(brand || '').trim() || 'Default',
      platform: String(platform || '').trim() || 'unknown',
      account_name: String(accountName || '').trim() || 'Unnamed Account',
      operator: String(operator || '').trim(),
      period: String(period || '7d').trim(),
      capture_mode: captureMode,
      source_url: String(sourceUrl || '').trim(),
      followers: Number.isFinite(metrics.followers) ? metrics.followers : null,
      views: Number.isFinite(metrics.views) ? metrics.views : null,
      impressions: Number.isFinite(metrics.impressions) ? metrics.impressions : null,
      likes: Number.isFinite(metrics.likes) ? metrics.likes : null,
      comments: Number.isFinite(metrics.comments) ? metrics.comments : null,
      favorites: Number.isFinite(metrics.favorites) ? metrics.favorites : null,
      shares: Number.isFinite(metrics.shares) ? metrics.shares : null,
      profile_clicks: Number.isFinite(metrics.profile_clicks) ? metrics.profile_clicks : null,
      notes: String(notes || '').trim(),
      synced_at: new Date().toISOString(),
    };
  }

  function buildPostPayload({
    date,
    brand,
    platform,
    accountName,
    operator = '',
    captureMode = 'post_list_click',
    sourceUrl = '',
    post,
  }) {
    const p = post || {};
    return {
      record_type: 'post_metrics',
      date: date || todayCst(),
      brand: String(brand || '').trim() || 'Default',
      platform: String(platform || '').trim() || 'unknown',
      account_name: String(accountName || '').trim() || 'Unnamed Account',
      operator: String(operator || '').trim(),
      post_title: String(p.post_title || '').trim(),
      published_at: String(p.published_at || '').trim(),
      post_url: String(p.post_url || sourceUrl || '').trim(),
      views: Number.isFinite(p.views) ? p.views : null,
      impressions: Number.isFinite(p.impressions) ? p.impressions : null,
      likes: Number.isFinite(p.likes) ? p.likes : null,
      comments: Number.isFinite(p.comments) ? p.comments : null,
      favorites: Number.isFinite(p.favorites) ? p.favorites : null,
      shares: Number.isFinite(p.shares) ? p.shares : null,
      completion_rate: String(p.completion_rate || '').trim(),
      capture_mode: captureMode,
      synced_at: new Date().toISOString(),
    };
  }

  function toCsv(records, cols) {
    const escapeCell = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [cols.join(',')];
    for (const r of records || []) {
      rows.push(cols.map((c) => escapeCell(r[c])).join(','));
    }
    return '\uFEFF' + rows.join('\n');
  }

  function recordsToCsv(records) {
    return toCsv(records, [
      'date',
      'brand',
      'platform',
      'account_name',
      'operator',
      'period',
      'followers',
      'views',
      'impressions',
      'likes',
      'comments',
      'favorites',
      'shares',
      'profile_clicks',
      'capture_mode',
      'notes',
      'synced_at',
    ]);
  }

  function postsToCsv(posts) {
    return toCsv(posts, [
      'date',
      'brand',
      'platform',
      'account_name',
      'operator',
      'post_title',
      'published_at',
      'post_url',
      'views',
      'impressions',
      'likes',
      'comments',
      'favorites',
      'shares',
      'completion_rate',
      'capture_mode',
      'synced_at',
    ]);
  }

  const api = {
    todayCst,
    parseCompactNum,
    detectPlatformFromUrl,
    detectPeriodLabel,
    extractDouyinHomeTextMetrics,
    extractMetricsFromText,
    extractDateFromText,
    parsePostCardText,
    extractPostsFromBlocks,
    buildSyncPayload,
    buildPostPayload,
    recordsToCsv,
    postsToCsv,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SocialSyncParser = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

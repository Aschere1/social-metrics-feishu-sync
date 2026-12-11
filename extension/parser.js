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
      ['粉丝指数', 'followers'],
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

  function isMissingValueToken(raw) {
    return /^(?:[-–—]+|暂无|无数据|--|n\/a)$/i.test(String(raw || '').trim());
  }

  function isShortStatLabel(line) {
    const s = String(line || '').trim();
    if (!s || s.length > 20 || parseCompactNum(s) !== null) return false;
    return /^(?:关注数?|粉丝数?|粉丝指数|总粉丝|当前粉丝|净增粉丝|净增关注|总关注数?|获?赞与收藏|获?赞|点赞数?|作品点赞|新增点赞|播放量?|视频播放|作品播放|新增播放|观看(?:次数|数)?|浏览量?|阅读量?|曝光[量数]?|展现量?|评论数?|作品评论|新增评论|收藏数?|作品收藏|新增收藏|分享数?|作品分享|新增分享|转发数?|新增转发|主页访[问客]量?|主页点击|主页浏览|净涨粉|新增关注|取消关注|新增|封面点击率|视频完播率|Followers?|Views?|Impressions?|Likes?|Comments?|Replies|Bookmarks?|Favorites?|Reposts?|Shares?|Profile\s*visits?)$/i.test(
      s
    );
  }

  function isValueAboveLabelRun(lines, idx) {
    // Walk backwards through contiguous alternating (num <-> short stat label) lines.
    // Value-above-label layout (e.g. "41 / 关注数 / 23 / 粉丝数 / 49 / 获赞与收藏") starts with a number
    // and spans at least one preceding (num, statLabel) pair before the current label.
    let cursor = idx;
    let expectNum = true;
    let startedWithNum = false;
    let steps = 0;
    while (cursor > 0) {
      const prev = lines[cursor - 1];
      if (expectNum) {
        if (parseCompactNum(prev) !== null) {
          startedWithNum = true;
          cursor -= 1;
          expectNum = false;
          steps += 1;
        } else {
          break;
        }
      } else if (isShortStatLabel(prev)) {
        startedWithNum = false;
        cursor -= 1;
        expectNum = true;
        steps += 1;
      } else {
        break;
      }
    }
    return startedWithNum && steps >= 3;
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
        re: /^(?:粉丝数?|粉丝指数|总粉丝|当前粉丝|关注者|总关注数?|Followers?)$/i,
        inline: /(?:^|[\s|｜/，,])(?:(?:粉丝数?|粉丝指数|总粉丝|当前粉丝|总关注数?|Followers?)[ \t:：]+|关注者[ \t:：]*)([\d.,]+(?:[ \t]*[亿万wkKmM])?)(?![-/.年]\d)/im,
      },
      {
        key: 'views',
        re: /^(?:视频播放|作品播放|新增播放|播放量?|浏览量?|阅读量?|观看(?:次数|数)?|总播放量?|内容播放|Views?)$/i,
        inline: /(?:^|[\s|｜/，,])(?:视频播放|作品播放|新增播放|总播放量?|播放量?|浏览量?|阅读量?|观看(?:次数|数)?|Views?)[ \t:：]+([\d.,]+(?:[ \t]*[亿万wkKmM])?)(?![-/.年]\d)/im,
      },
      {
        key: 'impressions',
        re: /^(?:曝光[量数]?|展现量?|内容曝光|推荐曝光|Impressions?)$/i,
        inline: /(?:^|[\s|｜/，,])(?:曝光[量数]?|展现量?|内容曝光|Impressions?)[ \t:：]+([\d.,]+(?:[ \t]*[亿万wkKmM])?)(?![-/.年]\d)/im,
      },
      {
        key: 'likes',
        re: /^(?:点赞数?|获?赞|作品点赞|赞与收藏|推荐\/?点赞|喜欢|Likes?)$/i,
        inline: /(?:^|[\s|｜/，,])(?:作品点赞|点赞数?|获?赞|Likes?)[ \t:：]+([\d.,]+(?:[ \t]*[亿万wkKmM])?)(?![-/.年]\d)/im,
      },
      {
        key: 'comments',
        re: /^(?:评论数?|新增评论|作品评论|评论|Replies|Comments?)$/i,
        inline: /(?:^|[\s|｜/，,])(?:作品评论|评论数?|评论|Replies|Comments?)[ \t:：]+([\d.,]+(?:[ \t]*[亿万wkKmM])?)(?![-/.年]\d)/im,
      },
      {
        key: 'favorites',
        re: /^(?:收藏数?|新增收藏|作品收藏|收藏|Bookmarks?|Favorites?)$/i,
        inline: /(?:^|[\s|｜/，,])(?:作品收藏|收藏数?|收藏|Bookmarks?|Favorites?)[ \t:：]+([\d.,]+(?:[ \t]*[亿万wkKmM])?)(?![-/.年]\d)/im,
      },
      {
        key: 'shares',
        re: /^(?:分享数?|转发数?|作品分享|分享|转发|Reposts?|Shares?)$/i,
        inline: /(?:^|[\s|｜/，,])(?:作品分享|分享数?|转发数?|分享|转发|Reposts?|Shares?)[ \t:：]+([\d.,]+(?:[ \t]*[亿万wkKmM])?)(?![-/.年]\d)/im,
      },
      {
        key: 'profile_clicks',
        re: /^(?:主页访问量?|主页访问|主页访客|主页点击|主页浏览|Profile\s*visits?)$/i,
        inline: /(?:^|[\s|｜/，,])(?:主页访问量?|主页访问|主页访客|主页点击|Profile\s*visits?)[ \t:：]+([\d.,]+(?:[ \t]*[亿万wkKmM])?)(?![-/.年]\d)/im,
      },
    ];

    const metrics = {};

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const rule of rules) {
        if (metrics[rule.key] !== undefined) continue;
        if (rule.re.test(line)) {
          const nextLine = lines[i + 1];
          // If the next line explicitly indicates missing data (e.g. "-" or "--"), do not steal prevNum.
          if (isMissingValueToken(nextLine)) continue;
          const nextNum = parseCompactNum(nextLine);
          const prevNum = parseCompactNum(lines[i - 1]);
          let picked = null;
          if (nextNum !== null && prevNum !== null) {
            picked = isValueAboveLabelRun(lines, i) ? prevNum : nextNum;
          } else if (nextNum !== null) {
            picked = nextNum;
          } else if (prevNum !== null) {
            // Only use prevNum if it isn't owned by a preceding label or part of an icon-only number run (e.g. "9\n4\n分享" action button).
            const prevOwnedByPrevLabel = i >= 2 && isShortStatLabel(lines[i - 2]) && !isValueAboveLabelRun(lines, i);
            const prevIsPartOfNumberRun = i >= 2 && parseCompactNum(lines[i - 2]) !== null;
            if (!prevOwnedByPrevLabel && !prevIsPartOfNumberRun) picked = prevNum;
          }
          if (picked !== null && picked >= 0) {
            metrics[rule.key] = picked;
          }
        }
      }
    }

    if (platform === 'x' && metrics.followers === undefined) {
      // Matches both "Verified followers 120 120 / 3.4K" and X's animated digit-split DOM
      // "Verified followers\n24\n2\n4\n/ \n33\n3\n3".
      const ratio = text.match(
        /^[ \t]*Verified followers\s+([\d.,]+(?:[ \t]*[km])?)(?:\s+(?:\1|[\d.,km](?:\s+[\d.,km]){1,10}))?\s*\/\s*([\d.,]+(?:[ \t]*[km])?)(?=\s|$)/im
      );
      const verified = parseCompactNum(ratio?.[1]);
      const total = parseCompactNum(ratio?.[2]);
      if (verified !== null && total !== null && total >= verified) {
        metrics.followers = total;
      }
    }

    for (const rule of rules) {
      if (metrics[rule.key] !== undefined) continue;
      // Avoid matching inline when the label line explicitly had a missing-value placeholder.
      const hasMissingLabel = lines.some((l, idx) => rule.re.test(l) && isMissingValueToken(lines[idx + 1]));
      if (hasMissingLabel) continue;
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
    const iso = s.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?(?:[ \t]+(\d{1,2}:\d{2}))?/);
    if (iso) {
      const y = iso[1];
      const m = iso[2].padStart(2, '0');
      const d = iso[3].padStart(2, '0');
      return iso[4] ? `${y}-${m}-${d} ${iso[4]}` : `${y}-${m}-${d}`;
    }
    const md = s.match(/(?:发布于|发表于|发布时间[:：]?\s*)(\d{1,2})[-/.月](\d{1,2})(?:日)?(?:[ \t]+(\d{1,2}:\d{2}))?/);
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
      /^(?:·|•|编辑|编辑作品|删除|删除作品|设置权限|可见权限|置顶|作品置顶|评论管理|弹幕管理|查看数据|数据分析|详情|操作|更多|已发布|审核中|公开|公开可见|私密|仅自己可见|仅互关朋友可见|定时发布|转发|分享|点赞|评论|收藏|播放|观看|阅读|曝光|展现|完播率|2秒跳出率|吸粉量|弹幕|推广|加热|去推广|发表视频|最近视频|最近图文|全部视频|[-–—]+|\d{1,2}:\d{2})$/i.test(
        line
      ) ||
      /^发布[于时]/.test(line) ||
      /^20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}/.test(line) ||
      parseCompactNum(line) !== null ||
      /^\d+(?:\.\d+)?%$/.test(line)
    );
  }

  function parsePostCardText(cardText, fallbackUrl = '', fallbackTitle = '', platform = '') {
    const raw = String(cardText || '').trim();
    if (!raw) return null;

    const lines = raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const publishedAt = extractDateFromText(raw);
    const metrics = extractMetricsFromText(raw, platform);

    // Completion rate / CTR optional extraction
    const completionMatch = raw.match(/(?:完播率|完整播放率)[\s:：]*(\d+(?:\.\d+)?%)/i);
    const completionRate = completionMatch ? completionMatch[1] : '';

    // Pick title: prefer explicit fallbackTitle, else first non-noise line
    let title = String(fallbackTitle || '').trim();
    if (!title) {
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        // On X analytics content rows ("Author\n·\n2026年11月28日\n..."), skip the author header line.
        if (platform === 'x' && (lines[i + 1] === '·' || /^20\d{2}[-/.年]/.test(lines[i + 2] || ''))) {
          continue;
        }
        if (!isNoiseLine(line) && line.length >= 2) {
          title = line.slice(0, 120);
          break;
        }
      }
    }

    const metricCount = Object.keys(metrics).length;
    if (!title || (metricCount === 0 && !publishedAt)) return null;

    // Fallback positional compact numbers when a row has icons without text labels
    if (metricCount === 0) {
      const nums = lines.map((l) => parseCompactNum(l)).filter((n) => n !== null);
      if (platform === 'x' && nums.length >= 4) {
        // X analytics content columns: Impressions, Likes, Replies, Reposts (take trailing 4 numbers)
        const tail = nums.slice(-4);
        metrics.impressions = tail[0];
        metrics.likes = tail[1];
        metrics.comments = tail[2];
        metrics.shares = tail[3];
      } else if (platform === 'xiaohongshu' && nums.length >= 5) {
        // Xiaohongshu creator note-manager icons: Views, Comments, Likes, Favorites, Shares
        const tail = nums.slice(-5);
        metrics.views = tail[0];
        metrics.comments = tail[1];
        metrics.likes = tail[2];
        metrics.favorites = tail[3];
        metrics.shares = tail[4];
      } else if (platform === 'weixin_channels' && nums.length >= 4) {
        // WeChat Channels post-feed-item icons: Views, Heart/Likes, Comments, Shares, Thumb/Favorites
        const tail = nums.length >= 5 ? nums.slice(-5) : nums.slice(-4);
        metrics.views = tail[0];
        metrics.likes = tail[1];
        metrics.comments = tail[2];
        metrics.shares = tail[3];
        if (tail[4] !== undefined) metrics.favorites = tail[4];
      } else if (nums.length >= 2) {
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

  function extractPostsFromBlocks(blocks, platform = '') {
    const seen = new Set();
    const posts = [];
    for (const block of blocks || []) {
      const text = typeof block === 'string' ? block : block?.text || '';
      const url = typeof block === 'object' ? block?.url || '' : '';
      const title = typeof block === 'object' ? block?.title || '' : '';
      const blockPlatform = (typeof block === 'object' && block?.platform) || platform;
      const parsed = parsePostCardText(text, url, title, blockPlatform);
      if (!parsed) continue;
      const dedupeKey = `${parsed.post_title}|${parsed.published_at}|${parsed.views ?? ''}|${parsed.impressions ?? ''}|${parsed.likes ?? ''}`;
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

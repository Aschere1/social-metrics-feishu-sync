import test from 'node:test';
import assert from 'node:assert/strict';
import parser from '../extension/parser.js';

test('parseCompactNum handles Chinese and English compact units', () => {
  assert.equal(parser.parseCompactNum('1,234'), 1234);
  assert.equal(parser.parseCompactNum('1.2万'), 12000);
  assert.equal(parser.parseCompactNum('3.5w'), 35000);
  assert.equal(parser.parseCompactNum('2.4k'), 2400);
  assert.equal(parser.parseCompactNum('1.5M'), 1500000);
  assert.equal(parser.parseCompactNum('0.5亿'), 50000000);
  assert.equal(parser.parseCompactNum('not-a-number'), null);
});

test('detectPlatformFromUrl detects Douyin, XHS, WeChat Channels, and X routes', () => {
  const dyHome = parser.detectPlatformFromUrl('creator.douyin.com', '/creator-micro/home');
  assert.equal(dyHome.platform, 'douyin');
  assert.equal(dyHome.isAnalyticsRoute, true);

  const dyManage = parser.detectPlatformFromUrl('creator.douyin.com', '/creator-micro/content/manage');
  assert.equal(dyManage.platform, 'douyin');
  assert.equal(dyManage.isPostListRoute, true);

  const xhs = parser.detectPlatformFromUrl('creator.xiaohongshu.com', '/creator/notemanage');
  assert.equal(xhs.platform, 'xiaohongshu');
  assert.equal(xhs.isPostListRoute, true);

  const wx = parser.detectPlatformFromUrl('channels.weixin.qq.com', '/platform/post/list');
  assert.equal(wx.platform, 'weixin_channels');
  assert.equal(wx.isPostListRoute, true);

  const x = parser.detectPlatformFromUrl('x.com', '/i/account_analytics');
  assert.equal(x.platform, 'x');
  assert.equal(x.isAnalyticsRoute, true);
});

test('extractDouyinHomeTextMetrics parses Douyin creator home overview', () => {
  const sample = `
账号总览
近7天
粉丝数
2.3万
播放量
18.6万
主页访问量
1,420
作品点赞
4,512
作品评论
312
作品分享
189
  `;
  const m = parser.extractDouyinHomeTextMetrics(sample);
  assert.deepEqual(m, {
    followers: 23000,
    views: 186000,
    profile_clicks: 1420,
    likes: 4512,
    comments: 312,
    shares: 189,
  });
});

test('extractMetricsFromText parses Xiaohongshu & WeChat Channels overview text', () => {
  const xhsText = `
近7日数据概览
粉丝数
8,920
曝光量
12.4万
观看次数
3.2万
点赞数
1,850
收藏数
940
评论数
126
  `;
  const xhs = parser.extractMetricsFromText(xhsText, 'xiaohongshu');
  assert.equal(xhs.followers, 8920);
  assert.equal(xhs.impressions, 124000);
  assert.equal(xhs.views, 32000);
  assert.equal(xhs.likes, 1850);
  assert.equal(xhs.favorites, 940);
  assert.equal(xhs.comments, 126);

  const wxText = `
视频号近30天数据
总关注数：1.5万
播放量：45.2万
点赞：1.1万
转发：2,340
评论：618
  `;
  const wx = parser.extractMetricsFromText(wxText, 'weixin_channels');
  assert.equal(wx.followers, 15000);
  assert.equal(wx.views, 452000);
  assert.equal(wx.likes, 11000);
  assert.equal(wx.shares, 2340);
  assert.equal(wx.comments, 618);
  assert.equal(parser.detectPeriodLabel(wxText), '30d');
});

test('extractMetricsFromText parses X verified/total followers ratio', () => {
  const xText = `
Impressions
42.5K
Verified followers 120 120 / 3.4K
Likes
890
Replies
45
  `;
  const x = parser.extractMetricsFromText(xText, 'x');
  assert.equal(x.impressions, 42500);
  assert.equal(x.followers, 3400);
  assert.equal(x.likes, 890);
  assert.equal(x.comments, 45);
});

test('extractPostsFromBlocks parses per-post metrics with labeled and icon-only rows', () => {
  const blocks = [
    {
      title: '秋季新品开箱实测：3个避坑细节',
      url: 'https://creator.douyin.com/creator-micro/content/detail/123',
      text: `
秋季新品开箱实测：3个避坑细节
2026-12-10 18:30
播放量 5.4万
点赞 2,130
评论 184
收藏 640
分享 310
完播率 28.4%
      `,
    },
    {
      text: `
为什么90%的新手都把包装尺寸算错了
发布于 2026-12-09 12:15
1.8万
620
45
190
82
      `,
    },
    {
      // duplicate of first should be deduplicated
      title: '秋季新品开箱实测：3个避坑细节',
      text: `
秋季新品开箱实测：3个避坑细节
2026-12-10 18:30
播放量 5.4万
点赞 2,130
      `,
    },
  ];

  const posts = parser.extractPostsFromBlocks(blocks);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].post_title, '秋季新品开箱实测：3个避坑细节');
  assert.equal(posts[0].published_at, '2026-12-10 18:30');
  assert.equal(posts[0].views, 54000);
  assert.equal(posts[0].likes, 2130);
  assert.equal(posts[0].comments, 184);
  assert.equal(posts[0].favorites, 640);
  assert.equal(posts[0].shares, 310);
  assert.equal(posts[0].completion_rate, '28.4%');

  assert.equal(posts[1].post_title, '为什么90%的新手都把包装尺寸算错了');
  assert.equal(posts[1].published_at, '2026-12-09 12:15');
  assert.equal(posts[1].views, 18000);
  assert.equal(posts[1].likes, 620);
  assert.equal(posts[1].comments, 45);
  assert.equal(posts[1].favorites, 190);
  assert.equal(posts[1].shares, 82);
});

test('CSV builders generate UTF-8 BOM CSV for overview and post records', () => {
  const overview = parser.buildSyncPayload({
    date: '2026-12-11',
    brand: 'BrandA',
    platform: 'douyin',
    accountName: 'BrandA官方号',
    operator: 'Alice',
    period: '7d',
    metrics: { followers: 12000, views: 88000, likes: 3200 },
  });
  const csv = parser.recordsToCsv([overview]);
  assert.ok(csv.startsWith('\uFEFFdate,brand,platform,account_name'));
  assert.ok(csv.includes('2026-12-11,BrandA,douyin,BrandA官方号,Alice,7d,12000,88000,,3200'));

  const post = parser.buildPostPayload({
    date: '2026-12-11',
    brand: 'BrandA',
    platform: 'xiaohongshu',
    accountName: 'BrandA小红书',
    post: {
      post_title: '测试笔记,带逗号',
      published_at: '2026-12-10',
      views: 4500,
      likes: 210,
    },
  });
  const pCsv = parser.postsToCsv([post]);
  assert.ok(pCsv.includes('"测试笔记,带逗号"'));
  assert.ok(pCsv.includes(',4500,,210,'));
});

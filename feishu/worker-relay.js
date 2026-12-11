/**
 * Optional Cloudflare Worker relay for engineering teams that prefer
 * writing directly to Feishu Bitable OpenAPI with Bearer token auth
 * instead of using zero-code Feishu Automation Webhooks.
 *
 * Required secrets / env vars:
 * - RELAY_TOKEN           (Bearer token checked against Authorization header)
 * - FEISHU_APP_ID         (Feishu custom app ID)
 * - FEISHU_APP_SECRET     (Feishu custom app secret)
 * - FEISHU_APP_TOKEN      (Bitable app_token from URL /base/<app_token>)
 * - FEISHU_OVERVIEW_TABLE (Bitable table_id for account overview records)
 * - FEISHU_POSTS_TABLE    (Optional Bitable table_id for per-post records)
 */

let cachedToken = { value: '', expiresAt: 0 };

async function getTenantAccessToken(env) {
  const now = Date.now();
  if (cachedToken.value && cachedToken.expiresAt - 60_000 > now) {
    return cachedToken.value;
  }
  const res = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      app_id: env.FEISHU_APP_ID,
      app_secret: env.FEISHU_APP_SECRET,
    }),
  });
  const data = await res.json();
  if (!res.ok || data.code !== 0 || !data.tenant_access_token) {
    throw new Error(`Feishu auth failed: ${data.msg || res.status}`);
  }
  cachedToken = {
    value: data.tenant_access_token,
    expiresAt: now + Number(data.expire || 7200) * 1000,
  };
  return cachedToken.value;
}

function mapFields(payload) {
  if (payload.record_type === 'post_metrics') {
    return {
      抓取日期: payload.date || '',
      品牌: payload.brand || '',
      平台: payload.platform || '',
      账号名称: payload.account_name || '',
      运营负责人: payload.operator || '',
      作品标题: payload.post_title || '',
      发布时间: payload.published_at || '',
      作品链接: payload.post_url || '',
      '播放/阅读': payload.views,
      曝光: payload.impressions,
      点赞: payload.likes,
      评论: payload.comments,
      收藏: payload.favorites,
      '分享/转发': payload.shares,
      完播率: payload.completion_rate || '',
      同步时间: payload.synced_at || '',
    };
  }

  return {
    统计日期: payload.date || '',
    品牌: payload.brand || '',
    平台: payload.platform || '',
    账号名称: payload.account_name || '',
    运营负责人: payload.operator || '',
    统计周期: payload.period || '7d',
    粉丝数: payload.followers,
    '播放/阅读': payload.views,
    '曝光/展现': payload.impressions,
    点赞: payload.likes,
    评论: payload.comments,
    收藏: payload.favorites,
    '分享/转发': payload.shares,
    主页访问: payload.profile_clicks,
    同步时间: payload.synced_at || '',
  };
}

function stripNullish(fields) {
  const clean = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== null && v !== undefined && v !== '') clean[k] = v;
  }
  return clean;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }

    if (request.method !== 'POST') {
      return Response.json({ ok: false, error: 'method_not_allowed' }, { status: 405 });
    }

    if (env.RELAY_TOKEN) {
      const auth = request.headers.get('Authorization') || '';
      if (auth !== `Bearer ${env.RELAY_TOKEN}`) {
        return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
      }
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return Response.json({ ok: false, error: 'invalid_json' }, { status: 400 });
    }

    const tableId =
      payload.record_type === 'post_metrics'
        ? env.FEISHU_POSTS_TABLE || env.FEISHU_OVERVIEW_TABLE
        : env.FEISHU_OVERVIEW_TABLE;

    if (!env.FEISHU_APP_TOKEN || !tableId) {
      return Response.json({ ok: false, error: 'missing_feishu_table_config' }, { status: 500 });
    }

    try {
      const token = await getTenantAccessToken(env);
      const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${env.FEISHU_APP_TOKEN}/tables/${tableId}/records`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify({ fields: stripNullish(mapFields(payload)) }),
      });
      const data = await res.json();
      if (!res.ok || data.code !== 0) {
        return Response.json({ ok: false, error: data.msg || `HTTP ${res.status}`, code: data.code }, { status: 502 });
      }
      return Response.json({ ok: true, record_id: data.data?.record?.record_id || '' }, { status: 200 });
    } catch (err) {
      return Response.json({ ok: false, error: err?.message || String(err) }, { status: 500 });
    }
  },
};

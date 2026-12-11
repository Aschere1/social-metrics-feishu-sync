#!/usr/bin/env node
/**
 * Local Feishu Bitable relay powered by `lark-cli` (zero third-party dependencies).
 *
 * Ideal when your Feishu plan does not include the paid Bitable "Webhook Trigger" add-on
 * and you already have `lark-cli` logged in locally (`lark-cli auth login`).
 *
 * Usage:
 *   node feishu/local-lark-cli-relay.mjs \
 *     --base-token <bitable_app_token> \
 *     --overview-table <overview_table_id> \
 *     --posts-table <posts_table_id> \
 *     [--port 18787] [--token optional_bearer] [--as user]
 *
 * Or via environment variables:
 *   FEISHU_BASE_TOKEN, FEISHU_OVERVIEW_TABLE, FEISHU_POSTS_TABLE, PORT, RELAY_TOKEN, FEISHU_IDENTITY
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      out[key] = val;
    }
  }
  return out;
}

function resolveLarkCliInvocation() {
  if (process.env.LARK_CLI_RUN_JS && fs.existsSync(process.env.LARK_CLI_RUN_JS)) {
    return { cmd: process.execPath, prefixArgs: [process.env.LARK_CLI_RUN_JS] };
  }

  // On Windows, invoking `lark-cli.ps1` / `.cmd` directly via spawnSync without a shell fails,
  // whereas spawning `node <dir>/node_modules/@larksuite/cli/scripts/run.js` works with zero shell quoting bugs.
  if (process.platform === 'win32') {
    const whereRes = spawnSync('where.exe', ['lark-cli'], { encoding: 'utf8' });
    const candidates = (whereRes.stdout || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const c of candidates) {
      const dir = path.dirname(c);
      const runJs = path.join(dir, 'node_modules', '@larksuite', 'cli', 'scripts', 'run.js');
      if (fs.existsSync(runJs)) {
        return { cmd: process.execPath, prefixArgs: [runJs] };
      }
      if (c.toLowerCase().endsWith('.exe')) {
        return { cmd: c, prefixArgs: [] };
      }
    }
  }

  return { cmd: 'lark-cli', prefixArgs: [] };
}

function cleanRecord(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v) && (v.length === 0 || !v[0])) continue;
    out[k] = v;
  }
  return out;
}

export function mapPayloadToBitableRecord(payload, { overviewTable, postsTable }) {
  const knownPlatforms = new Set(['douyin', 'xiaohongshu', 'weixin_channels', 'x', 'manual_paste']);
  const platformVal = knownPlatforms.has(payload.platform) ? [payload.platform] : ['manual_paste'];

  if (payload.record_type === 'post_metrics') {
    return {
      tableId: postsTable || overviewTable,
      record: cleanRecord({
        抓取日期: payload.date,
        品牌: payload.brand,
        平台: platformVal,
        账号名称: payload.account_name,
        运营负责人: payload.operator,
        作品标题: payload.post_title,
        发布时间: payload.published_at,
        作品链接: payload.post_url,
        '播放/阅读': payload.views,
        曝光: payload.impressions,
        点赞: payload.likes,
        评论: payload.comments,
        收藏: payload.favorites,
        '分享/转发': payload.shares,
        完播率: payload.completion_rate,
        同步时间: payload.synced_at,
      }),
    };
  }

  const knownPeriods = new Set(['1d', '7d', '14d', '30d']);
  const periodVal = knownPeriods.has(payload.period) ? [payload.period] : ['7d'];
  return {
    tableId: overviewTable,
    record: cleanRecord({
      统计日期: payload.date,
      品牌: payload.brand,
      平台: platformVal,
      账号名称: payload.account_name,
      运营负责人: payload.operator,
      统计周期: periodVal,
      粉丝数: payload.followers,
      '播放/阅读': payload.views,
      '曝光/展现': payload.impressions,
      点赞: payload.likes,
      评论: payload.comments,
      收藏: payload.favorites,
      '分享/转发': payload.shares,
      主页访问: payload.profile_clicks,
      同步时间: payload.synced_at,
    }),
  };
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS });
  res.end(JSON.stringify(body));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const baseToken = args['base-token'] || process.env.FEISHU_BASE_TOKEN || '';
  const overviewTable = args['overview-table'] || process.env.FEISHU_OVERVIEW_TABLE || '';
  const postsTable = args['posts-table'] || process.env.FEISHU_POSTS_TABLE || overviewTable;
  const port = Number(args.port || process.env.PORT || 18787);
  const host = args.host || process.env.HOST || '127.0.0.1';
  const relayToken = args.token || process.env.RELAY_TOKEN || '';
  const identity = args.as || process.env.FEISHU_IDENTITY || 'user';

  if (!baseToken || !overviewTable) {
    console.error(
      'Missing required config. Pass --base-token <token> --overview-table <table_id> [--posts-table <table_id>] (or set FEISHU_BASE_TOKEN & FEISHU_OVERVIEW_TABLE).'
    );
    process.exit(1);
  }

  const cli = resolveLarkCliInvocation();
  // Serialize Bitable writes to avoid Feishu concurrent write conflict (1254291).
  let writeQueue = Promise.resolve();

  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    if (req.method === 'GET' && req.url === '/health') {
      sendJson(res, 200, { ok: true, baseToken, overviewTable, postsTable, identity });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
      return;
    }

    if (relayToken) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${relayToken}`) {
        sendJson(res, 401, { ok: false, error: 'unauthorized' });
        return;
      }
    }

    let rawBody = '';
    req.on('data', (chunk) => {
      rawBody += chunk;
    });
    req.on('end', () => {
      writeQueue = writeQueue.then(() => {
        let payload;
        try {
          payload = JSON.parse(rawBody);
        } catch {
          sendJson(res, 400, { ok: false, error: 'invalid_json' });
          return;
        }

        const { tableId, record } = mapPayloadToBitableRecord(payload, { overviewTable, postsTable });
        const cliPayload = JSON.stringify({ create_records: [record] });
        const result = spawnSync(
          cli.cmd,
          [
            ...cli.prefixArgs,
            'base',
            '+record-batch-create',
            '--base-token',
            baseToken,
            '--table-id',
            tableId,
            '--json',
            cliPayload,
            '--as',
            identity,
          ],
          { encoding: 'utf8' }
        );

        const stdout = (result.stdout || '').trim();
        let parsed = null;
        try {
          parsed = JSON.parse(stdout);
        } catch {
          // ignore
        }

        if (result.status !== 0 || !parsed?.ok) {
          const errMsg = parsed?.error?.message || stdout || (result.stderr || '').trim() || `lark-cli exit ${result.status}`;
          console.error(`[relay:err] ${payload.record_type} -> ${tableId}: ${errMsg}`);
          sendJson(res, 502, { ok: false, error: errMsg });
          return;
        }

        const recordIds = parsed.data?.record_id_list || [];
        console.log(`[relay:ok] ${payload.record_type} (${payload.platform}/${payload.account_name}) -> ${tableId} ${JSON.stringify(recordIds)}`);
        sendJson(res, 200, { ok: true, table_id: tableId, record_ids: recordIds });
      });
    });
  });

  server.listen(port, host, () => {
    console.log(`Social Metrics local lark-cli relay listening on http://${host}:${port}/webhook`);
    console.log(`  base=${baseToken} overview=${overviewTable} posts=${postsTable} identity=${identity}`);
  });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  main();
}

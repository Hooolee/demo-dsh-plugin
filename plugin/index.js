/**
 * 跨会话参数示例插件：Host 半。
 *
 * 参数保存在 profile 的插件配置里（cordis.patch.yml 的 config），
 * 因此同一 profile 下的新会话都能读到；这不是「每个会话各自存值」。
 *
 * Host 只提供两件事：
 * - 一次启动时把配置注册成提示词片段，让新会话能读到；
 * - 给浏览器半提供 /plugin/session-params 的读写接口，
 *   保存时通过 configEditor 写回 profile 配置。
 */
import { randomUUID, timingSafeEqual } from 'node:crypto';

export const inject = ['webServer', 'systemPrompt'];

const ROUTE_PREFIX = '/plugin/session-params';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const MAX_BODY_BYTES = 8192;

/** 每个字段的最大字符数，保存时校验。 */
const LIMITS = { greeting: 80, favoriteColor: 40, note: 400 };
const STRING_FIELDS = ['greeting', 'favoriteColor', 'note'];
const DEFAULTS = { greeting: '你好', favoriteColor: '蓝色', note: '', enabled: true };

function json(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function sameToken(actual, expected) {
  return typeof actual === 'string'
    && Buffer.byteLength(actual) === Buffer.byteLength(expected)
    && timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk);
    if (size > MAX_BODY_BYTES) throw new Error('请求体过大');
    chunks.push(Buffer.from(chunk));
  }
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('需要 JSON 对象');
  return parsed;
}

/** 把生效配置整理成四个已知字段。 */
function effective(config) {
  const values = {};
  for (const key of STRING_FIELDS) values[key] = typeof config[key] === 'string' ? config[key] : DEFAULTS[key];
  values.enabled = typeof config.enabled === 'boolean' ? config.enabled : DEFAULTS.enabled;
  return values;
}

/** 校验并规整浏览器提交的值。 */
function normalize(input) {
  const values = {};
  for (const key of STRING_FIELDS) {
    const raw = input[key];
    if (typeof raw !== 'string') throw new Error(`字段 ${key} 必须是字符串`);
    const text = raw.trim();
    if (text.length > LIMITS[key]) throw new Error(`字段 ${key} 最多 ${LIMITS[key]} 个字符`);
    values[key] = text;
  }
  if (typeof input.enabled !== 'boolean') throw new Error('enabled 必须是布尔值');
  values.enabled = input.enabled;
  return values;
}

export function apply(ctx, config) {
  const current = effective(config);
  const token = randomUUID();
  const editor = ctx.get('configEditor');

  ctx.logger.info('session-params: configuration loaded', current);

  if (current.enabled) {
    ctx.systemPrompt.section({
      name: 'session-params-example',
      order: 100,
      text: () => [
        '【跨会话插件参数示例】',
        `问候语：${current.greeting}`,
        `喜欢的颜色：${current.favoriteColor}`,
        `备注：${current.note || '（未填写）'}`,
        '这些值来自 DSH 插件配置，同一 profile 下的新会话都能读到。',
      ].join('\n'),
    });
  }

  const state = () => ({ ...current, token, editable: editor !== undefined });

  const guard = (req, res, method, origin) => {
    if (!LOOPBACK.has(req.socket?.remoteAddress)) {
      json(res, 403, { ok: false, error: '只允许本机访问' });
      return false;
    }
    if (req.headers.origin && req.headers.origin !== origin && req.headers.origin !== 'dsh-app://app') {
      json(res, 403, { ok: false, error: '来源不匹配' });
      return false;
    }
    if (req.method !== method) {
      res.setHeader('allow', method);
      json(res, 405, { ok: false, error: `请使用 ${method}` });
      return false;
    }
    return true;
  };

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/state`,
    handler: async (req, res) => {
      if (!guard(req, res, 'GET', ctx.webServer.getOrigin())) return;
      json(res, 200, { ok: true, state: state() });
    },
  }), 'session-params: read state');

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/save`,
    handler: async (req, res) => {
      if (!guard(req, res, 'POST', ctx.webServer.getOrigin())) return;
      if (!sameToken(req.headers['x-session-params-token'], token)) {
        return json(res, 403, { ok: false, error: '页面已过期，请刷新设置页后重试' });
      }
      if (!/^application\/json(?:;|$)/iu.test(req.headers['content-type'] || '')) {
        return json(res, 415, { ok: false, error: '请使用 application/json' });
      }
      let values;
      try {
        values = normalize(await readBody(req));
      } catch (error) {
        return json(res, 400, { ok: false, error: String(error.message || error) });
      }
      const entry = ctx.fiber.entry;
      const writer = ctx.get('configEditor');
      if (writer === undefined || entry === undefined) {
        return json(res, 409, { ok: false, error: '当前 profile 不支持保存配置' });
      }
      try {
        await writer.edit(entry, currentConfig => ({ ...currentConfig, ...values }));
      } catch (error) {
        return json(res, 409, { ok: false, error: String(error.message || error) });
      }
      json(res, 200, { ok: true, state: { ...values, token, editable: true } });
    },
  }), 'session-params: save state');
}

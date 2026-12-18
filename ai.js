import OpenAI from 'openai';
import { createHash } from 'node:crypto';

const DAY = 86400000;
const OFFSET = 8 * 3600000;
const labels = { report: '心理分析报告', healing: '心理疗愈', vision: '图片识别' };

export function complete(options) {
  const client = new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY,
    baseURL: 'https://api.deepseek.com',
    maxRetries: 0,
    timeout: 90000
  });
  return client.chat.completions.create({
    ...options, model: 'deepseek-flash', thinking: { type: 'disabled' }
  });
}

export function createQuota(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_quotas (
    ip_hash TEXT NOT NULL, feature TEXT NOT NULL, day INTEGER NOT NULL,
    used INTEGER NOT NULL, last_ms INTEGER NOT NULL, PRIMARY KEY (ip_hash, feature)
  ); CREATE INDEX IF NOT EXISTS ai_quotas_day ON ai_quotas(day)`);
  const read = db.prepare('SELECT * FROM ai_quotas WHERE ip_hash=? AND feature=?');
  const write = db.prepare('INSERT OR REPLACE INTO ai_quotas (ip_hash,feature,day,used,last_ms) VALUES (?,?,?,?,?)');
  const prune = db.prepare('DELETE FROM ai_quotas WHERE day < ?');
  // Keep yesterday's timestamp across midnight for the rolling cooldown.
  return db.transaction((ip, feature, now = Date.now()) => {
    const key = createHash('sha256').update(ip.replace(/^::ffff:/i, '')).digest('hex');
    const day = Math.floor((now + OFFSET) / DAY);
    const row = read.get(key, feature);
    const used = row?.day === day ? row.used : 0;
    const daily = used >= 10;
    const next = Math.max(
      row ? row.last_ms + 60000 : 0,
      daily ? (day + 1) * DAY - OFFSET : 0
    );
    if (now < next) {
      const retryAfter = Math.ceil((next - now) / 1000);
      const error = labels[feature] + (daily
        ? '今日已达 10 次上限，按北京时间零点重置。'
        : `每分钟限 1 次，请 ${retryAfter} 秒后再试。`);
      return { status: 429, error, retryAfter };
    }
    prune.run(day - 1);
    write.run(key, feature, day, used + 1, now);
    return null;
  }).immediate;
}

export function checkAI(req, res, feature) {
  const failure = !process.env.DEEPSEEK_API_KEY?.trim()
    ? { status: 503, error: 'AI 服务尚未配置，请稍后重试。' }
    : req.app.locals.consume(req.ip, feature);
  if (!failure) return true;
  if (failure.retryAfter) res.set('Retry-After', String(failure.retryAfter));
  res.status(failure.status).json({ success: false, ...failure });
  return false;
}

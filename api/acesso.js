import crypto from 'node:crypto';
import { cors, json, authorized } from './_lib.js';

/* Relatório de acessos do site.
   POST (público, via sendBeacon do site): registra visita, filme assistido, clique de contato ou fim da visita.
   GET  (com sessão do painel): devolve o resumo do período (?dias=7|30|90).
   Guarda só contagens agregadas por dia no Redis (Upstash, pela Vercel). Não usa cookie e não guarda IP:
   o visitante único do dia é um hash de IP + navegador + dia + segredo, que muda todo dia. */

const URL_ = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const TZ = 'America/Sao_Paulo';
const KEEP_DAYS = 400;
const LOG_MAX = 600;
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl|wget|python|node-fetch|axios/i;

async function redis(cmds) {
  const r = await fetch(URL_().replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN(), 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).map((x) => x.result);
}

const dayOf = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const clean = (s, n = 60) => String(s || '').toLowerCase().replace(/[^a-z0-9.\-]/g, '').slice(0, n);

function device(ua) {
  if (/ipad|tablet|(android(?!.*mobile))/i.test(ua)) return 'tablet';
  if (/mobi|iphone|android/i.test(ua)) return 'celular';
  return 'computador';
}

function parse(body) {
  if (!body) return null;
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') { if (body.length > 2000) return null; try { return JSON.parse(body); } catch { return null; } }
  return typeof body === 'object' ? body : null;
}

async function record(req, res) {
  try { await track(req); } catch {}
  res.status(204).end();
}

async function track(req) {
  if (!URL_() || !TOKEN()) return;
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || BOT.test(ua)) return;
  const e = parse(req.body);
  if (!e || typeof e.t !== 'string') return;

  const day = dayOf();
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const vid = crypto.createHash('sha256').update((process.env.PAINEL_SEGREDO || 'animamus') + day + ip + ua).digest('hex').slice(0, 12);
  const H = 'ac:d:' + day, U = 'ac:u:' + day;
  const ttl = String(KEEP_DAYS * 86400);
  const inc = (f, n = 1) => ['HINCRBY', H, f, String(n)];
  const cmds = [];
  let log = null;

  if (e.t === 'v') {
    const pais = clean(req.headers['x-vercel-ip-country'], 2).toUpperCase() || '??';
    let cidade = '';
    try { cidade = decodeURIComponent(String(req.headers['x-vercel-ip-city'] || '')).slice(0, 40); } catch {}
    const origem = clean(e.o, 80) || 'direto';
    const disp = device(ua);
    const lang = e.l === 'en' ? 'en' : 'pt';
    cmds.push(['PFADD', U, vid], inc('v'), inc('l:' + lang), inc('dv:' + disp), inc('pa:' + pais), inc('o:' + origem));
    if (cidade) cmds.push(inc('ci:' + pais + '|' + cidade.replace(/\|/g, ' ')));
    log = { t: 'v', pais, cidade, origem, disp, lang };
  } else if (e.t === 'f') {
    const id = clean(e.id, 60);
    if (!id) return;
    cmds.push(inc('f:' + id));
    log = { t: 'f', id };
  } else if (e.t === 'c') {
    const k = ['email', 'telefone', 'whatsapp', 'mapa', 'instagram', 'linkedin', 'vimeo'].includes(e.k) ? e.k : '';
    if (!k) return;
    cmds.push(inc('c:' + k));
    log = { t: 'c', k };
  } else if (e.t === 'e') {
    const seg = Math.max(0, Math.min(3600, Math.round(+e.s || 0)));
    const rol = Math.max(0, Math.min(100, Math.round(+e.p || 0)));
    const faixa = rol >= 90 ? '100' : rol >= 66 ? '75' : rol >= 40 ? '50' : '25';
    cmds.push(inc('ts', seg), inc('tn'), inc('r:' + faixa));
    if (e.ct) cmds.push(inc('ct'));
    log = { t: 'e', s: seg, p: rol };
  } else return;

  cmds.push(['EXPIRE', H, ttl], ['EXPIRE', U, ttl]);
  if (log) {
    log.ts = Date.now(); log.vid = vid;
    cmds.push(['LPUSH', 'ac:log', JSON.stringify(log)], ['LTRIM', 'ac:log', '0', String(LOG_MAX - 1)]);
  }
  await redis(cmds);
}

async function report(req, res) {
  if (!authorized(req)) return json(res, 401, { erro: 'Sessão expirada. Entre de novo.' });
  if (!URL_() || !TOKEN()) return json(res, 503, { erro: 'sem-banco' });
  const dias = Math.max(1, Math.min(365, parseInt(req.query && req.query.dias, 10) || 30));
  const days = [];
  for (let i = dias - 1; i >= 0; i--) days.push(dayOf(new Date(Date.now() - i * 864e5)));
  const uniq = [...new Set(days)];
  const cmds = [];
  uniq.forEach((d) => cmds.push(['HGETALL', 'ac:d:' + d]));
  uniq.forEach((d) => cmds.push(['PFCOUNT', 'ac:u:' + d]));
  cmds.push(['PFCOUNT', ...uniq.map((d) => 'ac:u:' + d)]);
  cmds.push(['LRANGE', 'ac:log', '0', String(LOG_MAX - 1)]);
  let out;
  try { out = await redis(cmds); } catch (e) { return json(res, 502, { erro: 'Não consegui ler os acessos agora.' }); }
  const n = uniq.length;
  const porDia = uniq.map((d, i) => {
    const arr = out[i] || [], h = {};
    for (let j = 0; j < arr.length; j += 2) h[arr[j]] = +arr[j + 1] || 0;
    return { dia: d, visitantes: out[n + i] || 0, dados: h };
  });
  const log = (out[2 * n + 1] || []).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean);
  res.setHeader('Cache-Control', 'no-store');
  return json(res, 200, { dias: n, inicio: uniq[0], fim: uniq[n - 1], visitantesUnicos: out[2 * n] || 0, porDia, log });
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'POST') return record(req, res);
  if (req.method === 'GET') return report(req, res);
  return json(res, 405, { erro: 'Método não permitido' });
}

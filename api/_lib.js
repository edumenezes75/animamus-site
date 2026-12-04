import crypto from 'node:crypto';

export const CONTENT_PATH = 'conteudo/site.json';

export function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
}

const secret = () => process.env.PAINEL_SEGREDO || '';
const hmac = (s) => crypto.createHmac('sha256', secret()).update(s).digest('hex');

export function newToken(days = 14) {
  const exp = String(Date.now() + days * 864e5);
  return exp + '.' + hmac(exp);
}

export function authorized(req) {
  if (!secret()) return false;
  const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const [exp, sig] = tok.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || +exp < Date.now()) return false;
  const want = hmac(exp);
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}

export function sameText(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

export function json(res, status, data) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

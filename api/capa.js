import { put } from '@vercel/blob';
import { cors, json, authorized } from './_lib.js';


export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return json(res, 405, { erro: 'Método não permitido' });
  if (!authorized(req)) return json(res, 401, { erro: 'Sessão expirada. Entre de novo.' });
  const { nome, dados } = req.body || {};
  const m = /^data:(image\/(jpeg|png|webp));base64,(.+)$/.exec(String(dados || ''));
  if (!m) return json(res, 400, { erro: 'Imagem inválida' });
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 3_000_000) return json(res, 400, { erro: 'Imagem grande demais' });
  const slug = String(nome || 'capa').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'capa';
  const ext = m[2] === 'jpeg' ? 'jpg' : m[2];
  const r = await put('capas/' + slug + '-' + Date.now() + '.' + ext, buf, { access: 'public', contentType: m[1], addRandomSuffix: false });
  return json(res, 200, { url: r.url });
}

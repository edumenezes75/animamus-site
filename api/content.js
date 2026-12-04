import { get, put } from '@vercel/blob';
import { cors, json, authorized, CONTENT_PATH } from './_lib.js';

async function readContent() {
  try {
    const r = await get(CONTENT_PATH, { access: 'public', useCache: false });
    if (!r || r.statusCode !== 200) return null;
    return await new Response(r.stream).text();
  } catch (e) {
    if (e && /not ?found/i.test(String(e.name || e.message))) return null;
    throw e;
  }
}

function valid(c) {
  if (!c || typeof c !== 'object') return 'Conteúdo vazio';
  if (!Array.isArray(c.filmes)) return 'Lista de filmes ausente';
  if (!c.textos || typeof c.textos !== 'object') return 'Textos ausentes';
  for (const f of c.filmes) {
    if (!f || !f.id || !/^[a-z0-9-]+$/.test(f.id)) return 'Filme com identificador inválido';
    if (!/^\d{6,12}$/.test(String(f.vimeo || ''))) return 'Filme "' + (f.cliente || f.id) + '" sem número do Vimeo válido';
  }
  return null;
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method === 'GET') {
    const txt = await readContent();
    if (!txt) return json(res, 404, { erro: 'Sem conteúdo salvo' });
    res.setHeader('Cache-Control', req.query && req.query.fresh ? 'no-store' : 'public, s-maxage=10, stale-while-revalidate=600');
    res.status(200).setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(txt);
  }

  if (req.method === 'POST') {
    if (!authorized(req)) return json(res, 401, { erro: 'Sessão expirada. Entre de novo.' });
    const c = req.body;
    const err = valid(c);
    if (err) return json(res, 400, { erro: err });
    c.atualizado = new Date().toISOString();
    const txt = JSON.stringify(c);
    if (txt.length > 1_500_000) return json(res, 400, { erro: 'Conteúdo grande demais' });
    const opts = { access: 'public', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 };
    await put('conteudo/historico/' + c.atualizado.replace(/[:.]/g, '-') + '.json', txt, opts);
    await put(CONTENT_PATH, txt, { ...opts, allowOverwrite: true });
    return json(res, 200, { ok: true, atualizado: c.atualizado });
  }

  return json(res, 405, { erro: 'Método não permitido' });
}

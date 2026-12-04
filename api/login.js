import { cors, json, newToken, sameText } from './_lib.js';

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return json(res, 405, { erro: 'Método não permitido' });
  const senha = (req.body && req.body.senha) || '';
  const certa = process.env.PAINEL_SENHA || '';
  if (!certa || !sameText(senha, certa)) {
    await new Promise((r) => setTimeout(r, 800));
    return json(res, 401, { erro: 'Senha incorreta' });
  }
  return json(res, 200, { token: newToken() });
}

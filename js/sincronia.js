// Sincronia automática com o Supabase (iPhone <-> iPad).
// Tudo é gravado primeiro no aparelho; quando há internet, a fila sobe e as novidades descem.
import * as db from './db.js';
import { SUPABASE_URL, SUPABASE_CHAVE } from './config.js';

const LOTE = 500; // pontos da trilha por lote
let sb = null, rodando = false, timer = null;
const ouvintes = [];
export function aoAtualizar(fn) { ouvintes.push(fn); }
const avisar = (s) => ouvintes.forEach((f) => f(s));

export const status = { configurado: !!(SUPABASE_URL && SUPABASE_CHAVE), logado: false, email: null, ultima: null, pendentes: 0, erro: null, sincronizando: false };

export async function iniciar(aoReceber) {
  if (!status.configurado || !window.supabase) return;
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  status.logado = !!data.session; status.email = data.session?.user.email ?? null;
  status.ultima = await db.cfg('ultimaSincronia', null);
  sb.auth.onAuthStateChange((_e, sessao) => { status.logado = !!sessao; status.email = sessao?.user.email ?? null; avisar(status); });
  db.ouvirFila(() => agendar(8000));
  window.addEventListener('online', () => agendar(1000));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') agendar(1000); });
  setInterval(() => agendar(0), 90000);
  receberCallback = aoReceber;
  agendar(1500);
}
let receberCallback = () => {};

export async function entrar(email, senha) {
  // teclado do Android costuma pôr maiúscula ou espaço no fim
  email = String(email || '').trim().toLowerCase();
  senha = String(senha || '').replace(/[\s\u200B]+$/, '').replace(/^[\s\u200B]+/, '');
  const { error } = await sb.auth.signInWithPassword({ email, password: senha });
  if (error) {
    const msg = error.message || String(error);
    throw new Error(/invalid login credentials/i.test(msg) ? `E-mail ou senha incorretos (${email}). Confira com "Mostrar senha".` : 'Erro ao entrar: ' + msg);
  }
  await db.setCfg('ultimoPull', null); // primeira vez: baixa tudo
  agendar(0);
}
export async function sair() { await sb.auth.signOut(); }

function agendar(ms) {
  clearTimeout(timer);
  timer = setTimeout(sincronizar, ms);
}

export async function sincronizar() {
  if (!sb || rodando || !status.logado || !navigator.onLine) { await contarPendentes(); avisar(status); return; }
  rodando = true; status.sincronizando = true; status.erro = null; avisar(status);
  try {
    await enviar();
    const recebidos = await receber();
    status.ultima = Date.now();
    await db.setCfg('ultimaSincronia', status.ultima);
    if (recebidos) receberCallback(recebidos);
  } catch (e) {
    status.erro = e.message || String(e);
  } finally {
    rodando = false; status.sincronizando = false;
    await contarPendentes(); avisar(status);
  }
}

async function meuAparelho() {
  let id = await db.cfg('aparelho', null);
  if (!id) { id = db.novoId('d'); await db.setCfg('aparelho', id); }
  return id;
}

async function contarPendentes() { status.pendentes = (await db.all('fila')).length; }

// ---------- Subir ----------
async function enviar() {
  const { data: u } = await sb.auth.getUser();
  const uid = u.user.id;
  const fila = (await db.all('fila')).sort((a, b) => a.t - b.t);
  for (const f of fila) {
    if (f.apagar) {
      const { error } = await sb.from('registros').upsert({ tabela: f.tabela, id: f.id, dados: null, apagado: true });
      if (error) throw error;
      if (f.tabela === 'fotos') await sb.storage.from('fotos').remove([`${uid}/${f.id}.jpg`]);
    } else {
      const obj = await db.get(f.tabela, f.id);
      if (!obj) { await db.del('fila', f.k); continue; }
      if (f.tabela === 'fotos') {
        const { error: eUp } = await sb.storage.from('fotos').upload(`${uid}/${f.id}.jpg`, obj.blob, { upsert: true, contentType: 'image/jpeg' });
        if (eUp) throw eUp;
        const { error } = await sb.from('registros').upsert({ tabela: 'fotos', id: f.id, dados: { id: f.id }, apagado: false });
        if (error) throw error;
      } else {
        if (f.tabela === 'viagens') await enviarPontos(obj);
        const { error } = await sb.from('registros').upsert({ tabela: f.tabela, id: f.id, dados: { ...obj, _disp: await meuAparelho() }, apagado: false });
        if (error) throw error;
      }
    }
    // só tira da fila se não mudou de novo durante o envio
    const atual = await db.get('fila', f.k);
    if (atual && atual.t === f.t) await db.del('fila', f.k);
  }
}

async function enviarPontos(v) {
  const pts = (await db.porIndice('pontos', 'viagem', v.id)).sort((a, b) => a.t - b.t);
  const enviados = await db.cfg('pts:' + v.id, 0);
  if (pts.length === enviados) return;
  const primeiroLote = Math.floor(enviados / LOTE); // reenvia o último lote incompleto
  const linhas = [];
  for (let n = primeiroLote; n * LOTE < pts.length; n++) {
    linhas.push({ id: `${v.id}_${n}`, viagem: v.id, n, pontos: pts.slice(n * LOTE, (n + 1) * LOTE).map((p) => [p.lon, p.lat, p.t, p.vel, p.alt, p.prec]) });
  }
  const { error } = await sb.from('pontos').upsert(linhas);
  if (error) throw error;
  await db.setCfg('pts:' + v.id, pts.length);
}

// ---------- Descer ----------
async function receber() {
  const desde = await db.cfg('ultimoPull', null);
  let q = sb.from('registros').select('tabela,id,dados,apagado,atualizado').order('atualizado').limit(1000);
  if (desde) q = q.gt('atualizado', new Date(new Date(desde).getTime() - 60000).toISOString()); // folga de 1 min
  const { data, error } = await q;
  if (error) throw error;
  if (!data.length) return 0;
  const { data: u } = await sb.auth.getUser();
  const ativa = await db.cfg('viagemAtiva', null);
  let n = 0;
  for (const r of data) {
    const pend = await db.get('fila', `${r.tabela}:${r.id}`);
    if (pend) continue; // mudança local ainda não enviada vence
    if (r.apagado) {
      if (r.tabela === 'viagens') { if (r.id === ativa) continue; await db.apagarPontos(r.id); }
      await db.del(r.tabela, r.id, { silencioso: true }); n++; continue;
    }
    if (r.tabela === 'fotos') {
      if (await db.get('fotos', r.id)) continue;
      const { data: blob, error: eD } = await sb.storage.from('fotos').download(`${u.user.id}/${r.id}.jpg`);
      if (!eD && blob) { await db.put('fotos', { id: r.id, blob }, { silencioso: true }); n++; }
      continue;
    }
    if (r.dados?._disp === (await meuAparelho()) && (await db.get(r.tabela, r.id))) continue; // eco do que este aparelho mandou
    if (r.dados) delete r.dados._disp;
    if (r.tabela === 'viagens') {
      if (r.id === ativa) continue; // nunca mexe na viagem que este aparelho está gravando
      await receberPontos(r.id);
    }
    await db.put(r.tabela, r.dados, { silencioso: true }); n++;
  }
  await db.setCfg('ultimoPull', data[data.length - 1].atualizado);
  if (data.length === 1000) return n + (await receber());
  return n;
}

async function receberPontos(viagemId) {
  const { data, error } = await sb.from('pontos').select('n,pontos').eq('viagem', viagemId).order('n');
  if (error) throw error;
  await db.apagarPontos(viagemId);
  const pts = [];
  for (const lote of data) for (const [lon, lat, t, vel, alt, prec] of lote.pontos) pts.push({ v: viagemId, lon, lat, t, vel, alt, prec });
  await db.putMuitos('pontos', pts);
  await db.setCfg('pts:' + viagemId, pts.length);
}

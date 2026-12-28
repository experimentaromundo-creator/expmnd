// Rotas que chegam sozinhas: ao abrir, o app lê dados/rotas.json, que é público mas está cifrado (AES-GCM).
// A chave não existe no código nem na internet: sai de uma trilha gravada por nós, que só os nossos aparelhos têm.
import * as db from './db.js';

const ler64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const em64 = (b) => btoa(Array.from(new Uint8Array(b), (n) => String.fromCharCode(n)).join(''));
const chaveAES = (bytes, uso) => crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, [uso]);

async function abrirCaixa({ iv, dado }, bytesChave) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ler64(iv) }, await chaveAES(bytesChave, 'decrypt'), ler64(dado)));
}
async function fecharCaixa(bytes, bytesChave) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: em64(iv), dado: em64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveAES(bytesChave, 'encrypt'), bytes)) };
}

// A trilha inteira vira a chave: horário em milésimos e posição de cada ponto
export async function chaveDaTrilha(pontos) {
  const texto = [...pontos].sort((a, b) => a.t - b.t).map((p) => `${Math.round(p.t)},${Math.round(p.lat * 1e6)},${Math.round(p.lon * 1e6)}`).join('\n');
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('expmnd-rotas\n' + texto)));
}

// Uma chave sorteada fecha as rotas, e cada trilha fecha uma cópia dela: basta o aparelho ter uma das trilhas
export async function fechar(versao, rotas, trilhas) {
  const mestra = crypto.getRandomValues(new Uint8Array(32));
  const chaves = [];
  for (const t of trilhas) chaves.push(await fecharCaixa(mestra, await chaveDaTrilha(t)));
  return { versao, chaves, ...(await fecharCaixa(new TextEncoder().encode(JSON.stringify(rotas)), mestra)) };
}

async function abrirPacote(pacote, viagens) {
  for (const v of viagens) {
    const pontos = await db.porIndice('pontos', 'viagem', v.id);
    if (!pontos.length) continue;
    const chave = await chaveDaTrilha(pontos);
    for (const c of pacote.chaves) {
      let mestra;
      try { mestra = await abrirCaixa(c, chave); } catch { continue; } // não é a trilha desta cópia
      return JSON.parse(new TextDecoder().decode(await abrirCaixa(pacote, mestra)));
    }
  }
  return null;
}

// Só grava rota nova ou com revisão nova. O que foi apagado ou mudado no aparelho não volta sozinho.
let andando = null;
export function receber() {
  andando ||= (async () => {
    const r = await fetch('./dados/rotas.json', { cache: 'no-cache' });
    if (!r.ok) return 0;
    const pacote = await r.json();
    if ((await db.cfg('rotasVersao', 0)) >= pacote.versao) return 0;
    const viagens = (await db.all('viagens')).filter((v) => v.status === 'finalizada').sort((a, b) => a.inicio - b.inicio);
    const tentativa = `${pacote.versao}:${viagens.length}`; // sem trilha nova, não adianta tentar de novo
    if (!viagens.length || (await db.cfg('rotasTentativa', '')) === tentativa) return 0;
    const rotas = await abrirPacote(pacote, viagens);
    if (!rotas) { await db.setCfg('rotasTentativa', tentativa); return 0; }
    const revisoes = await db.cfg('rotasRevisoes', {});
    let novas = 0;
    for (const { rev, ...rota } of rotas) {
      if (revisoes[rota.id] >= rev) continue;
      await db.put('rotas', { ...rota, editado: Date.now() });
      revisoes[rota.id] = rev; novas++;
    }
    await db.setCfg('rotasRevisoes', revisoes);
    await db.setCfg('rotasVersao', pacote.versao);
    return novas;
  })().finally(() => { andando = null; });
  return andando;
}

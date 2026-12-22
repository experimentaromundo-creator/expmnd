// Exportar rota (GPX + resumo) e backup completo entre aparelhos.
import * as db from './db.js';
import { resumo, hms } from './gravacao.js';
import { TIPOS } from './itens.js';

const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const iso = (t) => new Date(t).toISOString();
const nomeArquivo = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').toLowerCase();

export function rotuloItem(it) {
  const t = TIPOS[it.tipo];
  if (it.tipo === 'radar') return `Radar ${it.limite ? it.limite + ' km/h' : 'sem velocidade'}${it.movel ? ' (móvel)' : ''}`;
  if (it.tipo === 'pedagio') return `Pedágio ${it.nome || ''} ${moeda(it.valor, it.moeda)}`.trim();
  if (it.tipo === 'abast') return `Abastecimento ${fmt(it.litros)} L, ${moeda(it.valor, it.moeda)}${it.mediaPainel ? `, painel ${fmt(it.mediaPainel)} km/l` : ''}`;
  if (it.tipo === 'parada') return `Parada: ${it.motivo}`;
  return `${t?.rotulo || 'PDI'}: ${it.nome || ''}`;
}
export const fmt = (n, d = 1) => (n == null ? '--' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d }));
export function moeda(v, m = 'BRL') {
  if (v == null || v === '') return '';
  try { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: m }).format(v); } catch { return `${m} ${v}`; }
}

export async function gerarGPX(v) {
  const pts = (await db.porIndice('pontos', 'viagem', v.id)).sort((a, b) => a.t - b.t);
  const itens = (await db.porIndice('itens', 'viagem', v.id)).filter((i) => i.existe !== false);
  const wpts = itens.map((it) => `  <wpt lat="${it.lat}" lon="${it.lon}"><time>${iso(it.t)}</time><name>${esc(rotuloItem(it))}</name>${it.comentario ? `<desc>${esc(it.comentario)}</desc>` : ''}<type>${esc(it.tipo === 'pdi' ? it.categoria : it.tipo)}</type></wpt>`).join('\n');
  const trk = pts.map((p) => `      <trkpt lat="${p.lat}" lon="${p.lon}">${p.alt != null ? `<ele>${p.alt.toFixed(1)}</ele>` : ''}<time>${iso(p.t)}</time>${p.vel != null ? `<extensions><speed>${p.vel.toFixed(2)}</speed></extensions>` : ''}</trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="EXPMND Experimentar o Mundo" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(v.nome)}</name><time>${iso(v.inicio)}</time></metadata>
${wpts}
  <trk><name>${esc(v.nome)}</name><trkseg>
${trk}
  </trkseg></trk>
</gpx>`;
}

export async function gerarResumo(v) {
  const r = resumo(v);
  const itens = (await db.porIndice('itens', 'viagem', v.id)).filter((i) => i.existe !== false).sort((a, b) => a.t - b.t);
  const soma = (tipo) => {
    const por = {};
    for (const it of itens.filter((i) => i.tipo === tipo)) por[it.moeda || 'BRL'] = (por[it.moeda || 'BRL'] || 0) + (+it.valor || 0);
    return Object.entries(por).map(([m, val]) => moeda(val, m)).join(' + ') || 'nenhum';
  };
  const litrosAbast = itens.filter((i) => i.tipo === 'abast').reduce((a, i) => a + (+i.litros || 0), 0);
  const linhas = [
    `EXPMND | Experimentar o Mundo`,
    `Rota: ${v.nome}`,
    `Início: ${new Date(v.inicio).toLocaleString('pt-BR')}`,
    `Fim: ${new Date(v.stats.fim).toLocaleString('pt-BR')}`,
    ``,
    `Distância: ${fmt(r.km)} km`,
    `Tempo total: ${hms(r.total)}`,
    `Tempo em movimento: ${hms(r.mov)}`,
    `Velocidade média em movimento: ${r.mediaMov.toFixed(0)} km/h`,
    `Velocidade média geral (com paradas): ${r.mediaGeral.toFixed(0)} km/h`,
    `Velocidade máxima: ${r.max.toFixed(0)} km/h`,
    v.stats.altMin != null ? `Altitude: de ${Math.round(v.stats.altMin)} m a ${Math.round(v.stats.altMax)} m` : null,
    ``,
    `Consumo médio informado: ${v.consumo ? fmt(v.consumo) + ' km/l' : 'não informado'}`,
    v.consumo ? `Combustível estimado no trecho: ${fmt(r.km / v.consumo)} L` : null,
    `Abastecido no trecho: ${fmt(litrosAbast)} L, ${soma('abast')}`,
    `Pedágios: ${soma('pedagio')}`,
    ``,
    `Registros do caminho:`,
    ...itens.map((it) => `- ${new Date(it.t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} ${rotuloItem(it)}${it.comentario ? ` | ${it.comentario}` : ''} (${it.lat.toFixed(5)}, ${it.lon.toFixed(5)})`),
  ].filter((l) => l !== null);
  return linhas.join('\n');
}

export async function compartilhar(arquivos) {
  const files = arquivos.map((a) => new File([a.conteudo], a.nome, { type: a.tipo }));
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
}

export async function exportarViagem(v) {
  const base = nomeArquivo(`${new Date(v.inicio).toISOString().slice(0, 10)}-${v.nome}`);
  await compartilhar([
    { nome: base + '.gpx', conteudo: await gerarGPX(v), tipo: 'application/gpx+xml' },
    { nome: base + '-resumo.txt', conteudo: await gerarResumo(v), tipo: 'text/plain' },
  ]);
}

// ---------- Backup ----------
const blobParaDataURL = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });

export async function backup() {
  const dados = { app: 'expmnd', versao: 1, criado: Date.now() };
  for (const s of ['viagens', 'pontos', 'itens', 'rotas']) dados[s] = await db.all(s);
  dados.fotos = await Promise.all((await db.all('fotos')).map(async (f) => ({ id: f.id, data: await blobParaDataURL(f.blob) })));
  const nome = `expmnd-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  await compartilhar([{ nome, conteudo: JSON.stringify(dados), tipo: 'application/json' }]);
}

export async function restaurar(arquivo) {
  const dados = JSON.parse(await arquivo.text());
  if (dados.app !== 'expmnd') throw new Error('Este arquivo não é um backup do EXPMND.');
  const cont = { viagens: 0, itens: 0, fotos: 0 };
  for (const v of dados.viagens || []) {
    const atual = await db.get('viagens', v.id);
    if (!atual) {
      await db.put('viagens', { ...v, status: v.status === 'finalizada' ? v.status : 'finalizada' });
      for (const p of (dados.pontos || []).filter((p) => p.v === v.id)) { const { k, ...resto } = p; await db.put('pontos', resto); }
      cont.viagens++;
    }
  }
  for (const it of dados.itens || []) {
    const atual = await db.get('itens', it.id);
    if (!atual || (it.editado || it.t) > (atual.editado || atual.t)) { await db.put('itens', it); cont.itens++; }
  }
  for (const r of dados.rotas || []) if (!(await db.get('rotas', r.id))) await db.put('rotas', r);
  for (const f of dados.fotos || []) {
    if (await db.get('fotos', f.id)) continue;
    const blob = await (await fetch(f.data)).blob();
    await db.put('fotos', { id: f.id, blob }); cont.fotos++;
  }
  return cont;
}

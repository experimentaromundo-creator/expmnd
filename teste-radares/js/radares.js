// Radares das bases públicas: aviso à frente, pergunta "tem ou não tem?" ao passar e pontos no mapa.
// A base (dados/radares.json) fica no aparelho e funciona sem internet. A resposta vira um item
// do tipo radar, com existe true ou false, e sincroniza como os outros registros.
import * as db from './db.js';
import * as I from './itens.js';
import { dist } from './gravacao.js';
import { $, folha, aviso, esc } from './ui.js';

const AVISO_M = 600;        // começa a avisar
const PASSOU_M = 50;        // chegou ao ponto: pergunta
const ESQUECE_M = 1500;     // longe o bastante para avisar e perguntar de novo na próxima passagem
const MESMO_M = 150;        // resposta ou marcação a esta distância vale para o radar da base
const APROX_M = 400;         // o mesmo, para ponto calculado pelo quilômetro da estrada (posição aproximada)
const PERGUNTA_MS = 20000;  // a pergunta some sozinha
const CELA = 0.02;          // grade de busca, cerca de 2 km

let base = { gerado: null, lista: [] };
let grade = new Map();
let mapa = null;
export const opcoes = { avisar: true, perguntar: true };

const difAng = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const cela = (lat, lon) => Math.floor(lat / CELA) + ':' + Math.floor(lon / CELA);

export async function carregar(m) {
  mapa = m;
  opcoes.avisar = await db.cfg('radarBaseAvisar', true);
  opcoes.perguntar = await db.cfg('radarBasePerguntar', true);
  const r = await fetch('../dados/radares.json');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  usarBase(await r.json());
  await desenhar();
}

export function usarBase(j) {
  base = {
    gerado: j.gerado,
    lista: j.r.map(([la, lo, v, dir, tipo, f], i) => ({
      id: 'b' + i, lat: la / 1e5, lon: lo / 1e5, limite: v || null, sentido: dir < 0 ? null : dir,
      media: !!(tipo & 1), desativado: !!(tipo & 2), aprox: !!(tipo & 4), fonte: j.fontes[f], daBase: true,
    })),
  };
  grade = new Map();
  for (const b of base.lista) {
    const k = cela(b.lat, b.lon);
    if (!grade.has(k)) grade.set(k, []);
    grade.get(k).push(b);
  }
  // Ponto sem velocidade herda a do ponto vizinho no mesmo lugar (outra fonte do mesmo radar)
  for (const b of base.lista) {
    if (b.limite) continue;
    let d0 = MESMO_M;
    for (const o of basePerto(b)) {
      if (o === b || !o.limite || o.herdado || (o.sentido != null && b.sentido != null && difAng(o.sentido, b.sentido) > 90)) continue;
      const d = dist([o.lon, o.lat], [b.lon, b.lat]);
      if (d < d0) { d0 = d; b.limite = o.limite; b.herdado = true; }
    }
  }
}

function basePerto(pos) {
  const out = [], i = Math.floor(pos.lat / CELA), j = Math.floor(pos.lon / CELA);
  for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) out.push(...(grade.get(`${i + a}:${j + c}`) || []));
  return out;
}

// O que já sabemos deste radar da base: 'tem', 'nao' ou null (a confirmar).
// "Não tem" vale só para o sentido em que foi respondido: na outra pista pode haver um.
function resposta(b, proprios, rumo) {
  const raio = b.aprox ? APROX_M : MESMO_M;
  let nao = false;
  for (const it of proprios) {
    if (Math.abs(it.lat - b.lat) > 0.004 || dist([it.lon, it.lat], [b.lon, b.lat]) > raio) continue;
    if (it.sentido != null && b.sentido != null && difAng(it.sentido, b.sentido) > 90) continue;
    if (it.existe !== false) return 'tem';
    if (rumo == null || it.rumo == null || difAng(it.rumo, rumo) <= 90) nao = true;
  }
  return nao ? 'nao' : null;
}

const andando = (pos) => pos.rumo != null && pos.vel > 3;
// Radar com sentido conhecido só interessa a quem anda nesse sentido
const outroSentido = (r, pos) => r.sentido != null && andando(pos) && difAng(r.sentido, pos.rumo) > 60;

function aFrente(r, pos, d) {
  if (!andando(pos) || d <= 60) return true;
  const ang = (Math.atan2((r.lon - pos.lon) * Math.cos((pos.lat * Math.PI) / 180), r.lat - pos.lat) * 180) / Math.PI;
  return difAng(ang, pos.rumo) <= 50;
}

// ---------- A cada posição do GPS ----------
const avisados = new Map(), perguntados = new Map(); // id -> radar
function esquecerLonge(m, pos) {
  for (const [id, r] of m) if (dist([pos.lon, pos.lat], [r.lon, r.lat]) > ESQUECE_M) m.delete(id);
}

export async function analisar(pos) {
  const proprios = await I.radaresProprios();
  esquecerLonge(avisados, pos); esquecerLonge(perguntados, pos);
  const candidatos = proprios.filter((r) => r.existe !== false);
  const pendentes = [];
  if (opcoes.avisar || opcoes.perguntar) {
    for (const b of basePerto(pos)) {
      const d = dist([pos.lon, pos.lat], [b.lon, b.lat]);
      if (d > AVISO_M || outroSentido(b, pos) || resposta(b, proprios, pos.rumo)) continue;
      pendentes.push({ ...b, d });
      if (opcoes.avisar) candidatos.push(b);
    }
  }
  let radar = null;
  for (const r of candidatos) {
    const d = dist([pos.lon, pos.lat], [r.lon, r.lat]);
    if (d > AVISO_M || outroSentido(r, pos) || !aFrente(r, pos, d)) continue;
    if (!radar || d < radar.d) radar = { ...r, d };
  }
  const novo = !!radar && !avisados.has(radar.id);
  if (radar) avisados.set(radar.id, radar);

  let pergunta = null;
  if (opcoes.perguntar && andando(pos) && pos.prec <= 50) {
    const aqui = pendentes.filter((p) => p.d <= PASSOU_M).sort((a, b) => a.d - b.d)[0];
    // vários pontos da base no mesmo lugar (pistas, fontes diferentes) são uma pergunta só
    if (aqui && ![...perguntados.values()].some((p) => dist([p.lon, p.lat], [aqui.lon, aqui.lat]) <= MESMO_M)) {
      perguntados.set(aqui.id, aqui);
      pergunta = { ...aqui, rumo: Math.round(pos.rumo) };
    }
  }
  return { radar, novo, pergunta };
}

// ---------- Resposta ----------
async function responder(b, existe, limite = b.limite) {
  const it = await I.salvar({
    id: db.novoId('r'), t: Date.now(), lon: b.lon, lat: b.lat, tipo: 'radar', limite: limite ?? null, movel: false,
    comentario: '', existe, base: b.fonte, sentido: b.sentido, rumo: b.rumo ?? null,
  });
  avisados.set(it.id, it); // acabamos de passar por ele: não apita de novo agora
  return it;
}

const VELOCIDADES = [30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
let timer = null;
export function fecharPergunta() { clearTimeout(timer); $('#pergunta-radar').hidden = true; }
function mostrarCartao(html, ms) {
  const el = $('#pergunta-radar');
  el.innerHTML = html;
  el.hidden = false;
  const barra = $('.barra');
  const deitado = matchMedia('(min-width: 900px) and (orientation: landscape)').matches;
  el.style.bottom = deitado ? '14px' : `${barra.offsetHeight + 8}px`;
  clearTimeout(timer);
  timer = setTimeout(fecharPergunta, ms);
  return el;
}

export function perguntar(b) {
  const el = mostrarCartao(`
    <p>📷 Radar${b.limite ? ` de <b>${b.limite} km/h</b>` : ''} ${b.aprox ? 'por aqui' : 'aqui'}?</p>
    <div class="pr-botoes"><button type="button" class="pr-tem" data-a="tem">✓ Tem</button><button type="button" class="pr-nao" data-a="nao">✕ Não tem</button></div>
    ${b.limite ? '<button type="button" class="pr-outra" data-a="outra">Tem, mas a velocidade é outra</button>' : ''}`, PERGUNTA_MS);
  $('[data-a=tem]', el).onclick = () => (b.limite ? anotar(b, true) : escolherVelocidade(b));
  $('[data-a=nao]', el).onclick = () => anotar(b, false);
  const outra = $('[data-a=outra]', el);
  if (outra) outra.onclick = () => escolherVelocidade(b);
}

// O radar já fica salvo antes da escolha: se ninguém tocar na velocidade, a resposta "tem" não se perde
async function escolherVelocidade(b) {
  try {
    const it = await responder(b, true, null);
    const el = mostrarCartao(`<p>Anotado. Qual velocidade?</p>
      <div class="pr-vel">${VELOCIDADES.map((v) => `<button type="button" data-v="${v}">${v}</button>`).join('')}</div>`, PERGUNTA_MS);
    el.querySelectorAll('[data-v]').forEach((bt) => (bt.onclick = async () => {
      const limite = +bt.dataset.v;
      try { await I.salvar({ ...it, limite }); confirmado({ ...it, limite }); } catch (e) { fecharPergunta(); aviso(e.message, 'erro'); }
    }));
  } catch (e) { fecharPergunta(); aviso(e.message, 'erro'); }
}
async function anotar(b, existe) {
  try { confirmado(await responder(b, existe)); } catch (e) { fecharPergunta(); aviso(e.message, 'erro'); }
}
function confirmado(it) {
  const txt = it.existe ? `Anotado: tem radar${it.limite ? ` de ${it.limite} km/h` : ''}` : 'Anotado: não tem radar';
  const el = mostrarCartao(`<div class="pr-ok"><span>${txt}</span><button type="button" data-a="desfazer">Desfazer</button></div>`, 6000);
  $('[data-a=desfazer]', el).onclick = async () => { await I.remover(it.id); fecharPergunta(); aviso('Resposta desfeita'); };
}

// ---------- Mapa ----------
export async function desenhar() {
  if (!mapa || !base.lista.length) return;
  const proprios = await I.radaresProprios();
  const perto = new Set(proprios.flatMap(basePerto)); // só estes podem ter resposta
  const feats = [];
  for (const b of base.lista) {
    const st = perto.has(b) ? resposta(b, proprios, null) : null;
    if (st === 'tem') continue; // já aparece como radar nosso
    feats.push({ type: 'Feature', properties: { id: b.id, lim: b.limite ? String(b.limite) : '?', st: st || 'conf' }, geometry: { type: 'Point', coordinates: [b.lon, b.lat] } });
  }
  const dados = { type: 'FeatureCollection', features: feats };
  const fonte = mapa.getSource('radares-base');
  if (fonte) { fonte.setData(dados); return; }
  mapa.addSource('radares-base', { type: 'geojson', data: dados });
  mapa.addLayer({
    id: 'radares-base', type: 'circle', source: 'radares-base', minzoom: 10,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 13, 9, 16, 14],
      'circle-color': '#fff', 'circle-stroke-width': 2,
      'circle-stroke-color': ['case', ['==', ['get', 'st'], 'nao'], '#9aa5a9', '#e8833a'],
      'circle-opacity': ['case', ['==', ['get', 'st'], 'nao'], 0.5, 1],
    },
  });
  if (mapa.getStyle().glyphs) {
    mapa.addLayer({
      id: 'radares-base-txt', type: 'symbol', source: 'radares-base', minzoom: 13,
      layout: { 'text-field': ['case', ['==', ['get', 'st'], 'nao'], 'x', ['get', 'lim']], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
      paint: { 'text-color': ['case', ['==', ['get', 'st'], 'nao'], '#6b7a80', '#1d2326'] },
    });
  }
  mapa.on('click', 'radares-base', (e) => abrirDaBase(base.lista.find((b) => b.id === e.features[0].properties.id)));
}

async function abrirDaBase(b) {
  const proprios = await I.radaresProprios();
  const negado = resposta(b, proprios, null) === 'nao';
  folha(`Radar${b.limite ? ` ${b.limite} km/h` : ''} ${negado ? '(vocês disseram que não tem)' : 'a confirmar'}`, `
    <p class="dica">Fonte: ${esc(b.fonte.replaceAll('+', ', '))}${b.desativado ? '. Consta como desativado ou com aferição vencida.' : ''}${b.media ? '. Trecho de velocidade média.' : ''}${b.aprox ? '. Posição aproximada, calculada pelo quilômetro da estrada.' : ''}</p>
    <div class="acoes">
      <button type="button" class="btn-principal" data-a="tem">✓ Tem</button>
      ${negado ? '<button type="button" class="btn-secundario" data-a="limpar">Voltar a perguntar</button>' : '<button type="button" class="btn-secundario" data-a="nao">✕ Não tem</button>'}
    </div>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      const limpar = async () => {
        for (const it of proprios) if (it.existe === false && dist([it.lon, it.lat], [b.lon, b.lat]) <= (b.aprox ? APROX_M : MESMO_M)) await I.remover(it.id);
      };
      $('[data-a=tem]', form).onclick = async () => { await limpar(); fechar(); if (b.limite) anotar(b, true); else escolherVelocidade(b); };
      const n = $('[data-a=nao]', form), l = $('[data-a=limpar]', form);
      if (n) n.onclick = () => { fechar(); anotar(b, false); };
      if (l) l.onclick = async () => { await limpar(); fechar(); aviso('O app volta a perguntar neste ponto'); };
    },
  });
}

// ---------- Menu ----------
export async function tela() {
  const proprios = await I.radaresProprios();
  const nao = proprios.filter((r) => r.existe === false).length;
  folha('Radares', `
    <label class="linha"><input type="checkbox" name="avisar" ${opcoes.avisar ? 'checked' : ''}> Avisar dos radares que ainda não confirmamos</label>
    <label class="linha"><input type="checkbox" name="perguntar" ${opcoes.perguntar ? 'checked' : ''}> Perguntar "tem ou não tem?" ao passar</label>
    <p>${base.lista.length.toLocaleString('pt-BR')} pontos na base (Brasil, Argentina, Chile, Paraguai e Uruguai)${base.gerado ? `, de ${base.gerado.split('-').reverse().join('/')}` : ''}. Nossos: ${proprios.length - nao} com radar e ${nao} sem radar.</p>
    <p class="dica">Os radares que vocês marcaram ou confirmaram sempre avisam. A placa da via vale mais que o app. Quem dirige não toca na tela.</p>
    <p class="dica">Brasil: ANTT, DNIT, PRF, Inmetro, DERs, Detrans e prefeituras, reunidos em boa parte pelo projeto Pardal. Argentina: ANSV (CC BY 4.0). Uruguai: MTOP. Todos os países: © colaboradores do OpenStreetMap. Licença da base: ODbL.</p>
    <p class="dica">No Chile e no Paraguai a base é pequena, e radar móvel não aparece em nenhum país. Achou um que faltava? Use o botão Radar.</p>`, {
    semBotao: true,
    aoAbrir: (form) => {
      $('[name=avisar]', form).onchange = (e) => { opcoes.avisar = e.target.checked; db.setCfg('radarBaseAvisar', opcoes.avisar); };
      $('[name=perguntar]', form).onchange = (e) => { opcoes.perguntar = e.target.checked; db.setCfg('radarBasePerguntar', opcoes.perguntar); };
    },
  });
}

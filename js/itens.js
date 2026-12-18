// Radar, PDI, pedágio, abastecimento e paradas: formulários e marcadores no mapa.
import * as db from './db.js';
import { folha, aviso, esc, num, $ } from './ui.js';
import { estado, dist } from './gravacao.js';
import { linkLugarGoogle } from './rota.js';

export const TIPOS = {
  pdi: { rotulo: 'PDI', icone: '📍' },
  radar: { rotulo: 'Radar', icone: '📷' },
  pedagio: { rotulo: 'Pedágio', icone: '🎫' },
  abast: { rotulo: 'Abastecimento', icone: '⛽' },
  parada: { rotulo: 'Parada', icone: '⏸️' },
};
export const CATEGORIAS = [
  ['posto', '⛽', 'Posto de confiança'], ['restaurante', '🍽️', 'Restaurante'], ['hospedagem', '🛏️', 'Hospedagem'],
  ['camping', '⛺', 'Camping'], ['pernoite', '🚙', 'Pernoite livre'], ['mirante', '📸', 'Mirante / foto'],
  ['agua', '💧', 'Água potável'], ['banheiro', '🚻', 'Banheiro'], ['mecanica', '🔧', 'Mecânica / borracharia'],
  ['estacionamento', '🅿️', 'Estacionamento'], ['mercado', '🛒', 'Mercado'], ['aduana', '🛂', 'Aduana / fronteira'], ['atencao', '⚠️', 'Atenção / perigo'],
  ['atracao', '⭐', 'Atração'], ['outro', '📌', 'Outro'],
];
const cat = (id) => CATEGORIAS.find((c) => c[0] === id) || CATEGORIAS[CATEGORIAS.length - 1];
export const MOEDAS = ['BRL', 'ARS', 'CLP', 'UYU', 'PYG', 'USD'];

export function iconeItem(it) {
  if (it.tipo === 'pdi') return cat(it.categoria)[1];
  return TIPOS[it.tipo].icone;
}

let mapa, marcadores = new Map(), aoMudar = () => {};
export function ligarMapa(m, callback) { mapa = m; aoMudar = callback || aoMudar; }

function local(lonlat) {
  if (lonlat) return lonlat;
  if (!estado.pos) throw new Error('Ainda sem sinal de GPS. Toque e segure no mapa para marcar o lugar.');
  return { lon: estado.pos.lon, lat: estado.pos.lat };
}

async function salvar(it) {
  it.viagem = it.viagem ?? estado.viagem?.id ?? null;
  it.editado = Date.now();
  await db.put('itens', it);
  desenharItem(it);
  aoMudar();
  return it;
}

const opcoesMoeda = async () => {
  const atual = await db.cfg('moeda', 'BRL');
  return MOEDAS.map((m) => `<option ${m === atual ? 'selected' : ''}>${m}</option>`).join('');
};
const coordTxt = (p) => `<p class="dica">📍 ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</p>`;

// ---------- Radar ----------
export function formRadar(lonlat, existente) {
  const p = existente || local(lonlat);
  const limites = [30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
  folha(existente ? 'Editar radar' : 'Marcar radar', `
    ${coordTxt(p)}
    <label>Velocidade do radar (km/h)</label>
    <div class="chips">${limites.map((l) => `<label class="chip"><input type="radio" name="limite" value="${l}" ${(existente?.limite ?? 80) === l ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label>Outra velocidade <input name="outro" inputmode="numeric" placeholder="ex.: 45"></label>
    <label class="linha"><input type="checkbox" name="movel" ${existente?.movel ? 'checked' : ''}> Radar móvel / fiscalização</label>
    <label>Comentário <textarea name="comentario" rows="2">${esc(existente?.comentario || '')}</textarea></label>`, {
    aoEnviar: async (fd) => {
      const limite = num(fd.get('outro')) || +fd.get('limite');
      await salvar({ ...(existente || { id: db.novoId('r'), t: Date.now(), lon: p.lon, lat: p.lat }), tipo: 'radar', limite, movel: !!fd.get('movel'), comentario: fd.get('comentario') });
      aviso(`Radar de ${limite} km/h salvo`);
    },
  });
}

// ---------- PDI ----------
export async function formPDI(lonlat, existente, categoriaInicial) {
  const p = existente || local(lonlat);
  const c0 = existente?.categoria || categoriaInicial || 'posto';
  folha(existente ? 'Editar PDI' : 'Novo PDI', `
    ${coordTxt(p)}
    <label>Tipo</label>
    <div class="chips">${CATEGORIAS.map(([id, ic, nome]) => `<label class="chip"><input type="radio" name="categoria" value="${id}" ${id === c0 ? 'checked' : ''}><span>${ic} ${nome}</span></label>`).join('')}</div>
    <label>Nome <input name="nome" value="${esc(existente?.nome || '')}" placeholder="ex.: Posto YPF da entrada"></label>
    <label>Nosso comentário <textarea name="comentario" rows="3" placeholder="O que vale saber? Preço, banheiro, wi-fi, segurança, atendimento...">${esc(existente?.comentario || '')}</textarea></label>
    <label>Nota</label>
    <div class="chips">${[1, 2, 3, 4, 5].map((n) => `<label class="chip"><input type="radio" name="nota" value="${n}" ${(existente?.nota ?? 0) === n ? 'checked' : ''}><span>${'★'.repeat(n)}</span></label>`).join('')}</div>
    <label>Fotos <span class="dica">(banheiro, fachada, vaga, cardápio... pode tirar várias)</span></label>
    <div class="fotos-form"></div>
    <div class="acoes">
      <label class="btn-secundario arquivo">📷 Tirar foto<input type="file" accept="image/*" capture="environment" hidden data-f="cam"></label>
      <label class="btn-secundario arquivo">🖼️ Da galeria<input type="file" accept="image/*" multiple hidden data-f="gal"></label>
    </div>`, {
    aoAbrir: (form) => montarFotos(form, existente),
    aoEnviar: async (fd) => {
      const it = { ...(existente || { id: db.novoId('p'), t: Date.now(), lon: p.lon, lat: p.lat }), tipo: 'pdi', categoria: fd.get('categoria'), nome: fd.get('nome'), comentario: fd.get('comentario'), nota: +fd.get('nota') || null };
      it.fotos = await gravarFotos(fotosDoForm);
      delete it.foto;
      await salvar(it);
      aviso('PDI salvo');
    },
  });
}

// ---------- Fotos do PDI (várias) ----------
export const fotosDe = (it) => it.fotos || (it.foto ? [it.foto] : []);
let fotosDoForm = [];   // [{id} já salvas | {arquivo} novas]
async function montarFotos(form, existente) {
  fotosDoForm = fotosDe(existente || {}).map((id) => ({ id }));
  const caixa = $('.fotos-form', form);
  const desenhar = async () => {
    const htmls = [];
    for (const [i, f] of fotosDoForm.entries()) {
      let url = '';
      if (f.arquivo) url = URL.createObjectURL(f.arquivo);
      else { const r = await db.get('fotos', f.id); if (r) url = URL.createObjectURL(r.blob); }
      htmls.push(`<div class="mini-foto"><img src="${url}" alt=""><button type="button" data-rm="${i}">✕</button></div>`);
    }
    caixa.innerHTML = htmls.join('');
    caixa.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { fotosDoForm.splice(+b.dataset.rm, 1); desenhar(); }));
  };
  form.querySelectorAll('[data-f]').forEach((inp) => (inp.onchange = () => {
    for (const a of inp.files) fotosDoForm.push({ arquivo: a });
    inp.value = '';
    desenhar();
  }));
  desenhar();
}
async function gravarFotos(lista) {
  const ids = [];
  for (const f of lista) ids.push(f.id || (await salvarFoto(f.arquivo)));
  return ids;
}

async function salvarFoto(arquivo) {
  // reduz para no máximo 1600 px, para não lotar o aparelho
  const bmp = await createImageBitmap(arquivo);
  const esc2 = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * esc2); c.height = Math.round(bmp.height * esc2);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  const id = db.novoId('f');
  await db.put('fotos', { id, blob });
  return id;
}

// ---------- Pedágio ----------
export async function formPedagio(lonlat, existente) {
  const p = existente || local(lonlat);
  folha(existente ? 'Editar pedágio' : 'Pedágio', `
    ${coordTxt(p)}
    <div class="duas"><label>Valor <input name="valor" inputmode="decimal" required value="${existente?.valor ?? ''}" placeholder="0,00"></label>
    <label>Moeda <select name="moeda">${await opcoesMoeda()}</select></label></div>
    <label>Nome da praça <input name="nome" value="${esc(existente?.nome || '')}"></label>
    <label>Pagamento</label>
    <div class="chips">${['Dinheiro', 'Cartão', 'Tag', 'Pix', 'Grátis'].map((m) => `<label class="chip"><input type="radio" name="pagamento" value="${m}" ${existente?.pagamento === m ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div>
    <label>Comentário <textarea name="comentario" rows="2">${esc(existente?.comentario || '')}</textarea></label>`, {
    aoEnviar: async (fd) => {
      const valor = num(fd.get('valor'));
      if (valor == null) throw new Error('Informe o valor do pedágio.');
      await db.setCfg('moeda', fd.get('moeda'));
      await salvar({ ...(existente || { id: db.novoId('t'), t: Date.now(), lon: p.lon, lat: p.lat }), tipo: 'pedagio', valor, moeda: fd.get('moeda'), nome: fd.get('nome'), pagamento: fd.get('pagamento'), comentario: fd.get('comentario') });
      aviso('Pedágio salvo');
    },
  });
}

// ---------- Abastecimento ----------
export async function formAbastecimento(lonlat, existente) {
  const p = existente || local(lonlat);
  const postoPerto = (await db.all('itens')).find((i) => i.tipo === 'pdi' && i.categoria === 'posto' && dist([i.lon, i.lat], [p.lon, p.lat]) < 150);
  folha(existente ? 'Editar abastecimento' : 'Abastecimento', `
    ${coordTxt(p)}
    <div class="duas"><label>Litros <input name="litros" inputmode="decimal" required value="${existente?.litros ?? ''}"></label>
    <label>Valor total <input name="valor" inputmode="decimal" required value="${existente?.valor ?? ''}"></label></div>
    <div class="duas"><label>Moeda <select name="moeda">${await opcoesMoeda()}</select></label>
    <label>Hodômetro (km) <input name="km" inputmode="numeric" value="${existente?.km ?? ''}"></label></div>
    <label>Média do painel agora (km/l) <input name="mediaPainel" inputmode="decimal" value="${existente?.mediaPainel ?? ''}" placeholder="ex.: 10,4"></label>
    <label>Combustível</label>
    <div class="chips">${['Gasolina', 'Gasolina aditivada', 'Etanol', 'Nafta Súper', 'Nafta Premium', 'Bencina 93', 'Bencina 95', 'Bencina 97'].map((c) => `<label class="chip"><input type="radio" name="combustivel" value="${c}" ${existente?.combustivel === c ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div>
    <label class="linha"><input type="checkbox" name="cheio" ${existente?.cheio !== false ? 'checked' : ''}> Tanque cheio</label>
    <label>Posto <input name="posto" value="${esc(existente?.posto || postoPerto?.nome || '')}" placeholder="ex.: YPF Ruta 40"></label>
    ${postoPerto ? `<p class="dica">Posto de confiança já marcado aqui: ${esc(postoPerto.nome || 'sem nome')}</p>` : `<label class="linha destaque"><input type="checkbox" name="confianca"> ⛽ Virar PDI "Posto de confiança"</label>`}
    <label>Comentário <textarea name="comentario" rows="2" placeholder="banheiro, café, calibrador, aceita cartão...">${esc(existente?.comentario || '')}</textarea></label>`, {
    aoEnviar: async (fd) => {
      const litros = num(fd.get('litros')), valor = num(fd.get('valor'));
      if (!litros || valor == null) throw new Error('Informe litros e valor.');
      await db.setCfg('moeda', fd.get('moeda'));
      const it = await salvar({ ...(existente || { id: db.novoId('a'), t: Date.now(), lon: p.lon, lat: p.lat }), tipo: 'abast', litros, valor, moeda: fd.get('moeda'), km: num(fd.get('km')), mediaPainel: num(fd.get('mediaPainel')), combustivel: fd.get('combustivel'), cheio: !!fd.get('cheio'), posto: fd.get('posto'), comentario: fd.get('comentario'), postoPdi: postoPerto?.id || existente?.postoPdi || null });
      if (fd.get('confianca')) {
        const pdi = await salvar({ id: db.novoId('p'), t: Date.now(), lon: p.lon, lat: p.lat, tipo: 'pdi', categoria: 'posto', nome: fd.get('posto'), comentario: fd.get('comentario'), nota: null });
        it.postoPdi = pdi.id; await db.put('itens', it);
      }
      const preco = valor / litros;
      aviso(`Abastecimento salvo (${preco.toFixed(2).replace('.', ',')} ${fd.get('moeda')}/L)`);
    },
  });
}

// ---------- Paradas percebidas ----------
const MOTIVOS = [
  ['abast', '⛽', 'Abastecer'], ['comer', '🍽️', 'Comer'], ['dormir', '🛏️', 'Dormir'], ['acampar', '⛺', 'Acampar'],
  ['mirante', '📸', 'Paisagem / foto'], ['banheiro', '🚻', 'Banheiro / descanso'], ['aduana', '🛂', 'Aduana / fronteira'],
  ['fiscal', '🚓', 'Fiscalização'], ['obra', '🚧', 'Obra / trânsito'], ['pedagio', '🎫', 'Pedágio'],
  ['carro', '🔧', 'Problema no carro'], ['outro', '💬', 'Outro'],
];
export function perguntarParada(p) {
  folha('Paramos. Por quê?', `
    <p class="dica">Vocês estão parados aqui há alguns minutos. Um toque já registra, e se o lugar valer a pena vira PDI.</p>
    <div class="grade-motivos">${MOTIVOS.map(([id, ic, nome]) => `<button type="button" class="motivo" data-m="${id}"><span>${ic}</span>${nome}</button>`).join('')}</div>
    <button type="button" class="btn-secundario" data-m="ignorar">Agora não</button>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      form.querySelectorAll('[data-m]').forEach((b) => (b.onclick = async () => {
        const m = b.dataset.m;
        fechar();
        if (m === 'ignorar') return;
        const nome = MOTIVOS.find((x) => x[0] === m)[2];
        const lonlat = { lon: p.lon, lat: p.lat };
        await salvar({ id: db.novoId('s'), t: p.desde, lon: p.lon, lat: p.lat, tipo: 'parada', motivo: nome, minutos: Math.round((Date.now() - p.desde) / 60000) });
        if (m === 'abast') formAbastecimento(lonlat);
        else if (m === 'pedagio') formPedagio(lonlat);
        else if (m === 'comer') formPDI(lonlat, null, 'restaurante');
        else if (m === 'dormir') formPDI(lonlat, null, 'hospedagem');
        else if (m === 'acampar') formPDI(lonlat, null, 'camping');
        else if (m === 'mirante') formPDI(lonlat, null, 'mirante');
        else if (m === 'aduana') formPDI(lonlat, null, 'aduana');
        else if (m === 'carro') formPDI(lonlat, null, 'mecanica');
        else if (m === 'banheiro') formPDI(lonlat, null, 'banheiro');
        else if (m === 'fiscal') formRadar(lonlat);
        else aviso(`Parada registrada: ${nome}`);
      }));
    },
  });
}

// ---------- Marcadores ----------
export async function desenharTodos() {
  for (const m of marcadores.values()) m.remove();
  marcadores.clear();
  const mostrarParadas = await db.cfg('mostrarParadas', false);
  for (const it of await db.all('itens')) if (it.tipo !== 'parada' || mostrarParadas) desenharItem(it);
}

export function desenharItem(it) {
  if (!mapa) return;
  marcadores.get(it.id)?.remove();
  const el = document.createElement('button');
  el.className = 'marcador m-' + it.tipo;
  el.textContent = iconeItem(it);
  if (it.tipo === 'radar') el.dataset.lim = it.limite;
  el.onclick = (e) => { e.stopPropagation(); abrirItem(it.id); };
  const mk = new maplibregl.Marker({ element: el }).setLngLat([it.lon, it.lat]).addTo(mapa);
  marcadores.set(it.id, mk);
}

export async function abrirItem(id) {
  const it = await db.get('itens', id);
  if (!it) return;
  const { rotuloItem, moeda } = await import('./exportar.js');
  let foto = '';
  for (const id of fotosDe(it)) {
    const f = await db.get('fotos', id);
    if (f) foto += `<img class="foto" src="${URL.createObjectURL(f.blob)}" alt="">`;
  }
  if (fotosDe(it).length > 1) foto = `<div class="galeria">${foto}</div>`;
  const extra = [];
  if (it.tipo === 'pdi' && it.nota) extra.push('★'.repeat(it.nota));
  if (it.tipo === 'abast') extra.push(`${it.combustivel || ''} ${it.km ? '| ' + it.km + ' km' : ''} ${it.mediaPainel ? '| painel ' + String(it.mediaPainel).replace('.', ',') + ' km/l' : ''} ${it.posto ? '| ' + esc(it.posto) : ''} | ${moeda(it.valor / it.litros, it.moeda)}/L`);
  if (it.tipo === 'pedagio' && it.pagamento) extra.push(esc(it.pagamento));
  folha(rotuloItem(it), `
    ${foto}
    <p class="dica">${new Date(it.t).toLocaleString('pt-BR')} · ${it.lat.toFixed(5)}, ${it.lon.toFixed(5)}</p>
    ${extra.map((x) => `<p>${x}</p>`).join('')}
    ${it.comentario ? `<p class="comentario">${esc(it.comentario)}</p>` : ''}
    <div class="acoes">
      <a class="btn-secundario" href="${linkLugarGoogle(it.lat, it.lon)}" target="_blank" rel="noopener">Abrir no Google Maps</a>
      ${it.tipo !== 'parada' ? '<button type="button" class="btn-secundario" data-a="editar">Editar</button>' : ''}
      <button type="button" class="btn-perigo" data-a="apagar">Apagar</button>
    </div>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      const ed = $('[data-a=editar]', form);
      if (ed) ed.onclick = () => {
        fechar();
        ({ radar: formRadar, pdi: formPDI, pedagio: formPedagio, abast: formAbastecimento })[it.tipo](null, it);
      };
      $('[data-a=apagar]', form).onclick = async (e) => {
        if (e.target.dataset.ok !== '1') { e.target.dataset.ok = '1'; e.target.textContent = 'Toque de novo para apagar'; return; }
        await db.del('itens', it.id);
        for (const id of fotosDe(it)) await db.del('fotos', id);
        marcadores.get(it.id)?.remove(); marcadores.delete(it.id);
        aoMudar(); fechar(); aviso('Apagado');
      };
    },
  });
}

// ---------- Alerta de radar ----------
const avisados = new Map();
let radaresCache = [], cacheEm = 0;
export async function radarProximo(pos) {
  if (Date.now() - cacheEm > 15000) { radaresCache = (await db.all('itens')).filter((i) => i.tipo === 'radar'); cacheEm = Date.now(); }
  let melhor = null;
  for (const r of radaresCache) {
    const d = dist([pos.lon, pos.lat], [r.lon, r.lat]);
    if (d > 600) { if (d > 1500) avisados.delete(r.id); continue; }
    // só avisa radar à frente (rumo do carro), quando o GPS informa o rumo
    if (pos.rumo != null && pos.vel > 3 && d > 60) {
      const ang = (Math.atan2((r.lon - pos.lon) * Math.cos((pos.lat * Math.PI) / 180), r.lat - pos.lat) * 180) / Math.PI;
      const dif = Math.abs((((ang - pos.rumo) % 360) + 540) % 360 - 180);
      if (dif > 50) continue;
    }
    if (!melhor || d < melhor.d) melhor = { ...r, d };
  }
  if (!melhor) return null;
  const novo = !avisados.has(melhor.id);
  avisados.set(melhor.id, true);
  return { radar: melhor, novo };
}
export function invalidarRadares() { cacheEm = 0; }

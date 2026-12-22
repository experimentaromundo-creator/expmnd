// Área Agência: fichas, gravação, PDIs planejados e reuniões. Só consulta.
// Não grava em viagens, pontos, itens nem fotos: as marcações ficam em um lugar próprio do aparelho.
import * as M from './mapa.js';
import * as db from './db.js';
import { CATEGORIAS } from './itens.js';
import { linkLugarGoogle } from './rota.js';
import { aviso, esc } from './ui.js';
import * as C from './conteudo.js';

const CHAVE = 'expmnd-agencia-marcas';
const NOMES = { pronta: 'Pronta', fazer: 'A fazer', passou: 'Já passou' };
let dados = null, el = null, pilha = [], aoAbrirMapa = () => {}, aoFechar = () => {}, aoAbrir = () => {};
let marcadores = [], filtro = 'todos', destinoMapa = null, pdiAberto = null, passadosAbertos = false;

// aoAbrir: pede as novidades. abrirMapa e aoFechar: soltam e devolvem o mapa que acompanha o carro.
export function iniciar(opcoes = {}) {
  aoAbrirMapa = opcoes.abrirMapa || aoAbrirMapa;
  aoFechar = opcoes.aoFechar || aoFechar;
  aoAbrir = opcoes.aoAbrir || aoAbrir;
  el = document.createElement('section');
  el.id = 'agencia'; el.hidden = true; el.setAttribute('aria-label', 'Agência');
  document.body.appendChild(el);
  el.addEventListener('click', clicar);
  el.addEventListener('change', marcar);
  // botão "voltar" do Android e gesto de voltar do iPhone
  window.addEventListener('popstate', () => { if (pilha.length) { pilha.pop(); pilha.length ? desenhar() : esconder(); } });
}

export async function abrir() {
  try { dados = await C.ler(); } catch { return aviso('Não consegui abrir o conteúdo da Agência neste aparelho.', 'erro'); }
  if (!pilha.length) ir({ tela: 'inicio' });
  aoAbrir();
}
// Chegou conteúdo novo: redesenha a tela aberta sem perder o lugar
export async function atualizar() {
  if (!pilha.length) return;
  const novos = await C.ler();
  if (!pilha.length) return;
  dados = novos;
  const passo = pilha[pilha.length - 1];
  passo.rolagem = el.querySelector('.ag-corpo')?.scrollTop || 0;
  desenhar();
}

function ir(passo) {
  if (pilha.length) pilha[pilha.length - 1].rolagem = el.querySelector('.ag-corpo')?.scrollTop || 0;
  pilha.push(passo);
  history.pushState({ agencia: pilha.length }, '');
  desenhar();
}
function trocar(passo) { pilha[pilha.length - 1] = passo; desenhar(); }
function fecharTudo() { const n = pilha.length; pilha = []; esconder(); if (n) history.go(-n); }
function esconder() { el.hidden = true; limparMapa(); aoFechar(); }

// ---------- Marcações (caixas de gravação) ----------
function marcas() { try { return JSON.parse(localStorage.getItem(CHAVE)) || {}; } catch { return {}; } }
function marcar(e) {
  const c = e.target.closest('[data-marca]');
  if (!c) return;
  const m = marcas();
  if (c.checked) m[c.dataset.marca] = 1; else delete m[c.dataset.marca];
  try { localStorage.setItem(CHAVE, JSON.stringify(m)); } catch { aviso('Não consegui guardar a marcação neste aparelho.', 'erro'); }
  const cont = el.querySelector(`[data-conta="${c.dataset.grupo}"]`);
  if (cont) cont.textContent = contagem(c.dataset.grupo);
}
function contagem(grupo) {
  const caixas = [...el.querySelectorAll(`[data-grupo="${grupo}"]`)];
  return `${caixas.filter((c) => c.checked).length} de ${caixas.length}`;
}
function caixas(grupo, itens) {
  const m = marcas();
  // a marca acompanha o texto do plano: mudar a ordem da lista não troca o que já foi gravado
  return itens.map((t) => `<label class="ag-caixa"><input type="checkbox" data-grupo="${esc(grupo)}" data-marca="${esc(grupo)}:${esc(t)}" ${m[`${grupo}:${t}`] ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('');
}

// ---------- Pedaços de tela ----------
const topo = (voltar, titulo, sub = '') => `
  <header class="ag-topo">
    <div class="ag-nav"><button type="button" data-ir="voltar">‹ ${voltar}</button><button type="button" data-ir="mapa">Mapa</button></div>
    <h1>${esc(titulo)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}
  </header>`;
const lista = (itens) => `<ul>${itens.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
const bloco = (titulo, itens, extra = '') => (itens?.length ? `<section><h2>${titulo}</h2>${lista(itens)}${extra}</section>` : '');
const etiqueta = (s) => `<span class="ag-tag ${s}">${NOMES[s]}</span>`;
const destino = (id) => dados.destinos.find((d) => d.id === id);
const resumoDestino = (d) => [d.quando, d.km ? `${num(d.km)} km` : '', d.tempo ? `cerca de ${d.tempo}` : ''].filter(Boolean).join(', ');
const num = (n) => Number(n).toLocaleString('pt-BR');
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// o próximo é o primeiro com data que ainda não venceu; sem nenhum, o primeiro com data a confirmar
const proximo = () => {
  const faltam = dados.destinos.filter((d) => d.situacao !== 'passou');
  return faltam.find((d) => d.fim && d.fim >= hoje()) || faltam.find((d) => !d.fim);
};
const vazio = (t) => `<p class="ag-vazio">${t}</p>`;
const salvo = () => (dados.baixadoEm ? `Salvo neste aparelho. Última conferência em ${new Date(dados.baixadoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.` : '');
const linhaDestino = (d) => `<button type="button" class="ag-linha" data-destino="${esc(d.id)}"><span><b>${esc(d.nome)}</b><small>${esc(d.quando)}</small>${d.situacao === 'fazer' ? `<small>${esc(d.trecho)}</small>` : ''}</span>${etiqueta(d.situacao)}</button>`;

const TELAS = {
  inicio() {
    const d = proximo();
    return topo('Menu', 'Agência', dados.expedicao) + `<main class="ag-corpo">
      ${d ? `<section class="ag-cartao"><div class="ag-entre"><b class="ag-rotulo">Próximo destino</b><small>${esc(d.quando)}</small></div>
        <div><h2 class="grande">${esc(d.nome)}</h2><small>${esc(d.trecho)}</small></div>
        ${d.km || d.tempo ? `<div class="ag-numeros">${d.km ? `<b>${num(d.km)} km</b>` : ''}${d.tempo ? `<span>cerca de <b>${esc(d.tempo)}</b></span>` : ''}</div>` : ''}
        <button type="button" class="ag-principal" data-destino="${esc(d.id)}">Abrir a ficha</button></section>` : ''}
      ${dados.vazio ? vazio('<b>O conteúdo ainda não chegou neste aparelho.</b><br>Entre na sua conta em Menu, Sincronia iPhone e iPad, com internet. Depois ele abre sem sinal.') : ''}
      <section><h2>Pastas</h2><div class="ag-pastas">
        <button type="button" data-ir="destinos"><i>🗂️</i><b>Destinos</b><small>Ficha e gravação de cada lugar</small></button>
        <button type="button" data-ir="pdis"><i>📍</i><b>PDIs</b><small>Planejados e já visitados</small></button>
        <button type="button" data-ir="reunioes"><i>🎙️</i><b>Reuniões</b><small>Resumos e decisões</small></button>
        <button type="button" data-ir="tarefas"><i>✅</i><b>Tarefas</b><small>Abre a planilha Fila EXPMND</small></button>
      </div></section>
      <p class="ag-rodape">${salvo()}</p></main>`;
  },

  destinos() {
    const passados = dados.destinos.filter((d) => d.situacao === 'passou');
    const etapas = [...new Set(dados.destinos.filter((d) => d.situacao !== 'passou').map((d) => d.etapa))];
    return topo('Agência', 'Destinos') + `<main class="ag-corpo">${dados.destinos.length ? '' : vazio('Nenhum destino por aqui ainda.')}
      ${passados.length ? `<section class="junto"><button type="button" class="ag-linha" data-ir="passados" aria-expanded="${passadosAbertos}"><span><b>Já passaram</b><small>${passados.length} ${passados.length === 1 ? 'ficha' : 'fichas'}</small></span><i>${passadosAbertos ? '⌄' : '›'}</i></button>
        ${passadosAbertos ? passados.map(linhaDestino).join('') : ''}</section>` : ''}
      ${etapas.map((e) => `<section class="junto"><h2>${esc(e)}</h2>${dados.destinos.filter((d) => d.etapa === e && d.situacao !== 'passou').map(linhaDestino).join('')}</section>`).join('')}</main>`;
  },

  destino({ id, aba }) {
    const d = destino(id);
    if (!d) return topo('Destinos', 'Destino') + `<main class="ag-corpo">${vazio('Este destino saiu do roteiro.')}</main>`;
    const abas = `<nav class="ag-abas">${[['ficha', 'Ficha'], ['gravacao', 'Gravação'], ['pdis', 'PDIs']].map(([k, n]) => `<button type="button" data-aba="${k}" aria-current="${k === aba}">${n}</button>`).join('')}</nav>`;
    const cab = topo('Destinos', d.nome, resumoDestino(d)) + abas;
    if (aba === 'pdis') {
      const ps = dados.pdis.filter((p) => p.destino === id);
      return cab + `<main class="ag-corpo">${ps.length ? `<section class="junto">${ps.map((p) => `<button type="button" class="ag-linha" data-pdi="${esc(p.id)}"><span><b>${icone(p)} ${esc(p.nome)}</b><small>${esc(p.gravar)}</small></span><i>›</i></button>`).join('')}</section>
        <button type="button" class="ag-secundario" data-ir="pdis-destino">Ver todos no mapa</button>` : '<p class="ag-vazio">Nenhum PDI planejado para este destino ainda.</p>'}</main>`;
    }
    const roteiro = aba === 'ficha' ? bloco('Roteiro', d.dias, '<small>Os km e as horas são estimativas. Confira no Google Maps antes de sair.</small>') : '';
    if (d.situacao === 'fazer') return cab + `<main class="ag-corpo">${vazio('<b>Esta ficha ainda não está pronta.</b><br>Ela aparece aqui depois que o destino for tratado com vocês e aprovado.')}${roteiro}</main>`;
    if (aba === 'gravacao') {
      return cab + `<main class="ag-corpo">
        <section class="ag-cartao"><b class="ag-rotulo">Abertura: caçar este momento</b><p>${esc(d.abertura)}</p>${d.frase ? `<b class="ag-rotulo">Frase, só se for verdade na hora</b><p>“${esc(d.frase)}”</p>` : ''}</section>
        <section class="junto"><div class="ag-entre"><h2>Gravar</h2><small data-conta="${esc(id)}:gravar"></small></div>${caixas(id + ':gravar', d.gravar)}</section>
        <details class="ag-pacote"><summary><span><b>Pacote mínimo do lugar</b><small>${dados.pacote.length} planos, iguais em todo destino</small></span><small data-conta="${esc(id)}:pacote"></small></summary><div class="junto">${caixas(id + ':pacote', dados.pacote)}</div></details>
        <section><h2>Reel do lugar</h2><div class="ag-reel"><b class="ag-rotulo">Gancho</b><p class="gancho">“${esc(d.reel.gancho)}”</p><p>${esc(d.reel.ideia)}</p></div></section>
        ${d.recordacao ? `<section><h2>Recordação (5 a 15 s)</h2><p>${esc(d.recordacao)}</p></section>` : ''}</main>`;
    }
    return cab + `<main class="ag-corpo">
      <section class="ag-cartao"><b class="ag-rotulo">A pergunta deste lugar</b><p class="pergunta">${esc(d.pergunta)}</p></section>
      ${d.confirmar?.length ? `<section class="ag-alerta"><h2>⚠️ Confirmar antes</h2>${lista(d.confirmar)}</section>` : ''}
      ${roteiro}${bloco(d.fonte ? 'Falar (fatos conferidos)' : 'Falar', d.falar, d.fonte ? `<small>Fonte: ${esc(d.fonte)}.</small>` : '')}
      ${bloco('Viver', d.viver)}${bloco('Evitar', d.evitar)}
      ${d.saida ? `<section class="ag-saida"><b>Frase de saída</b><p>“${esc(d.saida)}”</p></section>` : ''}</main>`;
  },

  pdis() {
    const p = dados.pdis.find((x) => x.id === pdiAberto);
    const planejados = dados.pdis.some((x) => !destinoMapa || x.destino === destinoMapa);
    const chip = (k, n) => `<button type="button" data-filtro="${k}" aria-pressed="${filtro === k}">${n}</button>`;
    return topo(destinoMapa ? 'Destino' : 'Agência', 'PDIs', destinoMapa ? destino(destinoMapa)?.nome : '') + `
      <div class="ag-chips">${chip('todos', 'Todos')}${chip('planejados', 'Planejados')}${chip('visitados', 'Visitados')}</div>
      <section class="ag-folha">${p && filtro !== 'visitados' ? `
        <div class="ag-entre"><div><h2 class="medio">${esc(p.nome)}</h2><small>${icone(p)} ${esc([CATEGORIAS.find((c) => c[0] === p.categoria)?.[2], p.quando].filter(Boolean).join(', '))}</small></div><span class="ag-tag fazer">Planejado</span></div>
        <div class="ag-cartao"><div><b class="ag-rotulo">O que gravar</b><p>${esc(p.gravar)}</p></div>${p.reel ? `<div><b class="ag-rotulo">Reel previsto</b><p>“${esc(p.reel)}”</p></div>` : ''}</div>
        <div class="ag-dois"><button type="button" class="ag-principal" data-gravacao="${esc(p.destino)}">Abrir gravação</button><a class="ag-secundario" href="${linkLugarGoogle(p.lat, p.lon)}" target="_blank" rel="noopener">Google Maps</a></div>`
        : `<p>${filtro === 'visitados' ? 'Toque em um lugar para abrir. São os mesmos de “Nossos lugares”, sem cópia.' : planejados ? 'Toque em um lugar do mapa. Tracejado é planejado, escuro é visitado.' : 'Nenhum PDI planejado ainda. Os visitados continuam em “Visitados”.'}</p>`}</section>`;
  },

  reunioes() {
    return topo('Agência', 'Reuniões') + `<main class="ag-corpo">
      <section class="junto"><h2>Resumos</h2>${dados.reunioes.length ? '' : vazio('O resumo da primeira reunião aparece aqui.')}${dados.reunioes.map((r) => `<button type="button" class="ag-linha" data-reuniao="${esc(r.id)}"><span><b>${esc(r.titulo)}</b><small>${r.decidido.length} ${r.decidido.length === 1 ? 'decisão' : 'decisões'}</small></span><i>›</i></button>`).join('')}</section>
      <section class="junto"><h2>Decisões</h2>${dados.decisoes.length ? '' : vazio('Nenhuma decisão por aqui ainda.')}${dados.decisoes.map((d) => `<div class="ag-linha"><span>${esc(d.texto)}<small>${esc(d.quando)}</small></span></div>`).join('')}</section></main>`;
  },

  reuniao({ id }) {
    const r = dados.reunioes.find((x) => x.id === id);
    if (!r) return topo('Reuniões', 'Reunião') + `<main class="ag-corpo">${vazio('Este resumo não está mais disponível.')}</main>`;
    return topo('Reuniões', r.titulo) + `<main class="ag-corpo">
      <section class="ag-cartao"><b class="ag-rotulo">Resultado da semana</b><p>${esc(r.resultado)}</p></section>
      ${bloco('O que ficou decidido', r.decidido)}${bloco('Plano da semana', r.plano)}</main>`;
  },
};
const icone = (p) => CATEGORIAS.find((c) => c[0] === p.categoria)?.[1] || '📌';

function desenhar() {
  const passo = pilha[pilha.length - 1];
  const noMapa = passo.tela === 'pdis';
  el.className = noMapa ? 'no-mapa' : '';
  el.innerHTML = TELAS[passo.tela](passo);
  el.hidden = false;
  el.querySelectorAll('[data-conta]').forEach((c) => (c.textContent = contagem(c.dataset.conta)));
  const corpo = el.querySelector('.ag-corpo');
  if (corpo) corpo.scrollTop = passo.rolagem || 0;
  if (noMapa) mostrarMapa(passo); else limparMapa();
}

// ---------- PDIs no mapa ----------
async function mostrarMapa(passo) {
  document.body.classList.add('agencia-mapa');
  document.body.dataset.agFiltro = filtro;
  for (const m of marcadores) m.remove();
  marcadores = [];
  const ps = filtro === 'visitados' ? [] : dados.pdis.filter((p) => !destinoMapa || p.destino === destinoMapa);
  for (const p of ps) {
    const b = document.createElement('button');
    b.className = 'ag-pino' + (p.id === pdiAberto ? ' aberto' : '');
    b.textContent = icone(p); b.setAttribute('aria-label', p.nome);
    b.onclick = (e) => { e.stopPropagation(); pdiAberto = p.id; desenhar(); };
    marcadores.push(new maplibregl.Marker({ element: b }).setLngLat([p.lon, p.lat]).addTo(M.map));
  }
  if (passo.enquadrado) return;
  passo.enquadrado = true;
  aoAbrirMapa();
  const visitados = filtro === 'planejados' ? [] : (await db.all('itens')).filter((i) => i.tipo === 'pdi');
  const pts = ps.length ? ps : visitados;
  if (!pts.length) return;
  const lon = pts.map((p) => p.lon), lat = pts.map((p) => p.lat);
  M.map.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], {
    padding: { top: 220, bottom: Math.round(innerHeight * 0.45), left: 50, right: 50 }, maxZoom: 14, bearing: 0, pitch: 0, duration: 0,
  });
}
function limparMapa() {
  document.body.classList.remove('agencia-mapa');
  for (const m of marcadores) m.remove();
  marcadores = [];
}

// ---------- Toques ----------
function clicar(e) {
  const b = e.target.closest('button, a');
  if (!b) return;
  const s = b.dataset;
  const passo = pilha[pilha.length - 1];
  if (s.destino) return ir({ tela: 'destino', id: s.destino, aba: 'ficha' });
  if (s.gravacao) return ir({ tela: 'destino', id: s.gravacao, aba: 'gravacao' });
  if (s.aba) return trocar({ tela: 'destino', id: passo.id, aba: s.aba });
  if (s.reuniao) return ir({ tela: 'reuniao', id: s.reuniao });
  if (s.pdi) { filtro = 'todos'; destinoMapa = passo.id; pdiAberto = s.pdi; return ir({ tela: 'pdis' }); }
  if (s.filtro) { filtro = s.filtro; if (filtro === 'visitados') pdiAberto = null; passo.enquadrado = false; return desenhar(); }
  switch (s.ir) {
    case 'voltar': return history.back();
    case 'mapa': return fecharTudo();
    case 'destinos': case 'reunioes': return ir({ tela: s.ir });
    case 'pdis': filtro = 'todos'; destinoMapa = null; pdiAberto = null; return ir({ tela: 'pdis' });
    case 'pdis-destino': filtro = 'todos'; destinoMapa = passo.id; pdiAberto = null; return ir({ tela: 'pdis' });
    case 'passados': passadosAbertos = !passadosAbertos; return desenhar();
    case 'tarefas':
      if (!/^https:\/\//.test(dados.fila)) return aviso('O link da Fila EXPMND chega junto com o conteúdo.');
      return void window.open(dados.fila, '_blank', 'noopener');
  }
}

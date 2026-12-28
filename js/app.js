// EXPMND | Experimentar o Mundo: app de rota, gravação e PDIs.
import * as db from './db.js';
import * as M from './mapa.js';
import * as G from './gravacao.js';
import * as I from './itens.js';
import * as Rd from './radares.js';
import * as Rt from './rota.js';
import * as Rp from './rotas.js';
import { receber as receberRotas } from './entrega.js';
import * as X from './exportar.js';
import * as S from './sincronia.js';
import * as A from './agencia.js';
import { baixar as baixarAgencia } from './conteudo.js';
import { $, folha, aviso, bipe, esc, num, fecharFolha } from './ui.js';

let seguir = true;            // mapa acompanha o carro
let marcadorEu = null;
let rotaAtual = null;         // {pontos, coords, km, seg, passos, nome}
let navegando = false;
let modo3d = false;
let zoomAuto = true;           // zoom acompanha a velocidade, como no Google Maps           // false = 2D girando com o carro, true = 3D inclinado
let rumoAtual = 0;

// Câmera acompanha o carro: mapa gira na direção do movimento; o carro fica no terço de baixo
function seguirCarro(pos) {
  if (pos.rumo != null && pos.vel > 1.5) rumoAtual = pos.rumo;
  const alt = M.map.getContainer().clientHeight;
  const kmh = (pos.vel || 0) * 3.6;
  const zoom = zoomAuto && (navegando || G.estado.viagem) ? (kmh < 25 ? 17 : kmh < 50 ? 16.5 : kmh < 80 ? 16 : kmh < 100 ? 15.5 : 15) : undefined;
  M.map.easeTo({
    center: [pos.lon, pos.lat], bearing: rumoAtual, pitch: modo3d ? 60 : 0, ...(zoom ? { zoom } : {}),
    padding: { top: Math.round(alt * 0.35), bottom: 0, left: 0, right: 0 },
    duration: 900, easing: (t) => t,
  });
}
function alternar3d() {
  modo3d = !modo3d;
  db.setCfg('modo3d', modo3d);
  $('#btn-3d').textContent = modo3d ? '3D' : '2D';
  seguir = true; $('#btn-centro').classList.remove('solto');
  if (G.estado.pos) seguirCarro(G.estado.pos); else M.map.easeTo({ pitch: modo3d ? 60 : 0 });
}

// ---------- Início ----------
async function iniciar() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {}); // pede ao iOS para não apagar os dados

  const ultima = await db.cfg('ultimaPos', null);
  await M.iniciar('mapa', ultima);
  I.ligarMapa(M.map, () => { I.invalidarRadares(); Rd.desenhar(); });
  await I.desenharTodos();
  Rd.carregar(M.map).catch(() => aviso('A base de radares não carregou. Abra o app uma vez com internet.', 'erro'));
  M.guardarFontes();

  const eu = document.createElement('div'); eu.className = 'eu';
  marcadorEu = new maplibregl.Marker({ element: eu, rotationAlignment: 'map' });

  M.map.on('dragstart', () => { seguir = false; $('#btn-centro').classList.add('solto'); });
  configurarToqueLongo();

  G.on('pos', aoPosicionar);
  G.on('parada', (p) => { bipe(2, 660); I.perguntarParada(p); });
  G.on('gap', (min) => aviso(`O GPS ficou ${min} min sem gravar (tela apagada ou sem sinal). O trecho foi ligado em linha reta.`, 'erro'));

  const v = await G.retomarSalva();
  if (v) { M.desenhar('trilha', G.estado.coords); aviso('Gravação retomada: ' + v.nome); }
  G.iniciarGPS();
  const r = await db.cfg('rotaAtual', null);
  if (r) { rotaAtual = r; M.desenhar('rota', r.coords); }
  atualizarPainel();
  setInterval(atualizarPainel, 1000);

  $('#btn-gravar').onclick = clicarGravar;
  $('#btn-radar').onclick = () => tentar(() => Rd.marcar(G.estado.pos));
  $('#btn-pdi').onclick = () => tentar(() => I.formPDI());
  $('#btn-pedagio').onclick = () => tentar(() => I.formPedagio());
  $('#btn-abast').onclick = () => tentar(() => I.formAbastecimento());
  $('#btn-camada').onclick = () => { const sat = M.alternarSatelite(); $('#btn-camada').textContent = sat ? '🗺️' : '🛰️'; };
  $('#btn-centro').onclick = () => { seguir = true; $('#btn-centro').classList.remove('solto'); if (G.estado.pos) { M.map.easeTo({ zoom: Math.max(M.map.getZoom(), 15) }); seguirCarro(G.estado.pos); } };
  $('#btn-menu').onclick = menu;
  modo3d = await db.cfg('modo3d', false);
  $('#btn-3d').textContent = modo3d ? '3D' : '2D';
  $('#btn-3d').onclick = alternar3d;
  zoomAuto = await db.cfg('zoomAuto', true);
  $('#btn-zoom').classList.toggle('ativo', zoomAuto);
  $('#btn-zoom').onclick = () => {
    zoomAuto = !zoomAuto; db.setCfg('zoomAuto', zoomAuto);
    $('#btn-zoom').classList.toggle('ativo', zoomAuto);
    aviso(zoomAuto ? 'Zoom automático ligado' : 'Zoom automático desligado');
    if (zoomAuto) { seguir = true; $('#btn-centro').classList.remove('solto'); if (G.estado.pos) seguirCarro(G.estado.pos); }
  };
  $('#btn-rota').onclick = () => planejar(rotaAtual?.pontos?.slice(1) || []);
  $('#btn-offline').onclick = telaOffline;
  $('#nuvem').onclick = telaSincronia;
  S.aoAtualizar(desenharNuvem);
  S.iniciar(async () => { await I.desenharTodos(); I.invalidarRadares(); await Rd.desenhar(); receberRotas().catch(() => {}); });
  desenharNuvem(S.status);
  iniciarAgencia();
  receberRotas().then((n) => { if (n) aviso('Rota nova em Menu > Minhas rotas'); }).catch(() => {});
  $('#manobra').ondblclick = () => { navegando = false; $('#manobra').hidden = true; aviso('Navegação encerrada. A gravação continua.'); };
}

// Área Agência: só consulta. Baixa depois que a sincronia das gravações termina, e um erro nela não chega aqui.
function iniciarAgencia() {
  let seguia = null; // se o mapa acompanhava o carro antes de abrir os PDIs
  const buscar = async (agora) => { if (S.status.logado && navigator.onLine && (await baixarAgencia(S.cliente(), { agora }))) A.atualizar(); };
  A.iniciar({
    aoAbrir: () => buscar(true),
    abrirMapa: () => { seguia ??= seguir; seguir = false; $('#btn-centro').classList.add('solto'); },
    aoFechar: () => { if (seguia) { seguir = true; $('#btn-centro').classList.remove('solto'); if (G.estado.pos) seguirCarro(G.estado.pos); } seguia = null; },
  });
  S.aoAtualizar((s) => { if (!s.sincronizando && !s.erro) buscar(false); });
}

function tentar(fn) { try { const r = fn(); if (r?.catch) r.catch((e) => aviso(e.message, 'erro')); } catch (e) { aviso(e.message, 'erro'); } }

// ---------- Posição ----------
let ultimaGravacaoPos = 0, primeiraPos = false;
async function aoPosicionar(pos, erro) {
  const gps = $('#gps');
  if (!pos) {
    gps.className = 'gps ruim';
    gps.title = erro?.code === 1 ? 'Permita a localização nos Ajustes' : 'Sem sinal de GPS';
    if (erro?.code === 1) aviso('Sem permissão de localização. Ajustes > Privacidade > Serviços de Localização > Safari: "Ao Usar".', 'erro');
    return;
  }
  gps.className = 'gps ' + (pos.prec <= 15 ? 'bom' : pos.prec <= 50 ? 'medio' : 'ruim');
  gps.title = `Precisão: ${Math.round(pos.prec)} m`;
  marcadorEu.setLngLat([pos.lon, pos.lat]).addTo(M.map);
  if (pos.rumo != null && pos.vel > 2) marcadorEu.setRotation(pos.rumo);
  marcadorEu.setPitchAlignment('map');
  if (!primeiraPos) { primeiraPos = true; M.map.jumpTo({ center: [pos.lon, pos.lat], zoom: Math.max(M.map.getZoom(), 14) }); }
  else if (seguir) seguirCarro(pos);
  if (G.estado.viagem) M.desenhar('trilha', G.estado.coords);
  if (Date.now() - ultimaGravacaoPos > 60000) { ultimaGravacaoPos = Date.now(); db.setCfg('ultimaPos', [pos.lon, pos.lat]); }

  // Radar à frente e, ao passar por um da base, a pergunta "tem ou não tem?"
  const rp = await Rd.analisar(pos);
  const ban = $('#radar');
  if (rp.radar) {
    const { limite, d, daBase } = rp.radar;
    const acima = limite && (pos.vel || 0) * 3.6 > limite + 2;
    ban.hidden = false;
    ban.className = 'banner-radar' + (acima ? ' acima' : daBase ? ' a-confirmar' : '');
    ban.innerHTML = `📷 ${limite ? `<b>${limite}</b> km/h` : 'Radar'} a ${Math.round(d / 10) * 10} m${acima ? ' · REDUZA' : ''}${limite ? '' : ' <small>velocidade não informada</small>'}${daBase && !acima ? ' <small>a confirmar</small>' : ''}`;
    if (rp.novo) { bipe(3, 990); Rd.falar(rp.radar); }
  } else ban.hidden = true;
  if (rp.pergunta) Rd.perguntar(rp.pergunta);

  // Navegação dentro do app
  if (navegando && rotaAtual) {
    const pr = Rt.progresso(rotaAtual, pos);
    const el = $('#manobra');
    if (pr) {
      const dm = pr.metros >= 1000 ? X.fmt(pr.metros / 1000) + ' km' : Math.round(pr.metros / 10) * 10 + ' m';
      const hora = pr.chegada.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      el.hidden = false;
      el.innerHTML = `<div class="mb-linha"><b>${dm}</b> ${esc(pr.texto)}</div>
        <div class="mb-chegada"><span>🏁 ${X.fmt(pr.restanteKm, pr.restanteKm < 10 ? 1 : 0)} km</span><span>⏱️ ${G.hms(pr.segRestantes)}</span><span>Chegada ${hora}</span></div>
        ${pr.foraDaRota ? '<small>Fora da rota. Trace de novo se precisar.</small>' : '<small>toque duas vezes para encerrar a navegação</small>'}`;
    }
  }
}

function atualizarPainel() {
  const v = G.estado.viagem;
  const pos = G.estado.pos;
  $('#st-vel').textContent = pos?.vel != null ? Math.round(pos.vel * 3.6) : '--';
  $('#painel').classList.toggle('dirigindo', !!(navegando || v));
  const btn = $('#btn-gravar');
  if (!v) {
    $('#painel').classList.remove('gravando');
    btn.className = 'gravar'; btn.innerHTML = '<span class="bola"></span>Gravar';
    return;
  }
  const r = G.resumo({ ...v, stats: { ...v.stats, fim: G.estado.pausado ? v.stats.fim : Date.now() } });
  $('#painel').classList.add('gravando');
  $('#st-dist').textContent = X.fmt(r.km);
  $('#st-tempo').textContent = G.hms(r.total);
  $('#st-media').textContent = Math.round(r.mediaMov);
  btn.className = 'gravar ' + (G.estado.pausado ? 'pausado' : 'ativo');
  btn.innerHTML = G.estado.pausado ? '<span class="bola"></span>Pausado' : '<span class="bola"></span>Gravando';
}

// ---------- Gravar / pausar / finalizar ----------
function clicarGravar() {
  const v = G.estado.viagem;
  if (!v) {
    const sugestao = rotaAtual?.nome || `Trecho ${new Date().toLocaleDateString('pt-BR')}`;
    folha('Começar a gravar', `
      <label>Nome do trecho <input name="nome" value="${esc(sugestao)}"></label>
      <p class="dica">Deixe o aparelho no suporte com a tela ligada. O app pede ao iPhone para não apagar a tela enquanto grava. Se a tela apagar ou você trocar de app, o iOS pausa o GPS.</p>`, {
      botao: 'Começar',
      aoEnviar: async (fd) => { await G.comecar(fd.get('nome') || sugestao); seguir = true; aviso('Gravando. Boa estrada!'); atualizarPainel(); },
    });
    return;
  }
  folha(v.nome, `
    <div class="acoes coluna">
      <button type="button" class="btn-secundario" data-a="pausa">${G.estado.pausado ? '▶️ Retomar gravação' : '⏸️ Pausar'}</button>
      <button type="button" class="btn-principal" data-a="fim">🏁 Finalizar trecho</button>
    </div>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      $('[data-a=pausa]', form).onclick = async () => { await G.pausar(!G.estado.pausado); fechar(); atualizarPainel(); };
      $('[data-a=fim]', form).onclick = () => { fechar(); perguntarConsumo(); };
    },
  });
}

function perguntarConsumo() {
  const r = G.resumo(G.estado.viagem);
  folha('Fim do trecho', `
    <div class="resumo">
      <div><b>${X.fmt(r.km)}</b><span>km</span></div>
      <div><b>${G.hms(r.total)}</b><span>tempo total</span></div>
      <div><b>${Math.round(r.mediaMov)}</b><span>km/h média em movimento</span></div>
      <div><b>${Math.round(r.max)}</b><span>km/h máxima</span></div>
    </div>
    <label>Qual foi o consumo médio do trajeto? (km/l, do painel do carro)
      <input name="consumo" inputmode="decimal" placeholder="ex.: 9,8" autofocus></label>`, {
    botao: 'Salvar trecho',
    aoEnviar: async (fd) => {
      const v = await G.finalizar(num(fd.get('consumo')));
      M.desenhar('trilha', []);
      atualizarPainel();
      aviso('Trecho salvo. Exporte em Menu > Trechos gravados.');
      setTimeout(() => abrirViagem(v.id), 400);
    },
  });
}

// ---------- Toque longo no mapa ----------
function configurarToqueLongo() {
  let timer, inicio;
  const cancelar = () => clearTimeout(timer);
  M.map.on('touchstart', (e) => {
    if (e.originalEvent.touches.length > 1) return cancelar();
    inicio = e.point;
    timer = setTimeout(() => menuLugar(e.lngLat), 600);
  });
  M.map.on('touchmove', (e) => { if (inicio && (Math.abs(e.point.x - inicio.x) > 10 || Math.abs(e.point.y - inicio.y) > 10)) cancelar(); });
  M.map.on('touchend', cancelar);
  M.map.on('contextmenu', (e) => menuLugar(e.lngLat));
}

function menuLugar(ll) {
  const p = { lon: ll.lng, lat: ll.lat };
  folha('Este lugar', `
    <p class="dica">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</p>
    <div class="grade-motivos">
      <button type="button" class="motivo" data-a="pdi"><span>📍</span>PDI</button>
      <button type="button" class="motivo" data-a="radar"><span>📷</span>Radar</button>
      <button type="button" class="motivo" data-a="pedagio"><span>🎫</span>Pedágio</button>
      <button type="button" class="motivo" data-a="abast"><span>⛽</span>Abastecimento</button>
      <button type="button" class="motivo" data-a="destino"><span>🏁</span>Ir para cá</button>
      <button type="button" class="motivo" data-a="parada"><span>➕</span>Parada na rota</button>
    </div>
    <a class="btn-secundario" href="${Rt.linkLugarGoogle(p.lat, p.lon)}" target="_blank" rel="noopener">Abrir no Google Maps</a>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => form.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
      fechar();
      const a = b.dataset.a;
      if (a === 'pdi') I.formPDI(p); else if (a === 'radar') I.formRadar(p);
      else if (a === 'pedagio') I.formPedagio(p); else if (a === 'abast') I.formAbastecimento(p);
      else if (a === 'destino') planejar([{ nome: 'Ponto no mapa', ...p }]);
      else if (a === 'parada') planejar([...(rotaAtual?.pontos?.slice(1) || []), { nome: 'Ponto no mapa', ...p }]);
    })),
  });
}

// ---------- Menu ----------
function menu() {
  folha('EXPMND', `
    <div class="lista-menu">
      <button type="button" class="ag-menu" data-a="agencia"><span><b>🎬 Agência</b><small>Fichas, gravação, PDIs e reuniões</small></span><span aria-hidden="true">›</span></button>
      <button type="button" data-a="rotas">🗺️ Minhas rotas</button>
      <button type="button" data-a="rota">🧭 Traçar rota</button>
      <button type="button" data-a="offline">⬇️ Mapas offline</button>
      <button type="button" data-a="viagens">🛣️ Trechos gravados</button>
      <button type="button" data-a="lugares">📍 Nossos lugares (PDIs)</button>
      <button type="button" data-a="radares">📷 Radares</button>
      <button type="button" data-a="sinc">🔄 Sincronia iPhone e iPad</button>
      <button type="button" data-a="backup">💾 Backup em arquivo</button>
      <button type="button" data-a="sobre">ℹ️ Como usar</button>
    </div>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => form.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
      fechar();
      ({ agencia: A.abrir, rotas: Rp.tela, rota: () => planejar(rotaAtual?.pontos?.slice(1) || []), offline: telaOffline, viagens: telaViagens, lugares: telaLugares, radares: Rd.tela, backup: telaBackup, sobre: telaSobre, sinc: telaSincronia })[b.dataset.a]();
    })),
  });
}

// ---------- Rota ----------
function planejar(destinos) {
  const paradas = [...destinos];
  const desenhaLista = () => paradas.map((p, i) => `<li>${i === paradas.length - 1 ? '🏁' : '➕'} ${esc(p.nome.split(',').slice(0, 2).join(','))} <button type="button" data-rm="${i}">✕</button></li>`).join('');
  folha('Traçar rota', `
    <button type="button" class="btn-secundario" data-a="rotas">🗺️ Minhas rotas</button>
    <p class="dica">Saída: minha localização atual. Busque o destino; para adicionar paradas, busque de novo ou segure o dedo no mapa.</p>
    <div class="busca"><input name="q" placeholder="Cidade, endereço ou lugar" enterkeyhint="search"><button type="button" data-a="buscar">Buscar</button></div>
    <ul class="resultados"></ul>
    <ol class="paradas">${desenhaLista()}</ol>
    <div class="info-rota"></div>
    <div class="acoes coluna rota-acoes" hidden>
      <button type="button" class="btn-principal" data-a="navegar">▶️ Navegar e gravar</button>
      <a class="btn-secundario" data-a="google" target="_blank" rel="noopener">Conferir no Google Maps</a>
      <button type="button" class="btn-secundario" data-a="baixar">⬇️ Baixar mapa deste trajeto</button>
      <button type="button" class="btn-secundario" data-a="limpar">Apagar rota</button>
    </div>`, {
    semBotao: true,
    aoAbrir: (form) => {
      const q = $('[name=q]', form), res = $('.resultados', form), info = $('.info-rota', form), acoes = $('.rota-acoes', form);
      const refazer = async () => {
        $('.paradas', form).innerHTML = desenhaLista();
        form.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { paradas.splice(+b.dataset.rm, 1); refazer(); }));
        if (!paradas.length) { acoes.hidden = true; info.textContent = ''; return; }
        if (!G.estado.pos) { info.textContent = 'Aguardando o GPS para saber o ponto de saída...'; return; }
        info.textContent = 'Traçando...';
        try {
          const pontos = [{ nome: 'Minha localização', lon: G.estado.pos.lon, lat: G.estado.pos.lat }, ...paradas];
          const r = await Rt.tracar(pontos);
          rotaAtual = { ...r, pontos, nome: paradas[paradas.length - 1].nome.split(',')[0] };
          await db.setCfg('rotaAtual', rotaAtual);
          M.desenhar('rota', r.coords);
          const b = r.coords.reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])], [180, 90, -180, -90]);
          seguir = false; M.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40 });
          info.innerHTML = `<b>${r.km.toFixed(0)} km</b> · cerca de ${G.hms(r.seg)} ao volante <small>(estimativa do OpenStreetMap, sem trânsito)</small>`;
          $('[data-a=google]', form).href = Rt.linkGoogleMaps(pontos, true);
          acoes.hidden = false;
        } catch (e) { info.textContent = e.message; }
      };
      const buscar = async () => {
        if (!q.value.trim()) return;
        res.innerHTML = '<li>Buscando...</li>';
        try {
          const l = await Rt.buscarLugar(q.value);
          res.innerHTML = l.length ? l.map((x, i) => `<li><button type="button" data-i="${i}">${esc(x.nome)}</button></li>`).join('') : '<li>Nada encontrado.</li>';
          res.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { paradas.push(l[+b.dataset.i]); res.innerHTML = ''; q.value = ''; refazer(); }));
        } catch (e) { res.innerHTML = `<li>${esc(e.message)} (precisa de internet)</li>`; }
      };
      $('[data-a=buscar]', form).onclick = buscar;
      q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } };
      $('[data-a=navegar]', form).onclick = () => escolherNavegacao();
      $('[data-a=baixar]', form).onclick = () => { fecharFolha(); telaBaixar('Trajeto ' + rotaAtual.nome, M.tilesDoTrajeto(rotaAtual.coords)); };
      $('[data-a=limpar]', form).onclick = async () => { rotaAtual = null; navegando = false; await db.setCfg('rotaAtual', null); M.desenhar('rota', []); $('#manobra').hidden = true; fecharFolha(); };
      $('[data-a=rotas]', form).onclick = () => { fecharFolha(); Rp.tela(); };
      if (paradas.length) refazer();
    },
  });
}

function escolherNavegacao() {
  folha('Seguir por qual app?', `
    <div class="acoes coluna">
      <button type="button" class="btn-principal" data-a="expmnd">🧭 Seguir no EXPMND (grava tudo)</button>
      <button type="button" class="btn-secundario" data-a="google">🗺️ Google Maps</button>
    </div>
    <p class="dica">Atenção no iPhone: quando o Google Maps abre, o EXPMND vai para segundo plano e o iOS para o GPS dele. Para gravar e navegar ao mesmo tempo, use o Google Maps em outro aparelho e deixe o EXPMND aberto neste, com a tela ligada.</p>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      const comecarGravacao = async () => { if (!G.estado.viagem) await G.comecar(rotaAtual.nome); atualizarPainel(); };
      $('[data-a=expmnd]', form).onclick = async () => { await comecarGravacao(); navegando = true; seguir = true; $('#btn-centro').classList.remove('solto'); fechar(); if (G.estado.pos) { M.map.jumpTo({ zoom: 16.5 }); seguirCarro(G.estado.pos); } aviso('Navegando e gravando'); atualizarPainel(); };
      $('[data-a=google]', form).onclick = async () => { await comecarGravacao(); fechar(); window.open(Rt.linkGoogleMaps(rotaAtual.pontos, true), '_blank'); };
    },
  });
}

// ---------- Mapas offline ----------
async function telaOffline() {
  const regioes = (await db.all('regioes')).sort((a, b) => b.data - a.data);
  let uso = '';
  try { const e = await navigator.storage.estimate(); uso = `Espaço usado pelo app: ${(e.usage / 1048576).toFixed(0)} MB`; } catch {}
  folha('Mapas offline', `
    <p class="dica">Baixe por pedaços: a área que está na tela ou o trajeto traçado. O mapa de ruas fica offline; o satélite só funciona com internet. ${uso}</p>
    <div class="acoes coluna">
      <button type="button" class="btn-principal" data-a="tela">⬇️ Baixar a área da tela</button>
      ${rotaAtual ? `<button type="button" class="btn-secundario" data-a="rota">⬇️ Baixar o trajeto traçado (${rotaAtual.km.toFixed(0)} km)</button>` : ''}
    </div>
    <h3>Baixados</h3>
    <ul class="lista">${regioes.map((r) => `<li><div><b>${esc(r.nome)}</b><small>${r.tiles.length} blocos · ${(r.bytes / 1048576).toFixed(1)} MB · ${new Date(r.data).toLocaleDateString('pt-BR')}</small></div><button type="button" class="btn-perigo pequeno" data-rm="${r.id}">Apagar</button></li>`).join('') || '<li>Nenhum ainda.</li>'}</ul>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      $('[data-a=tela]', form).onclick = () => {
        const b = M.map.getBounds();
        const z = Math.floor(M.map.getZoom());
        const zmin = Math.max(0, z - 4);
        fechar();
        telaBaixar('Área ' + new Date().toLocaleDateString('pt-BR'), M.tilesDaArea([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zmin, 14));
      };
      const br = $('[data-a=rota]', form);
      if (br) br.onclick = () => { fechar(); telaBaixar('Trajeto ' + rotaAtual.nome, M.tilesDoTrajeto(rotaAtual.coords)); };
      form.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
        const todas = await db.all('regioes');
        const alvo = todas.find((r) => r.id === b.dataset.rm);
        const manter = new Set(todas.filter((r) => r.id !== alvo.id).flatMap((r) => r.tiles));
        await M.apagarTiles(alvo.tiles, manter);
        await db.del('regioes', alvo.id);
        fechar(); telaOffline();
      }));
    },
  });
}

function telaBaixar(nomeSugerido, tiles) {
  const partes = Math.ceil(tiles.length / M.MAX_TILES);
  const mbEst = (tiles.length * 25) / 1024;
  let restantes = tiles, regiao = null, parte = 0;
  folha('Baixar mapa', `
    <label>Nome <input name="nome" value="${esc(nomeSugerido)}"></label>
    <p>${tiles.length.toLocaleString('pt-BR')} blocos de mapa, cerca de ${mbEst.toFixed(0)} MB.</p>
    ${partes > 1 ? `<p class="dica">Pelas regras do servidor gratuito, cada download tem até 3.000 blocos. Este fica em ${partes} partes: toque em baixar para cada uma.</p>` : ''}
    ${tiles.length > 40000 ? '<p class="dica erro">Área grande demais. Aproxime o mapa ou baixe por trajeto.</p>' : ''}
    <div class="progresso"><div></div></div><p class="status"></p>`, {
    botao: partes > 1 ? 'Baixar parte 1' : 'Baixar',
    aoEnviar: async (fd, form) => {
      if (tiles.length > 40000) throw new Error('Área grande demais para baixar de uma vez.');
      const barra = $('.progresso div', form), st = $('.status', form), btn = $('.btn-principal', form);
      parte++;
      const total = Math.min(restantes.length, M.MAX_TILES);
      const r = await M.baixarParte(restantes, (n, bytes) => {
        barra.style.width = `${(n / total) * 100}%`;
        st.textContent = `Parte ${parte}: ${n} de ${total} · ${(bytes / 1048576).toFixed(1)} MB`;
      });
      restantes = r.restantes;
      regiao = regiao || { id: db.novoId('g'), nome: fd.get('nome') || nomeSugerido, tiles: [], bytes: 0, data: Date.now() };
      regiao.tiles.push(...r.feitos); regiao.bytes += r.bytes;
      await db.put('regioes', regiao);
      if (r.falhas) aviso(`${r.falhas} blocos falharam (sem internet?). Tente de novo depois.`, 'erro');
      if (restantes.length) {
        btn.textContent = `Baixar parte ${parte + 1} de ${partes}`;
        st.textContent += ' · parte concluída';
        return false; // mantém a folha aberta para a próxima parte
      }
      aviso('Mapa offline pronto: ' + regiao.nome);
    },
  });
}

// ---------- Trechos gravados ----------
async function telaViagens() {
  const vs = (await db.all('viagens')).sort((a, b) => b.inicio - a.inicio);
  folha('Trechos gravados', `
    <ul class="lista">${vs.map((v) => { const r = G.resumo(v); return `<li><button type="button" class="item" data-id="${v.id}"><b>${esc(v.nome)}</b><small>${new Date(v.inicio).toLocaleDateString('pt-BR')} · ${X.fmt(r.km)} km · ${G.hms(r.total)} · ${Math.round(r.mediaMov)} km/h${v.consumo ? ` · ${X.fmt(v.consumo)} km/l` : ''}${v.status !== 'finalizada' ? ' · em gravação' : ''}</small></button></li>`; }).join('') || '<li>Nenhum trecho gravado ainda.</li>'}</ul>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => form.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => { fechar(); abrirViagem(b.dataset.id); })),
  });
}

async function abrirViagem(id) {
  const v = await db.get('viagens', id);
  const pts = (await db.porIndice('pontos', 'viagem', id)).sort((a, b) => a.t - b.t);
  const coords = pts.map((p) => [p.lon, p.lat]);
  M.desenhar('trilha-vista', coords);
  if (coords.length > 1) {
    const b = coords.reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])], [180, 90, -180, -90]);
    seguir = false; $('#btn-centro').classList.add('solto');
    M.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 60 });
  }
  const r = G.resumo(v);
  const itens = (await db.porIndice('itens', 'viagem', id)).filter((i) => i.existe !== false);
  const conta = (t) => itens.filter((i) => i.tipo === t).length;
  folha(v.nome, `
    <div class="resumo">
      <div><b>${X.fmt(r.km)}</b><span>km</span></div>
      <div><b>${G.hms(r.total)}</b><span>total</span></div>
      <div><b>${G.hms(r.mov)}</b><span>em movimento</span></div>
      <div><b>${Math.round(r.mediaMov)}</b><span>km/h média</span></div>
      <div><b>${Math.round(r.max)}</b><span>km/h máx.</span></div>
      <div><b>${X.fmt(v.consumo)}</b><span>km/l</span></div>
    </div>
    <p class="dica">${conta('pdi')} PDIs · ${conta('radar')} radares · ${conta('pedagio')} pedágios · ${conta('abast')} abastecimentos · ${conta('parada')} paradas</p>
    <label>Consumo médio (km/l) <input name="consumo" inputmode="decimal" value="${v.consumo != null ? X.fmt(v.consumo) : ''}"></label>
    <div class="acoes coluna">
      <button type="button" class="btn-principal" data-a="exportar">📤 Exportar GPX e resumo</button>
      <button type="button" class="btn-perigo" data-a="apagar">Apagar trecho</button>
    </div>`, {
    botao: 'Salvar consumo',
    aoFechar: () => M.desenhar('trilha-vista', []),
    aoEnviar: async (fd) => { v.consumo = num(fd.get('consumo')); await db.put('viagens', v); aviso('Consumo salvo'); },
    aoAbrir: (form, fechar) => {
      $('[data-a=exportar]', form).onclick = () => X.exportarViagem(v).catch((e) => aviso(e.message, 'erro'));
      $('[data-a=apagar]', form).onclick = async (e) => {
        if (e.target.dataset.ok !== '1') { e.target.dataset.ok = '1'; e.target.textContent = 'Toque de novo para apagar o trecho (PDIs ficam)'; return; }
        if (G.estado.viagem?.id === v.id) await G.finalizar(v.consumo);
        await db.apagarPontos(v.id); await db.del('viagens', v.id);
        fechar(); atualizarPainel(); aviso('Trecho apagado');
      };
    },
  });
}

// ---------- Lugares ----------
async function telaLugares() {
  const itens = (await db.all('itens')).filter((i) => i.tipo !== 'parada' && i.existe !== false).sort((a, b) => b.t - a.t);
  const mostrarParadas = await db.cfg('mostrarParadas', false);
  folha('Nossos lugares', `
    <label class="linha"><input type="checkbox" name="paradas" ${mostrarParadas ? 'checked' : ''}> Mostrar paradas no mapa</label>
    <ul class="lista">${itens.map((i) => `<li><button type="button" class="item" data-id="${i.id}"><b>${I.iconeItem(i)} ${esc(X.rotuloItem(i))}</b><small>${new Date(i.t).toLocaleDateString('pt-BR')}${i.comentario ? ' · ' + esc(i.comentario.slice(0, 60)) : ''}</small></button></li>`).join('') || '<li>Nada marcado ainda.</li>'}</ul>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      $('[name=paradas]', form).onchange = async (e) => { await db.setCfg('mostrarParadas', e.target.checked); I.desenharTodos(); };
      form.querySelectorAll('[data-id]').forEach((b) => (b.onclick = async () => {
        const it = await db.get('itens', b.dataset.id);
        fechar(); seguir = false; $('#btn-centro').classList.add('solto');
        M.map.flyTo({ center: [it.lon, it.lat], zoom: 15 });
        setTimeout(() => I.abrirItem(it.id), 900);
      }));
    },
  });
}

// ---------- Sincronia ----------
function desenharNuvem(st) {
  const el = $('#nuvem');
  el.className = 'nuvem' + (!st.configurado || !st.logado ? ' off' : st.erro ? ' erro' : st.sincronizando ? ' girando' : st.pendentes ? ' pendente' : '');
  el.dataset.n = st.pendentes > 99 ? '99+' : st.pendentes;
}

function telaSincronia() {
  const st = S.status;
  if (!st.configurado) {
    folha('Sincronia', '<p>A sincronia ainda não foi configurada neste app. Por enquanto use o backup em arquivo.</p>', { semBotao: true });
    return;
  }
  if (!st.logado) {
    folha('Entrar para sincronizar', `
      <p class="dica">Use a mesma conta no iPhone e no iPad. Tudo o que for gravado sem internet sobe sozinho quando o sinal voltar.</p>
      <label>E-mail <input name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label>
      <label>Senha <input name="senha" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required></label>
      <label class="linha"><input type="checkbox" data-a="ver"> Mostrar senha</label>`, {
      botao: 'Entrar',
      aoAbrir: (form) => { $('[data-a=ver]', form).onchange = (e) => { $('[name=senha]', form).type = e.target.checked ? 'text' : 'password'; }; },
      aoEnviar: async (fd) => { await S.entrar(fd.get('email'), fd.get('senha')); aviso('Conectado. Sincronizando...'); },
    });
    return;
  }
  folha('Sincronia', `
    <p>Conectado como <b>${esc(st.email)}</b></p>
    <p>${st.sincronizando ? 'Sincronizando agora...' : st.ultima ? 'Última sincronia: ' + new Date(st.ultima).toLocaleString('pt-BR') : 'Ainda não sincronizou.'}</p>
    <p>${st.pendentes ? `${st.pendentes} registro(s) esperando internet para subir.` : 'Tudo enviado.'}</p>
    ${st.erro ? `<p class="dica erro">Último erro: ${esc(st.erro)}</p>` : ''}
    <div class="acoes coluna">
      <button type="button" class="btn-principal" data-a="agora">🔄 Sincronizar agora</button>
      <button type="button" class="btn-secundario" data-a="sair">Sair da conta</button>
    </div>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      $('[data-a=agora]', form).onclick = async () => { fechar(); await S.sincronizar(); aviso(S.status.erro ? 'Erro: ' + S.status.erro : 'Sincronizado', S.status.erro ? 'erro' : ''); };
      $('[data-a=sair]', form).onclick = async () => { await S.sair(); fechar(); aviso('Saiu da conta. Os dados continuam neste aparelho.'); };
    },
  });
}

// ---------- Backup ----------
function telaBackup() {
  folha('Backup e outro aparelho', `
    <p>Para passar tudo do iPhone para o iPad (ou guardar uma cópia):</p>
    <ol class="passos"><li>Toque em <b>Salvar backup</b> e escolha <b>Salvar em Arquivos</b> &gt; iCloud Drive.</li>
    <li>No outro aparelho, abra o EXPMND, toque em <b>Abrir backup</b> e escolha o arquivo.</li></ol>
    <p class="dica">Abrir um backup junta os dados: nada do aparelho é apagado e o que for igual não duplica. Faça um backup no fim de cada dia.</p>
    <div class="acoes coluna">
      <button type="button" class="btn-principal" data-a="salvar">☁️ Salvar backup</button>
      <label class="btn-secundario arquivo">📂 Abrir backup<input type="file" accept=".json,application/json" hidden></label>
    </div>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      $('[data-a=salvar]', form).onclick = async () => { try { await X.backup(); await db.setCfg('ultimoBackup', Date.now()); } catch (e) { aviso(e.message, 'erro'); } };
      $('input[type=file]', form).onchange = async (e) => {
        try {
          const c = await X.restaurar(e.target.files[0]);
          await I.desenharTodos();
          fechar(); aviso(`Backup aberto: ${c.viagens} trechos, ${c.itens} registros, ${c.fotos} fotos novos`);
        } catch (err) { aviso(err.message, 'erro'); }
      };
    },
  });
}

function telaSobre() {
  folha('Como usar', `
    <ol class="passos">
      <li><b>Instalar:</b> no Safari, Compartilhar &gt; Adicionar à Tela de Início. Abra sempre pelo ícone.</li>
      <li><b>Gravar:</b> toque em Gravar. Deixe no suporte com a tela ligada. Ao finalizar, o app pergunta o consumo médio.</li>
      <li><b>Marcar:</b> os botões de baixo marcam onde você está. Para marcar outro lugar, segure o dedo no mapa.</li>
      <li><b>Paradas:</b> se o carro ficar parado uns 4 minutos durante a gravação, o app pergunta por quê e já abre o PDI certo.</li>
      <li><b>Radar:</b> com o GPS ligado, o app apita e fala a velocidade 500 metros antes do radar, e fica vermelho se estiver acima dela. Ao passar por um radar das bases públicas, toque em <b>Tem</b> ou <b>Não tem</b>: o "não tem" tira o radar da nossa base, e o "tem" pede para confirmar a velocidade. Dá para responder depois em Menu &gt; Radares. Se houver um que o app não avisou, toque em Radar para adicionar. Para desligar o aviso: Menu &gt; Radares.</li>
      <li><b>Offline:</b> antes de ficar sem sinal, baixe o trajeto em Menu &gt; Mapas offline. A gravação funciona sem internet.</li>
      <li><b>Minhas rotas:</b> em Menu &gt; Minhas rotas, abra o destino e escolha a rota para ver as paradas, com o que fazer em cada uma e um horário sugerido. O botão do Google Maps abre todas na ordem.</li>
      <li><b>Backup:</b> salve todo dia no iCloud Drive em Menu &gt; Backup.</li>
    </ol>
    <p class="dica">Mapa © OpenStreetMap, OpenMapTiles, OpenFreeMap. Satélite © Esri. Rotas: OSRM. Busca: Nominatim. Radares: projeto Pardal, DER-ES, DER-RJ, ANSV, MTOP e OpenStreetMap (ODbL).</p>`, { semBotao: true });
}

iniciar().catch((e) => { console.error(e); aviso('Erro ao abrir: ' + e.message, 'erro'); });

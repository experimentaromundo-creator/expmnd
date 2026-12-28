// Rotas prontas: um toque abre o Google Maps com as paradas na ordem.
// As rotas ficam só no banco do aparelho (loja "rotas") e na sincronia com login. Nunca pôr rota no código: ele é público.
import * as db from './db.js';
import { linkGoogleMaps } from './rota.js';
import { $, folha, aviso, esc } from './ui.js';

const POR_LINK = 10; // o link do Google Maps leva até 9 paradas mais o destino

// Texto colado: a primeira linha é o nome; depois, uma parada por linha: "Lugar | -25.123456, -48.123456"
export function lerTexto(texto) {
  const linhas = String(texto || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (linhas.length < 2) throw new Error('Cole o texto inteiro: o nome da rota e uma parada por linha.');
  const [nome, ...resto] = linhas;
  if (nome.includes('|')) throw new Error('Falta o nome da rota na primeira linha.');
  const pontos = resto.map((l) => {
    const m = l.match(/^(.+?)\s*\|\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
    const lat = +m?.[2], lon = +m?.[3];
    if (!m || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('Não entendi esta linha: ' + l);
    return { nome: m[1], lat, lon };
  });
  return { nome, pontos };
}

// O nome identifica a rota: colar outra com o mesmo nome atualiza a que existe, em todos os aparelhos
const idDe = (nome) => 'rota-' + nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

export async function salvar({ nome, pontos }) {
  const id = idDe(nome), existia = !!(await db.get('rotas', id));
  await db.put('rotas', { id, nome, pontos, editado: Date.now() });
  return existia;
}

// Rota maior que um link é dividida; cada parte sai de onde o carro estiver
export function links(pontos) {
  const partes = [];
  for (let i = 0; i < pontos.length; i += POR_LINK) partes.push(linkGoogleMaps(pontos.slice(i, i + POR_LINK), true));
  return partes;
}

const abre = (url) => `href="${esc(url)}" target="_blank" rel="noopener"`;
const quantas = (n) => `${n} ${n === 1 ? 'parada' : 'paradas'}`;

export async function tela() {
  const rotas = (await db.all('rotas')).filter((r) => r.pontos?.length).sort((a, b) => b.editado - a.editado);
  const linha = (r) => {
    const l = links(r.pontos);
    const texto = (acao) => `<b>🗺️ ${esc(r.nome)}</b><small>${quantas(r.pontos.length)} · ${acao}</small>`;
    return `<li>${l.length === 1 ? `<a class="item" ${abre(l[0])}>${texto('abrir no Google Maps')}</a>` : `<button type="button" class="item" data-id="${esc(r.id)}">${texto(`em ${l.length} partes`)}</button>`}
      <button type="button" class="rota-ver" data-id="${esc(r.id)}">Paradas</button></li>`;
  };
  folha('Rotas prontas', `
    <p class="dica">Toque na rota: o Google Maps abre com as paradas na ordem, saindo de onde vocês estão. Depois é só tocar em Iniciar.</p>
    <ul class="lista rotas-prontas">${rotas.map(linha).join('') || '<li>Nenhuma rota ainda.</li>'}</ul>
    <button type="button" class="btn-secundario" data-a="colar">📋 Colar rota</button>
    <p class="dica">No iPhone, com o Google Maps aberto, o EXPMND para de gravar o trajeto. Para gravar e navegar, use dois aparelhos.</p>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      form.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => { fechar(); ver(b.dataset.id); }));
      $('[data-a=colar]', form).onclick = () => { fechar(); colar(); };
    },
  });
}

async function ver(id) {
  const r = await db.get('rotas', id);
  if (!r) return tela();
  const l = links(r.pontos);
  folha(r.nome, `
    ${l.map((u, i) => `<a class="btn-principal" ${abre(u)}>🗺️ ${l.length === 1 ? 'Abrir no Google Maps' : `Parte ${i + 1}: paradas ${i * POR_LINK + 1} a ${Math.min((i + 1) * POR_LINK, r.pontos.length)}`}</a>`).join('')}
    <ol class="lista rotas-prontas">${r.pontos.map((p, i) => `<li><div class="item"><b>${i + 1}. ${esc(p.nome)}</b></div><a class="rota-ver" ${abre(links([p])[0])}>Ir</a></li>`).join('')}</ol>
    <p class="dica">"Ir" abre só aquela parada. Use para seguir a rota do meio, depois de uma pausa longa.</p>
    <button type="button" class="btn-perigo" data-a="apagar">Apagar rota</button>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      $('[data-a=apagar]', form).onclick = async (e) => {
        if (e.target.dataset.ok !== '1') { e.target.dataset.ok = '1'; e.target.textContent = 'Toque de novo para apagar em todos os aparelhos'; return; }
        await db.del('rotas', id);
        fechar(); aviso('Rota apagada');
      };
    },
  });
}

function colar() {
  folha('Colar rota', `
    <label>Texto da rota <textarea name="texto" rows="9" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Nome da rota&#10;Lugar | -25.123456, -48.123456&#10;Lugar | -25.123456, -48.123456"></textarea></label>
    <p class="dica">Uma rota com o mesmo nome é atualizada.</p>`, {
    botao: 'Salvar rota',
    aoEnviar: async (fd) => {
      const rota = lerTexto(fd.get('texto'));
      const existia = await salvar(rota);
      aviso(`${rota.nome} ${existia ? 'atualizada' : 'salva'}: ${quantas(rota.pontos.length)}`);
      setTimeout(tela, 300); // depois que esta folha fechar
    },
  });
}

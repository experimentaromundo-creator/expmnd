// Minhas rotas: as paradas na ordem, com horário e o que fazer, e um botão que abre tudo no Google Maps.
// As rotas ficam no banco do aparelho (loja "rotas") e na sincronia com login. No código, que é público, só cifradas (entrega.js).
import * as db from './db.js';
import { linkGoogleMaps } from './rota.js';
import { receber } from './entrega.js';
import { $, folha, aviso, esc } from './ui.js';

const POR_LINK = 10; // o link do Google Maps leva até 9 paradas mais o destino

// Texto colado: a primeira linha é o nome; depois, uma parada por linha, com horário e o que fazer opcionais:
// "Lugar | -25.123456, -48.123456 | 08:40 | O que fazer". Com "a pé" no lugar da coordenada, aparece na lista e fica fora do Google Maps.
export function lerTexto(texto) {
  const linhas = String(texto || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (linhas.length < 2) throw new Error('Cole o texto inteiro: o nome da rota e uma parada por linha.');
  const [nome, ...resto] = linhas;
  if (nome.includes('|')) throw new Error('Falta o nome da rota na primeira linha.');
  const pontos = resto.map((l) => {
    const [lugar, coord, ...extras] = l.split('|').map((c) => c.trim());
    const m = coord?.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
    const aPe = /^a p[ée]$/i.test(coord || '');
    if (!lugar || (!m && !aPe) || (m && (Math.abs(m[1]) > 90 || Math.abs(m[2]) > 180))) throw new Error('Não entendi esta linha: ' + l);
    const hora = /^\d{1,2}:\d{2}$/.test(extras[0] || '') ? extras.shift() : '';
    return { nome: lugar, lat: m ? +m[1] : null, lon: m ? +m[2] : null, hora, nota: extras.filter(Boolean).join(' | ') };
  });
  if (!pontos.some((p) => p.lat != null)) throw new Error('A rota precisa de pelo menos uma parada com coordenada.');
  return { nome, pontos };
}

// O nome identifica a rota: colar outra com o mesmo nome atualiza a que existe, em todos os aparelhos
export const idDe = (nome) => 'rota-' + nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

export async function salvar({ nome, pontos }) {
  const id = idDe(nome), existia = !!(await db.get('rotas', id));
  await db.put('rotas', { id, nome, pontos, editado: Date.now() });
  return existia;
}

// Rota maior que um link é dividida; cada parte sai de onde o carro estiver
export function links(todos) {
  const partes = [], pontos = todos.filter((p) => p.lat != null);
  for (let i = 0; i < pontos.length; i += POR_LINK) partes.push(linkGoogleMaps(pontos.slice(i, i + POR_LINK), true));
  return partes;
}

const abre = (url) => `href="${esc(url)}" target="_blank" rel="noopener"`;
const quantas = (n) => `${n} ${n === 1 ? 'parada' : 'paradas'}`;

export async function tela() {
  await Promise.race([receber().catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))]); // sinal ruim não segura a tela
  const rotas = (await db.all('rotas')).filter((r) => r.pontos?.length).sort((a, b) => b.editado - a.editado);
  folha('Minhas rotas', `
    <ul class="lista rotas">${rotas.map((r) => `<li><button type="button" class="item" data-id="${esc(r.id)}"><b>🗺️ ${esc(r.nome)}</b><small>${quantas(r.pontos.length)}, na ordem</small></button></li>`).join('') || '<li>Nenhuma rota ainda.</li>'}</ul>
    <button type="button" class="btn-secundario" data-a="colar">📋 Colar rota</button>`, {
    semBotao: true,
    aoAbrir: (form, fechar) => {
      form.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => { fechar(); ver(b.dataset.id); }));
      $('[data-a=colar]', form).onclick = () => colar(fechar);
    },
  });
}

async function ver(id) {
  const r = await db.get('rotas', id);
  if (!r) return tela();
  const l = links(r.pontos);
  folha(r.nome, `
    ${l.map((u, i) => `<a class="btn-principal" ${abre(u)}>🗺️ ${l.length === 1 ? 'Abrir no Google Maps' : `Abrir a parte ${i + 1} de ${l.length}`}</a>`).join('')}
    <p class="dica">O Google Maps abre com as paradas na ordem, saindo de onde vocês estão. Depois é só tocar em Iniciar.</p>
    <ol class="lista rotas">${r.pontos.map((p, i) => `<li><div class="item"><b>${i + 1}. ${esc(p.nome)}</b>${p.nota ? `<span class="rota-nota">${esc(p.nota)}</span>` : ''}${p.hora ? `<small>Sugestão: por volta de ${esc(p.hora)}</small>` : ''}</div>${p.lat != null ? `<a class="rota-ir" aria-label="Ir para ${esc(p.nome)}" ${abre(links([p])[0])}>Ir</a>` : '<span class="rota-ape">a pé</span>'}</li>`).join('')}</ol>
    <p class="dica">"Ir" abre só aquela parada. Use para seguir a rota do meio, depois de uma pausa longa.</p>
    <p class="dica">No iPhone, com o Google Maps aberto, o EXPMND para de gravar o trajeto. Para gravar e navegar, use dois aparelhos.</p>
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

async function guardar(texto) {
  const rota = lerTexto(texto);
  const existia = await salvar(rota);
  aviso(`${rota.nome} ${existia ? 'atualizada' : 'salva'}: ${quantas(rota.pontos.length)}`);
}

// Se a rota já está copiada, um toque basta. Sem permissão ou com outro texto copiado, abre o campo.
async function colar(fechar) {
  try {
    const texto = await navigator.clipboard.readText();
    lerTexto(texto);
    await guardar(texto);
    fechar();
    return tela();
  } catch { fechar(); }
  folha('Colar rota', `
    <label>Texto da rota <textarea name="texto" rows="9" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Nome da rota&#10;Lugar | -25.123456, -48.123456 | 08:40 | O que fazer"></textarea></label>
    <p class="dica">Uma rota com o mesmo nome é atualizada.</p>`, {
    botao: 'Salvar rota',
    aoEnviar: async (fd) => { await guardar(fd.get('texto')); setTimeout(tela, 300); }, // depois que esta folha fechar
  });
}

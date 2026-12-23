// Conteúdo da área Agência: desce do banco protegido por login e fica salvo no aparelho.
// Usa um banco próprio (expmnd-agencia): não toca em viagens, pontos, itens nem fotos.
const NOME = 'expmnd-agencia';
let conexao = null, baixando = null, ultimaTentativa = 0;

function abrirBanco() {
  if (conexao) return conexao;
  conexao = new Promise((ok, erro) => {
    const r = indexedDB.open(NOME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('linhas', { keyPath: 'k' }); r.result.createObjectStore('config', { keyPath: 'k' }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { conexao = null; erro(r.error); };
  });
  return conexao;
}
async function todas(loja) {
  const b = await abrirBanco();
  return new Promise((ok, erro) => { const r = b.transaction(loja).objectStore(loja).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
}
async function gravar(linhas, config) {
  const b = await abrirBanco();
  return new Promise((ok, erro) => {
    const t = b.transaction(['linhas', 'config'], 'readwrite');
    for (const l of linhas) {
      const k = `${l.tipo}:${l.id}`;
      if (l.apagado || !l.dados) t.objectStore('linhas').delete(k);
      else t.objectStore('linhas').put({ k, tipo: l.tipo, dados: { ...l.dados, id: l.id } });
    }
    for (const c of config) t.objectStore('config').put(c);
    t.oncomplete = ok; t.onerror = t.onabort = () => erro(t.error);
  });
}

// Monta o que as telas usam. Sem nada baixado, devolve listas vazias.
export async function ler() {
  const linhas = await todas('linhas');
  const de = (tipo) => linhas.filter((l) => l.tipo === tipo).map((l) => l.dados);
  const naOrdem = (a, b) => (a.ordem ?? 9999) - (b.ordem ?? 9999);
  const recentes = (a, b) => String(b.data || '').localeCompare(String(a.data || '')) || naOrdem(a, b);
  const geral = de('pacote').find((p) => p.id === 'geral') || {};
  return {
    vazio: !linhas.length,
    baixadoEm: (await todas('config')).find((c) => c.k === 'baixadoEm')?.v ?? null,
    expedicao: geral.expedicao || '', pacote: geral.planos || [], fila: geral.fila || '',
    destinos: de('destino').sort(naOrdem), pdis: de('pdi').sort(naOrdem),
    reunioes: de('reuniao').sort(recentes), decisoes: de('decisao').sort(recentes),
  };
}

// Baixa só o que mudou. Falha em silêncio (devolve false): a sincronia das gravações não depende disto.
export function baixar(sb, { agora = false } = {}) {
  if (!sb || baixando || (!agora && Date.now() - ultimaTentativa < 60000)) return baixando || Promise.resolve(false);
  ultimaTentativa = Date.now();
  baixando = (async () => {
    let mudou = false;
    try {
      for (;;) {
        const desde = (await todas('config')).find((c) => c.k === 'ultimoPull')?.v;
        let q = sb.from('agencia').select('tipo,id,dados,apagado,atualizado').order('atualizado').limit(500);
        if (desde) q = q.gt('atualizado', desde);
        const { data, error } = await q;
        if (error) throw error;
        await gravar(data, [{ k: 'baixadoEm', v: Date.now() }, ...(data.length ? [{ k: 'ultimoPull', v: data[data.length - 1].atualizado }] : [])]);
        mudou ||= data.length > 0;
        if (data.length < 500) return mudou;
      }
    } catch { return mudou; } finally { baixando = null; }
  })();
  return baixando;
}

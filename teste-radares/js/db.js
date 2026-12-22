// Armazenamento local (IndexedDB). Tudo fica no aparelho e funciona sem internet.
const NOME = 'expmnd-teste-radares'; // separado do app de verdade
const VERSAO = 2;
const SINCRONIZAVEIS = ['viagens', 'itens', 'rotas', 'fotos'];
let aoMudarFila = () => {};
export function ouvirFila(fn) { aoMudarFila = fn; }
let _db;

export function abrir() {
  if (_db) return Promise.resolve(_db);
  return new Promise((res, rej) => {
    const r = indexedDB.open(NOME, VERSAO);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('viagens')) db.createObjectStore('viagens', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('pontos')) {
        const s = db.createObjectStore('pontos', { keyPath: 'k', autoIncrement: true });
        s.createIndex('viagem', 'v');
      }
      if (!db.objectStoreNames.contains('itens')) {
        const s = db.createObjectStore('itens', { keyPath: 'id' });
        s.createIndex('viagem', 'viagem');
      }
      if (!db.objectStoreNames.contains('fotos')) db.createObjectStore('fotos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('regioes')) db.createObjectStore('regioes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('rotas')) db.createObjectStore('rotas', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('config')) db.createObjectStore('config', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('fila')) db.createObjectStore('fila', { keyPath: 'k' });
    };
    r.onsuccess = () => { _db = r.result; res(_db); };
    r.onerror = () => rej(r.error);
  });
}

function req(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

// put/del marcam o registro na fila de sincronia (menos quando vem da nuvem)
export async function put(store, obj, { silencioso = false } = {}) {
  const db = await abrir();
  const r = await req(db.transaction(store, 'readwrite').objectStore(store).put(obj));
  if (!silencioso && SINCRONIZAVEIS.includes(store)) await enfileirar(store, obj.id, false);
  return r;
}
async function enfileirar(tabela, id, apagar) {
  const db = await abrir();
  await req(db.transaction('fila', 'readwrite').objectStore('fila').put({ k: `${tabela}:${id}`, tabela, id, apagar, t: Date.now() }));
  aoMudarFila();
}
export async function get(store, key) {
  const db = await abrir();
  return req(db.transaction(store).objectStore(store).get(key));
}
export async function putMuitos(store, objs) {
  const db = await abrir();
  const tx = db.transaction(store, 'readwrite');
  for (const o of objs) tx.objectStore(store).put(o);
  return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
}
export async function del(store, key, { silencioso = false } = {}) {
  const db = await abrir();
  const r = await req(db.transaction(store, 'readwrite').objectStore(store).delete(key));
  if (!silencioso && SINCRONIZAVEIS.includes(store)) await enfileirar(store, key, true);
  return r;
}
export async function all(store) {
  const db = await abrir();
  return req(db.transaction(store).objectStore(store).getAll());
}
export async function porIndice(store, indice, valor) {
  const db = await abrir();
  return req(db.transaction(store).objectStore(store).index(indice).getAll(valor));
}
export async function apagarPontos(viagemId) {
  const db = await abrir();
  const tx = db.transaction('pontos', 'readwrite');
  const idx = tx.objectStore('pontos').index('viagem');
  const keys = await req(idx.getAllKeys(viagemId));
  for (const k of keys) tx.objectStore('pontos').delete(k);
  return new Promise((res) => { tx.oncomplete = res; });
}
export async function cfg(k, padrao) {
  const r = await get('config', k);
  return r ? r.v : padrao;
}
export async function setCfg(k, v) { return put('config', { k, v }); }

export function novoId(prefixo = '') {
  return prefixo + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

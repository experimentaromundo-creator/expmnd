// Mapa: OpenFreeMap (vetorial, gratuito, com download offline permitido nos termos)
// e satélite Esri World Imagery (só online, como camada).
import * as db from './db.js';

const ESTILO = 'https://tiles.openfreemap.org/styles/liberty';
const CACHE = 'expmnd-teste-mapa-v1'; // separado do app de verdade
const CHAVE_TILE = 'https://expmnd.local/t/';
let modeloTile = null; // ex.: https://tiles.openfreemap.org/planet/20251210_001001_pt/{z}/{x}/{y}.pbf
export let map;

// Busca com cache: tenta a rede, guarda; sem rede, usa o que já foi guardado.
async function buscarGuardando(url, chave = url, preferirCache = false) {
  const cache = await caches.open(CACHE);
  if (preferirCache) {
    const hit = await cache.match(chave);
    if (hit) return hit;
  }
  try {
    const r = await fetch(url);
    if (r.ok) { cache.put(chave, r.clone()); return r; }
    throw new Error('HTTP ' + r.status);
  } catch (e) {
    const hit = await cache.match(chave);
    if (hit) return hit;
    throw e;
  }
}

function urlTile(z, x, y) {
  return modeloTile.replace('{z}', z).replace('{x}', x).replace('{y}', y);
}

function registrarProtocolos() {
  // Tiles vetoriais: chave sem a versão do planeta, para o mapa baixado continuar valendo
  maplibregl.addProtocol('expt', async (params) => {
    const [z, x, y] = params.url.replace('expt://', '').split('/').map(Number);
    const r = await buscarGuardando(urlTile(z, x, y), `${CHAVE_TILE}${z}/${x}/${y}`, true);
    return { data: await r.arrayBuffer() };
  });
  // Demais recursos do estilo (fontes, ícones, relevo)
  maplibregl.addProtocol('expc', async (params) => {
    const url = params.url.replace('expc://', 'https://');
    const r = await buscarGuardando(url, url, true);
    if (params.type === 'json') return { data: await r.json() };
    return { data: await r.arrayBuffer() };
  });
}

const embrulhar = (u) => (typeof u === 'string' ? u.replace('https://', 'expc://') : u);

async function montarEstilo() {
  const estilo = await (await buscarGuardando(ESTILO)).json();
  for (const [nome, src] of Object.entries(estilo.sources)) {
    if (src.url) {
      const tj = await (await buscarGuardando(src.url)).json();
      delete src.url;
      if (nome === 'openmaptiles') {
        modeloTile = tj.tiles[0];
        await db.setCfg('modeloTile', modeloTile);
        src.tiles = ['expt://{z}/{x}/{y}'];
      } else {
        src.tiles = tj.tiles.map(embrulhar);
      }
      src.minzoom = tj.minzoom ?? 0;
      src.maxzoom = tj.maxzoom ?? 14;
      if (tj.attribution) src.attribution = tj.attribution;
    } else if (src.tiles) {
      src.tiles = src.tiles.map(embrulhar);
    }
  }
  if (estilo.glyphs) estilo.glyphs = embrulhar(estilo.glyphs);
  if (typeof estilo.sprite === 'string') estilo.sprite = embrulhar(estilo.sprite);
  else if (Array.isArray(estilo.sprite)) estilo.sprite = estilo.sprite.map((s) => ({ ...s, url: embrulhar(s.url) }));

  // Satélite (Esri) como camada liga/desliga, abaixo dos nomes
  estilo.sources.satelite = {
    type: 'raster',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256, maxzoom: 19,
    attribution: 'Imagens © Esri, Maxar, Earthstar Geographics',
  };
  const primeiroTexto = estilo.layers.findIndex((l) => l.type === 'symbol');
  estilo.layers.splice(primeiroTexto, 0, {
    id: 'satelite', type: 'raster', source: 'satelite', layout: { visibility: 'none' },
  });
  return estilo;
}

export async function iniciar(el, centro) {
  registrarProtocolos();
  let estilo;
  try {
    estilo = await montarEstilo();
  } catch (e) {
    // Primeira abertura sem internet: mapa vazio, mas o app grava normalmente
    modeloTile = await db.cfg('modeloTile', null);
    estilo = { version: 8, sources: {}, layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#dfe6e3' } }] };
  }
  map = new maplibregl.Map({
    container: el, style: estilo, center: centro || [-47.9, -15.8], zoom: centro ? 13 : 3.5,
    attributionControl: { compact: true }, pitchWithRotate: false,
  });
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  await new Promise((r) => map.once('load', r));
  for (const id of ['trilha', 'trilha-vista', 'rota']) {
    map.addSource(id, { type: 'geojson', data: vazio() });
  }
  map.addLayer({ id: 'rota-borda', type: 'line', source: 'rota', paint: { 'line-color': '#0b3d91', 'line-width': 9, 'line-opacity': 0.5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  map.addLayer({ id: 'rota', type: 'line', source: 'rota', paint: { 'line-color': '#3d8bfd', 'line-width': 5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  map.addLayer({ id: 'trilha-vista', type: 'line', source: 'trilha-vista', paint: { 'line-color': '#8e44ad', 'line-width': 5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  map.addLayer({ id: 'trilha', type: 'line', source: 'trilha', paint: { 'line-color': '#e8833a', 'line-width': 5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
  return map;
}

export function vazio() { return { type: 'FeatureCollection', features: [] }; }
export function linha(coords) {
  return { type: 'FeatureCollection', features: coords.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [] };
}
export function desenhar(fonte, coords) {
  const s = map && map.getSource(fonte);
  if (s) s.setData(Array.isArray(coords) ? linha(coords) : coords);
}

export function alternarSatelite() {
  if (!map.getLayer('satelite')) return false;
  const ligado = map.getLayoutProperty('satelite', 'visibility') === 'visible';
  map.setLayoutProperty('satelite', 'visibility', ligado ? 'none' : 'visible');
  // No satélite, esconde preenchimentos e linhas para a imagem aparecer; mantém nomes e estradas principais
  for (const l of map.getStyle().layers) {
    if (l.id === 'satelite' || l.source !== 'openmaptiles') continue;
    if (l.type === 'fill' || l.type === 'fill-extrusion' || (l.type === 'line' && !/road|highway|transportation|bridge|tunnel/.test(l.id))) {
      map.setLayoutProperty(l.id, 'visibility', ligado ? 'visible' : 'none');
    }
  }
  return !ligado;
}

// ---------- Mapas offline ----------
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

export function tilesDaArea(bbox, zmin, zmax) {
  const [w, s, e, n] = bbox;
  const out = [];
  for (let z = zmin; z <= zmax; z++) {
    for (let x = lon2x(w, z); x <= lon2x(e, z); x++)
      for (let y = lat2y(n, z); y <= lat2y(s, z); y++) out.push(`${z}/${x}/${y}`);
  }
  return out;
}

// Corredor ao longo de uma rota: zoom baixo para a visão geral, zoom alto só perto da estrada
export function tilesDoTrajeto(coords, zmin = 5, zmax = 14) {
  const set = new Set();
  for (let z = zmin; z <= zmax; z++) {
    const folga = z >= 12 ? 1 : 0;
    let ult = null;
    const passo = Math.max(1, Math.floor(coords.length / 4000));
    for (let i = 0; i < coords.length; i += passo) {
      const [lon, lat] = coords[i];
      const x = lon2x(lon, z), y = lat2y(lat, z);
      const k = x + ',' + y;
      if (k === ult) continue;
      ult = k;
      for (let dx = -folga; dx <= folga; dx++) for (let dy = -folga; dy <= folga; dy++) set.add(`${z}/${x + dx}/${y + dy}`);
    }
  }
  return [...set];
}

// Limites dos termos do OpenFreeMap: até 3.000 tiles e 50 MB por download, 4 conexões.
export const MAX_TILES = 3000;
const MAX_BYTES = 48 * 1024 * 1024;

export async function baixarParte(lista, aoProgredir) {
  if (!modeloTile) modeloTile = await db.cfg('modeloTile', null);
  if (!modeloTile) throw new Error('Abra o mapa com internet uma vez antes de baixar.');
  const cache = await caches.open(CACHE);
  let i = 0, bytes = 0, feitos = 0, falhas = 0;
  const feitosLista = [];
  async function trabalhador() {
    while (i < lista.length && feitos < MAX_TILES && bytes < MAX_BYTES) {
      const t = lista[i++];
      const chave = CHAVE_TILE + t;
      if (await cache.match(chave)) { feitosLista.push(t); aoProgredir(++feitos, bytes); continue; }
      const [z, x, y] = t.split('/');
      try {
        const r = await fetch(urlTile(z, x, y));
        if (r.ok) {
          const b = await r.clone().arrayBuffer();
          bytes += b.byteLength;
          await cache.put(chave, r);
          feitosLista.push(t);
        } else falhas++;
      } catch { falhas++; }
      aoProgredir(++feitos, bytes);
    }
  }
  await Promise.all([trabalhador(), trabalhador(), trabalhador(), trabalhador()]);
  return { feitos: feitosLista, restantes: lista.slice(i), bytes, falhas };
}

export async function apagarTiles(tiles, manter) {
  const cache = await caches.open(CACHE);
  for (const t of tiles) if (!manter.has(t)) await cache.delete(CHAVE_TILE + t);
}

// Guarda fontes e ícones do estilo para o mapa ter nomes sem internet
export async function guardarFontes() {
  try {
    const estilo = await (await buscarGuardando(ESTILO)).json();
    const fontes = new Set();
    for (const l of estilo.layers) {
      const f = l.layout && l.layout['text-font'];
      if (Array.isArray(f) && typeof f[0] === 'string') fontes.add(f.join(','));
    }
    const faixas = ['0-255', '256-511', '8192-8447'];
    const urls = [];
    for (const f of fontes) for (const fx of faixas) urls.push(estilo.glyphs.replace('{fontstack}', f).replace('{range}', fx));
    if (typeof estilo.sprite === 'string') for (const suf of ['.json', '.png', '@2x.json', '@2x.png']) urls.push(estilo.sprite + suf);
    await Promise.all(urls.map((u) => buscarGuardando(u).catch(() => null)));
  } catch { /* sem internet agora */ }
}

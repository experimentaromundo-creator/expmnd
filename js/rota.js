// Traçar rota (OSRM com dados do OpenStreetMap), busca de lugares (Nominatim)
// e link para conferir no Google Maps.
import { dist } from './gravacao.js';

const SERVIDORES = [
  'https://router.project-osrm.org/route/v1/driving/',
  'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
];

export async function buscarLugar(texto) {
  const u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=pt-BR&q=' + encodeURIComponent(texto);
  const r = await fetch(u);
  if (!r.ok) throw new Error('Busca indisponível agora');
  const lista = await r.json();
  return lista.map((l) => ({ nome: l.display_name, lon: +l.lon, lat: +l.lat }));
}

export async function tracar(pontos) {
  const coords = pontos.map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  let erro;
  for (const s of SERVIDORES) {
    try {
      const r = await fetch(`${s}${coords}?overview=full&geometries=geojson&steps=true`);
      const j = await r.json();
      if (j.code !== 'Ok') throw new Error(j.message || j.code);
      const rt = j.routes[0];
      const passos = [];
      for (const leg of rt.legs) for (const st of leg.steps) {
        passos.push({ lon: st.maneuver.location[0], lat: st.maneuver.location[1], texto: instrucao(st), dist: st.distance });
      }
      return { coords: rt.geometry.coordinates, km: rt.distance / 1000, seg: rt.duration, passos };
    } catch (e) { erro = e; }
  }
  throw new Error('Não consegui traçar a rota agora (' + (erro?.message || 'sem internet') + ').');
}

const DIRECAO = {
  left: 'à esquerda', right: 'à direita', 'slight left': 'levemente à esquerda', 'slight right': 'levemente à direita',
  'sharp left': 'fechado à esquerda', 'sharp right': 'fechado à direita', straight: 'em frente', uturn: 'faça o retorno',
};
function instrucao(st) {
  const m = st.maneuver, via = st.name || st.ref || '';
  const dir = DIRECAO[m.modifier] || '';
  const em = via ? ` na ${via}` : '';
  switch (m.type) {
    case 'depart': return `Saia${em}`;
    case 'arrive': return 'Chegada ao destino';
    case 'roundabout': case 'rotary': return `Na rotatória, pegue a ${m.exit || ''}ª saída${em}`;
    case 'merge': return `Entre ${dir}${em}`;
    case 'on ramp': return `Pegue o acesso ${dir}${em}`;
    case 'off ramp': return `Pegue a saída ${dir}${em}`;
    case 'fork': return `Na bifurcação, mantenha-se ${dir}${em}`;
    case 'end of road': return `No fim da via, vire ${dir}${em}`;
    case 'continue': case 'new name': return `Siga ${dir}${em}`;
    default: return m.modifier === 'uturn' ? 'Faça o retorno' : `Vire ${dir}${em}`;
  }
}

// Progresso ao longo da rota: distância acumulada de cada ponto e de cada manobra
const cacheRota = new WeakMap();
function preparar(rota) {
  let c = cacheRota.get(rota);
  if (c) return c;
  const acum = [0];
  for (let i = 1; i < rota.coords.length; i++) acum.push(acum[i - 1] + dist(rota.coords[i - 1], rota.coords[i]));
  const total = acum[acum.length - 1] || 1;
  let j = 0;
  const passos = rota.passos.map((p) => {
    // a manobra fica no ponto da linha mais próximo dela, procurando adiante
    let melhor = Infinity, idx = j;
    for (let k = j; k < rota.coords.length; k++) {
      const d = dist(rota.coords[k], [p.lon, p.lat]);
      if (d < melhor) { melhor = d; idx = k; }
      if (melhor < 5) break;
    }
    j = idx;
    return { ...p, em: acum[idx] };
  });
  c = { acum, total, passos, ultimo: 0 };
  cacheRota.set(rota, c);
  return c;
}

// Onde estamos na rota, próxima manobra e chegada
export function progresso(rota, pos) {
  if (!rota || !pos || !rota.coords?.length) return null;
  const c = preparar(rota);
  const aqui = [pos.lon, pos.lat];
  const n = rota.coords.length;
  let melhor = Infinity, idx = c.ultimo;
  const busca = (a, b) => { for (let k = Math.max(0, a); k < Math.min(n, b); k++) { const d = dist(aqui, rota.coords[k]); if (d < melhor) { melhor = d; idx = k; } } };
  busca(c.ultimo - 30, c.ultimo + 800);
  if (melhor > 300) busca(0, n); // saiu da janela: procura na rota toda
  c.ultimo = idx;
  const feito = c.acum[idx];
  const restante = Math.max(0, c.total - feito);
  const prox = c.passos.find((p) => p.em > feito + 15) || c.passos[c.passos.length - 1];
  const segRestantes = (rota.seg || 0) * (restante / c.total);
  return {
    texto: prox.texto,
    metros: Math.max(0, prox.em - feito),
    restanteKm: restante / 1000,
    segRestantes,
    chegada: new Date(Date.now() + segRestantes * 1000),
    foraDaRota: melhor > 150,
  };
}

// Google Maps aceita até 9 paradas no link
export function linkGoogleMaps(pontos, usarMinhaLocal) {
  const f = (p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
  const dest = pontos[pontos.length - 1];
  const meio = pontos.slice(usarMinhaLocal ? 0 : 1, -1).slice(0, 9);
  let u = `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${f(dest)}`;
  if (!usarMinhaLocal) u += `&origin=${f(pontos[0])}`;
  if (meio.length) u += `&waypoints=${meio.map(f).join('%7C')}`;
  return u;
}
export function linkLugarGoogle(lat, lon) {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;
}

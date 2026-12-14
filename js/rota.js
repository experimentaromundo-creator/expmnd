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

// Próxima manobra a partir da posição atual
export function proximaManobra(rota, pos) {
  if (!rota || !pos) return null;
  const aqui = [pos.lon, pos.lat];
  let iMaisPerto = 0, melhor = Infinity;
  rota.passos.forEach((p, i) => {
    const d = dist(aqui, [p.lon, p.lat]);
    if (d < melhor) { melhor = d; iMaisPerto = i; }
  });
  // se já passou pela mais próxima (menos de 30 m), mostra a seguinte
  const i = melhor < 30 ? iMaisPerto + 1 : iMaisPerto;
  const p = rota.passos[Math.min(i, rota.passos.length - 1)];
  return { texto: p.texto, metros: dist(aqui, [p.lon, p.lat]) };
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

// GPS, gravação da trilha, estatísticas e percepção de paradas.
import * as db from './db.js';

export const R = 6371000;
export function dist(a, b) {
  const toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR, dLon = (b[0] - a[0]) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

const VEL_MOVIMENTO = 5 / 3.6;   // acima de 5 km/h conta como em movimento
const PRECISAO_MAX = 50;          // descarta leituras com erro maior que 50 m
const PARADA_RAIO = 60;           // parado = dentro de 60 m
const PARADA_TEMPO = 4 * 60e3;    // por 4 minutos

export const estado = {
  pos: null,          // última posição {lon, lat, vel (m/s), prec, t, rumo}
  viagem: null,       // viagem em gravação
  pausado: false,
  coords: [],         // trilha da viagem atual [lon, lat]
  ultimoPonto: null,
  parada: null,       // {lon, lat, desde, perguntado}
};

let watchId = null;
let wakeLock = null;
const ouvintes = { pos: [], parada: [], gap: [] };
export function on(ev, fn) { ouvintes[ev].push(fn); }
const emitir = (ev, ...a) => ouvintes[ev].forEach((f) => f(...a));

export function iniciarGPS() {
  if (watchId !== null || !('geolocation' in navigator)) return;
  watchId = navigator.geolocation.watchPosition(aoPosicionar, (e) => emitir('pos', null, e), {
    enableHighAccuracy: true, maximumAge: 0, timeout: 30000,
  });
}

async function manterTelaLigada(ligar) {
  try {
    if (ligar && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
    } else if (!ligar && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* sem suporte */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && estado.viagem && !estado.pausado) manterTelaLigada(true);
});

function aoPosicionar(p) {
  const c = p.coords;
  const pos = {
    lon: c.longitude, lat: c.latitude, prec: c.accuracy, alt: c.altitude,
    vel: c.speed != null && c.speed >= 0 && c.speed < 70 ? c.speed : null, rumo: c.heading, t: p.timestamp,
  };
  if (estado.pos && pos.vel == null) {
    const d = dist([estado.pos.lon, estado.pos.lat], [pos.lon, pos.lat]);
    const dt = (pos.t - estado.pos.t) / 1000;
    if (dt >= 1 && dt < 30 && d / dt < 70) pos.vel = d / dt;
  }
  // iPhone às vezes não informa o rumo: calcula pela direção do movimento
  if ((pos.rumo == null || Number.isNaN(pos.rumo)) && estado.pos) {
    const d = dist([estado.pos.lon, estado.pos.lat], [pos.lon, pos.lat]);
    if (d > 8) {
      const toR = Math.PI / 180, l1 = estado.pos.lat * toR, l2 = pos.lat * toR, dl = (pos.lon - estado.pos.lon) * toR;
      const y = Math.sin(dl) * Math.cos(l2), x = Math.cos(l1) * Math.sin(l2) - Math.sin(l1) * Math.cos(l2) * Math.cos(dl);
      pos.rumo = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    } else pos.rumo = estado.pos.rumo ?? null;
  }
  estado.pos = pos;
  if (estado.viagem && !estado.pausado && pos.prec <= PRECISAO_MAX) registrar(pos);
  percebeParada(pos);
  emitir('pos', pos);
}

async function registrar(pos) {
  const v = estado.viagem;
  const s = v.stats;
  const atual = [pos.lon, pos.lat];
  const ult = estado.ultimoPonto;
  if (ult) {
    const d = dist([ult.lon, ult.lat], atual);
    const dt = (pos.t - ult.t) / 1000;
    if (d < Math.max(5, pos.prec / 2) && (pos.vel ?? 0) < VEL_MOVIMENTO) return; // ruído parado
    const velSeg = dt > 0 ? d / dt : 0;
    if (velSeg > 70) return; // salto impossível (mais de 250 km/h)
    s.dist += d;
    if (velSeg >= VEL_MOVIMENTO || (pos.vel ?? 0) >= VEL_MOVIMENTO) s.mov += dt;
    if (dt > 120) emitir('gap', Math.round(dt / 60), d); // tela apagou ou perdeu sinal
  }
  if (pos.vel != null && pos.prec <= 25) s.max = Math.max(s.max, pos.vel);
  if (pos.alt != null) {
    if (s.altMin == null || pos.alt < s.altMin) s.altMin = pos.alt;
    if (s.altMax == null || pos.alt > s.altMax) s.altMax = pos.alt;
  }
  s.fim = pos.t;
  estado.ultimoPonto = pos;
  estado.coords.push(atual);
  await db.put('pontos', { v: v.id, lon: pos.lon, lat: pos.lat, t: pos.t, vel: pos.vel, alt: pos.alt, prec: Math.round(pos.prec) });
  await db.put('viagens', v);
}

// Percepção de parada: 4 min dentro de 60 m depois de ter andado. Pergunta uma vez por lugar.
function percebeParada(pos) {
  if (!estado.viagem || estado.pausado) { estado.parada = null; return; }
  const p = estado.parada;
  if (!p || dist([p.lon, p.lat], [pos.lon, pos.lat]) > PARADA_RAIO) {
    estado.parada = { lon: pos.lon, lat: pos.lat, desde: pos.t, perguntado: false };
    return;
  }
  if (!p.perguntado && pos.t - p.desde >= PARADA_TEMPO && estado.viagem.stats.dist > 500) {
    p.perguntado = true;
    emitir('parada', p);
  }
}

export async function comecar(nome) {
  const agora = Date.now();
  const v = {
    id: db.novoId('v'), nome, inicio: agora, status: 'gravando',
    stats: { dist: 0, mov: 0, max: 0, fim: agora, altMin: null, altMax: null },
    consumo: null,
  };
  estado.viagem = v; estado.pausado = false; estado.coords = []; estado.ultimoPonto = null; estado.parada = null;
  await db.put('viagens', v);
  await db.setCfg('viagemAtiva', v.id);
  manterTelaLigada(true);
  iniciarGPS();
  return v;
}

export async function retomarSalva() {
  const id = await db.cfg('viagemAtiva', null);
  if (!id) return null;
  const v = await db.get('viagens', id);
  if (!v || v.status === 'finalizada') return null;
  const pts = await db.porIndice('pontos', 'viagem', id);
  pts.sort((a, b) => a.t - b.t);
  estado.viagem = v;
  estado.pausado = v.status === 'pausada';
  estado.coords = pts.map((p) => [p.lon, p.lat]);
  estado.ultimoPonto = pts.length ? pts[pts.length - 1] : null;
  if (!estado.pausado) manterTelaLigada(true);
  iniciarGPS();
  return v;
}

export async function pausar(p) {
  if (!estado.viagem) return;
  estado.pausado = p;
  estado.viagem.status = p ? 'pausada' : 'gravando';
  if (!p) estado.ultimoPonto = null; // não liga o ponto da pausa ao da volta
  manterTelaLigada(!p);
  await db.put('viagens', estado.viagem);
}

export async function finalizar(consumo) {
  const v = estado.viagem;
  if (!v) return null;
  v.status = 'finalizada';
  v.consumo = consumo;
  v.stats.fim = v.stats.fim || Date.now();
  await db.put('viagens', v);
  await db.setCfg('viagemAtiva', null);
  estado.viagem = null; estado.coords = []; estado.ultimoPonto = null; estado.parada = null;
  manterTelaLigada(false);
  return v;
}

// ---------- Números para mostrar ----------
export function resumo(v) {
  const s = v.stats;
  const total = Math.max(0, ((s.fim || Date.now()) - v.inicio) / 1000);
  return {
    km: s.dist / 1000,
    total,
    mov: s.mov,
    mediaMov: s.mov > 0 ? (s.dist / s.mov) * 3.6 : 0,
    mediaGeral: total > 0 ? (s.dist / total) * 3.6 : 0,
    max: s.max * 3.6,
  };
}
export function hms(seg) {
  seg = Math.round(seg);
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60);
  return h ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
}

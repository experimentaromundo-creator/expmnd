// Só na página de teste: um passeio simulado por dois radares reais da base (Rodovia Anhanguera, SP).
import * as G from './gravacao.js';
import * as Rd from './radares.js';
import { $, aviso, bipe } from './ui.js';

const A = { lat: -22.1015, lon: -47.4147 };      // 110 km/h, DER-SP
const B = { lat: -22.09423, lon: -47.41749 };    // sem velocidade na base
const KMH = 100, RUMO = 340;
let relogio = null;

export function iniciarTeste(aoPosicionar) {
  const botao = $('#t-simular');
  const parar = () => { clearInterval(relogio); relogio = null; botao.textContent = '▶ Simular'; };
  botao.onclick = () => {
    if (relogio) { parar(); return; }
    bipe(1, 660); // o iPhone só libera o som depois de um toque
    botao.textContent = '■ Parar';
    aviso('Passeio simulado a 100 km/h. O primeiro radar aparece em poucos segundos.');
    const dLat = B.lat - A.lat, dLon = B.lon - A.lon, metros = 855;
    let m = -750;
    const passo = async () => {
      const f = m / metros;
      const pos = { lat: A.lat + dLat * f, lon: A.lon + dLon * f, vel: KMH / 3.6, rumo: RUMO, prec: 5, alt: null, t: Date.now() };
      G.estado.pos = pos;
      await aoPosicionar(pos);
      m += KMH / 3.6;
      if (m > metros + 700) { parar(); G.estado.pos = { ...pos, vel: 0 }; await aoPosicionar(G.estado.pos); aviso('Fim do passeio. Toque em Simular para repetir.'); }
    };
    passo();
    relogio = setInterval(passo, 1000);
  };
  $('#t-gps').onclick = () => { parar(); Rd.fecharPergunta(); G.iniciarGPS(); aviso('GPS ligado nesta página de teste'); };
}

// Pequenos componentes de tela: folha inferior, aviso rápido e bipe.
const $ = (s, el = document) => el.querySelector(s);
export { $ };

export function esc(s) {
  return String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
}

let fecharAtual = null;
export function folha(titulo, html, { aoAbrir, aoEnviar, botao = 'Salvar', semBotao = false, aoFechar } = {}) {
  const fundo = $('#folha-fundo');
  const el = $('#folha');
  el.innerHTML = `
    <div class="folha-topo"><h2>${esc(titulo)}</h2><button type="button" class="fechar" aria-label="Fechar">✕</button></div>
    <form class="folha-corpo" novalidate>${html}
      ${semBotao ? '' : `<button type="submit" class="btn-principal">${esc(botao)}</button>`}
    </form>`;
  fundo.hidden = false;
  requestAnimationFrame(() => { if (fecharAtual === fechar) el.classList.add('aberta'); }); // fechada antes de aparecer: não reabre
  const fechar = () => {
    el.classList.remove('aberta'); fundo.hidden = true; fecharAtual = null;
    if (aoFechar) aoFechar();
  };
  fecharAtual = fechar;
  $('.fechar', el).onclick = fechar;
  fundo.onclick = fechar;
  const form = $('form', el);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!aoEnviar) return fechar();
    const btn = $('.btn-principal', form);
    if (btn) btn.disabled = true;
    try {
      const r = await aoEnviar(new FormData(form), form);
      if (r !== false) fechar();
    } catch (err) {
      aviso(err.message || String(err), 'erro');
    } finally { if (btn) btn.disabled = false; }
  };
  if (aoAbrir) aoAbrir(form, fechar);
  return fechar;
}
export function fecharFolha() { if (fecharAtual) fecharAtual(); }

let timer;
export function aviso(texto, tipo = '') {
  const t = $('#toast');
  t.textContent = texto;
  t.className = 'toast visivel ' + tipo;
  clearTimeout(timer);
  timer = setTimeout(() => (t.className = 'toast'), tipo === 'erro' ? 6000 : 3500);
}

let audio;
export function bipe(vezes = 2, freq = 880) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < vezes; i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = freq; o.connect(g); g.connect(audio.destination);
      const t0 = audio.currentTime + i * 0.25;
      g.gain.setValueAtTime(0.25, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
      o.start(t0); o.stop(t0 + 0.21);
    }
  } catch { /* sem áudio */ }
}
// iOS só libera áudio depois de um toque do usuário
document.addEventListener('touchend', () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} }, { once: true });

export function num(v) {
  if (v == null || v === '') return null;
  const n = parseFloat(String(v).replace(/\./g, (m, i, s) => (s.includes(',') ? '' : m)).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

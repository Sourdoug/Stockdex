// Mise en forme des nombres et petits graphiques pour les messages Discord.
const COIN = '💵';

const money = (n) => `${Math.floor(n).toLocaleString('fr-FR')} ${COIN}`;

/** Prix lisible quel que soit son ordre de grandeur (2 décimales, ou 4 chiffres significatifs sous 1). */
function price(p) {
  if (p >= 1) return p.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return p.toLocaleString('fr-FR', { maximumSignificantDigits: 4 });
}

const pct = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const trend = (x) => (x > 0.005 ? '📈' : x < -0.005 ? '📉' : '➖');
const qty = (q) => q.toLocaleString('fr-FR', { maximumFractionDigits: 4 });

const BARS = '▁▂▃▄▅▆▇█';

/** Mini-graphique en caractères : `points` valeurs réparties sur tout l'historique. */
function sparkline(history, points = 24) {
  if (!history.length) return '';
  const step = Math.max(1, history.length / points);
  const sample = [];
  for (let i = 0; i < history.length; i += step) sample.push(history[Math.floor(i)]);
  sample[sample.length - 1] = history[history.length - 1];
  const min = Math.min(...sample);
  const max = Math.max(...sample);
  if (max - min < max * 1e-6) return BARS[3].repeat(sample.length);
  return sample.map((v) => BARS[Math.round(((v - min) / (max - min)) * (BARS.length - 1))]).join('');
}

function duration(ms) {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h} h ${String(m).padStart(2, '0')}`;
  if (m) return `${m} min`;
  return `${s} s`;
}

module.exports = { COIN, money, price, pct, trend, qty, sparkline, duration };

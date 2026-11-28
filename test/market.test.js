const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../src/market');
const { ASSET_BY_ID } = require('../src/data/assets');

/** Générateur pseudo-aléatoire reproductible. */
function seeded(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
const constant = (v) => () => v;

test('acheter puis revendre la même quantité est neutre avant frais', () => {
  const market = M.createMarket(0);
  const a = M.getAsset(market, 'NEBM');
  const buy = M.quoteBuy(a, 200);
  const sell = M.quoteSell({ ...a, price: buy.newPrice }, 200);
  assert.ok(Math.abs(buy.cost - sell.proceeds) < 1e-6);
  assert.ok(buy.newPrice > a.price);
  // Avec les frais, l'aller-retour fait perdre de l'argent.
  assert.ok(sell.total < buy.total);
});

test('maxBuyQty ne dépasse jamais le budget, frais compris', () => {
  const market = M.createMarket(0);
  for (const id of ['NEBM', 'FSH', 'MEME', 'STB']) {
    const a = M.getAsset(market, id);
    for (const cash of [50, 1_000, 123_456]) {
      const q = M.maxBuyQty(a, cash);
      if (q > 0) assert.ok(M.quoteBuy(a, q).total <= cash + 1e-6, `${id} ${cash}`);
    }
  }
});

test('les actions se négocient à l\'unité, les cryptos à 4 décimales', () => {
  const market = M.createMarket(0);
  assert.equal(M.roundQty(M.getAsset(market, 'NEBM'), 3.9), 3);
  assert.equal(M.roundQty(M.getAsset(market, 'ETN'), 0.123456), 0.1234);
});

test('les cours restent positifs et raisonnables sur deux semaines', () => {
  const market = M.createMarket(0);
  const rng = seeded(7);
  for (let i = 0; i < 144 * 14; i++) M.tick(market, { rng, now: i * M.TICK_MS });
  for (const [id, s] of Object.entries(market.assets)) {
    const base = ASSET_BY_ID[id].base;
    assert.ok(s.price > 0 && Number.isFinite(s.price), id);
    if (!ASSET_BY_ID[id].meme) assert.ok(s.price > base / 30 && s.price < base * 30, `${id} ${s.price}`);
    assert.ok(s.history.length <= M.HISTORY);
  }
  const stb = market.assets.STB.price;
  assert.ok(stb >= 0.98 && stb <= 1.02);
});

test('rug pull : la memecoin repart à zéro sous un nouveau nom', () => {
  const market = M.createMarket(0);
  market.assets.MEME.price = 1;
  const events = M.tick(market, { rng: constant(0.0001), now: 1 });
  const rug = events.find((e) => e.type === 'rug');
  assert.ok(rug);
  assert.equal(rug.oldName, 'MiaouCoin');
  assert.equal(market.assets.MEME.name, 'OuafCoin');
  assert.equal(market.assets.MEME.price, ASSET_BY_ID.MEME.base);
  assert.equal(M.getAsset(market, 'MEME').name, 'OuafCoin');
  assert.ok(market.news.some((n) => /RUG PULL/.test(n.text)));
});

test('une nouvelle fait bouger le cours et est enregistrée', () => {
  const market = M.createMarket(0);
  // rng ≈ 0,03 : pas de rug (0,002), mais une nouvelle (0,04).
  const events = M.tick(market, { rng: constant(0.03), now: 1 });
  const news = events.find((e) => e.type === 'news');
  assert.ok(news);
  assert.ok(market.news.some((n) => n.id === news.id));
  assert.notEqual(news.change, 0);
});

test('normalizeMarket ajoute les actifs manquants d\'une ancienne sauvegarde', () => {
  const old = M.createMarket(0);
  delete old.assets.AQUA;
  delete old.outbox;
  const market = M.normalizeMarket(JSON.parse(JSON.stringify(old)));
  assert.ok(market.assets.AQUA);
  assert.deepEqual(market.outbox, []);
});

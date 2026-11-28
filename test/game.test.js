const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../src/game');
const M = require('../src/market');
const { ECONOMY, UPGRADES } = require('../src/data/company');

const HOUR = 3_600_000;
const NO_LUCK = () => 0.99; // ni coup de pub, ni contrôle fiscal

function richPlayer(id = 'u1', coins = 1_000_000) {
  const p = game.createPlayer(id);
  p.coins = coins;
  return p;
}

test('un nouveau joueur commence avec le capital de départ', () => {
  const p = game.createPlayer('u1');
  assert.equal(p.coins, ECONOMY.startingCoins);
  assert.equal(p.company, null);
});

test('fonder : nom nettoyé, une seule entreprise par joueur', () => {
  const p = game.createPlayer('u1');
  assert.equal(game.found(p, '@everyone **Pizzas**', 0).company.name, 'everyone Pizzas');
  assert.equal(game.found(p, 'Autre', 0).ok, false);
  assert.equal(game.found(game.createPlayer('u2'), ' ', 0).ok, false);
});

test('les revenus s\'accumulent puis plafonnent selon les locaux', () => {
  const p = game.createPlayer('u1');
  game.found(p, 'Test', 0);
  const c = p.company;
  game.accrue(c, HOUR);
  assert.equal(Math.round(c.pending), UPGRADES.employes.tiers[0].revenue);
  game.accrue(c, 100 * HOUR);
  assert.equal(c.pending, game.cashCapacity(c));
});

test('encaisser verse la caisse, puis la caisse est vide', () => {
  const p = game.createPlayer('u1');
  game.found(p, 'Test', 0);
  const res = game.collect(p, { rng: NO_LUCK, now: 2 * HOUR });
  assert.equal(res.ok, true);
  assert.equal(res.amount, 80);
  assert.equal(p.coins, ECONOMY.startingCoins + 80);
  assert.equal(game.collect(p, { rng: NO_LUCK, now: 2 * HOUR }).ok, false);
});

test('coup de pub et contrôle fiscal', () => {
  const p = game.createPlayer('u1');
  game.found(p, 'Test', 0);
  const res = game.collect(p, { rng: () => 0, now: 2 * HOUR }); // tout se déclenche
  assert.equal(res.bonus, 40);
  assert.ok(res.audit > 0);
  assert.equal(p.stats.audits, 1);
});

test('améliorer : paie, monte d\'un niveau, et refuse sans argent', () => {
  const p = game.createPlayer('u1');
  game.found(p, 'Test', 0);
  p.coins = 2_000;
  const res = game.upgrade(p, 'employes', 0);
  assert.equal(res.ok, true);
  assert.equal(p.company.levels.employes, 1);
  assert.equal(p.coins, 500);
  assert.equal(game.upgrade(p, 'employes', 0).ok, false);
  assert.equal(game.upgrade(p, 'inconnu', 0).ok, false);
});

test('travailler : un salaire puis un temps d\'attente', () => {
  const p = game.createPlayer('u1');
  const res = game.work(p, { rng: () => 0, now: 0 });
  assert.equal(res.pay, ECONOMY.workPay[0]);
  const again = game.work(p, { rng: () => 0, now: 1000 });
  assert.equal(again.ok, false);
  assert.ok(again.remainingMs > 0);
  assert.equal(game.work(p, { rng: () => 0, now: ECONOMY.workCooldownMs }).ok, true);
});

test('acheter et vendre : solde, position, plus-value', () => {
  const market = M.createMarket(0);
  const p = richPlayer();
  const start = p.coins;
  const buy = game.buy(p, market, 'DORV', 10);
  assert.equal(buy.ok, true);
  assert.equal(p.holdings.DORV.qty, 10);
  assert.ok(p.coins < start);
  assert.ok(market.assets.DORV.price > 40);

  const sell = game.sell(p, market, 'DORV', 'max');
  assert.equal(sell.ok, true);
  assert.equal(p.holdings.DORV, undefined);
  assert.ok(sell.profit < 0); // aller-retour immédiat = frais perdus
  assert.ok(p.coins < start && p.coins > start - 10);
});

test('acheter : quantités invalides, budget insuffisant, ordre trop gros', () => {
  const market = M.createMarket(0);
  const poor = richPlayer('u1', 10);
  assert.equal(game.buy(poor, market, 'NEBM', 1).ok, false);
  assert.equal(game.buy(poor, market, 'NEBM', 'max').ok, false);
  const p = richPlayer('u2', 1e12);
  assert.equal(game.buy(p, market, 'NEBM', 0.5).ok, false);
  assert.equal(game.buy(p, market, 'NEBM', -3).ok, false);
  assert.match(game.buy(p, market, 'NEBM', 1e6).error, /trop gros/);
  assert.equal(game.buy(p, market, 'ZZZZ', 1).ok, false);
  // « max » respecte la taille maximale d'un ordre
  const max = game.buy(p, market, 'NEBM', 'max');
  assert.equal(max.ok, true);
  assert.equal(max.quote.qty, M.maxOrderQty(M.getAsset(M.createMarket(0), 'NEBM')));
});

test('cryptos : fractions de jetons', () => {
  const market = M.createMarket(0);
  const p = richPlayer();
  assert.equal(game.buy(p, market, 'FSH', 0.25).ok, true);
  assert.equal(game.sell(p, market, 'FSH', 0.1).ok, true);
  assert.equal(p.holdings.FSH.qty, 0.15);
  assert.equal(game.sell(p, market, 'FSH', 1).ok, false);
});

test('rug pull : les détenteurs de la memecoin perdent tout', () => {
  const market = M.createMarket(0);
  const p = richPlayer();
  game.buy(p, market, 'MEME', 1000);
  const events = game.tickAll(market, [p], { rng: () => 0.0001, now: 1 });
  const rug = events.find((e) => e.type === 'rug');
  assert.equal(rug.losers, 1);
  assert.equal(p.holdings.MEME, undefined);
});

test('dividendes quotidiens versés au changement de jour', () => {
  const market = M.createMarket(Date.UTC(2026, 0, 1, 23));
  const p = richPlayer();
  game.buy(p, market, 'DORV', 100);
  const before = p.coins;
  const events = game.tickAll(market, [p], { rng: () => 0.5, now: Date.UTC(2026, 0, 2, 0, 5) });
  assert.ok(events.some((e) => e.type === 'dividends'));
  assert.ok(p.coins > before);
  assert.ok(p.stats.dividends > 0);
  // Pas deux fois le même jour
  const after = p.coins;
  game.tickAll(market, [p], { rng: () => 0.5, now: Date.UTC(2026, 0, 2, 0, 15) });
  assert.equal(p.coins, after);
});

test('entrée en bourse : conditions, levée de fonds, code unique', () => {
  const market = M.createMarket(0);
  const p = richPlayer();
  assert.equal(game.ipo(p, market, 0).ok, false); // pas d'entreprise
  game.found(p, 'Nébula Pizzas', 0);
  assert.match(game.ipo(p, market, 0).error, /trop petite/);
  for (let i = 0; i < ECONOMY.ipoMinEmployes; i++) game.upgrade(p, 'employes', 0);
  const coins = p.coins;
  const res = game.ipo(p, market, 0);
  assert.equal(res.ok, true);
  assert.equal(res.ticker, 'NEBU');
  assert.equal(p.coins, coins + res.raise);
  assert.ok(M.getAsset(market, 'NEBU'));
  assert.equal(game.ipo(p, market, 0).ok, false); // déjà cotée
  assert.equal(market.outbox[0].type, 'ipo');

  // Une autre entreprise au nom proche reçoit un code différent
  assert.equal(game.makeTicker('Nebula Burgers', market), 'NEB1');
});

test('entreprise cotée : actions limitées et dividendes aux actionnaires', () => {
  const market = M.createMarket(0);
  const founder = richPlayer('f');
  game.found(founder, 'Gros Bras', 0);
  for (let i = 0; i < ECONOMY.ipoMinEmployes; i++) game.upgrade(founder, 'employes', 0);
  const { ticker } = game.ipo(founder, market, 0);

  const investor = richPlayer('i', 1e9);
  const players = [founder, investor];
  // 1000 actions au total : impossible d'en acheter plus
  assert.equal(game.buy(investor, market, ticker, 250, players).ok, true);
  assert.equal(game.buy(investor, market, ticker, 250, players).ok, true);
  assert.equal(game.buy(investor, market, ticker, 250, players).ok, true);
  assert.match(game.buy(investor, market, ticker, 251, players).error, /reste que \*\*250\*\*/);
  const max = game.buy(investor, market, ticker, 'max', players);
  assert.equal(max.quote.qty, 250);
  assert.equal(game.buy(investor, market, ticker, 1, players).ok, false);

  // Le fondateur encaisse : 25 % repartent vers l'investisseur (qui a 100 % des actions)
  const before = investor.coins;
  const res = game.collect(founder, { rng: NO_LUCK, now: 2 * HOUR, players });
  assert.equal(res.payout, Math.round(res.gross * ECONOMY.ipoDividend * 100) / 100);
  assert.equal(res.holderCount, 1);
  assert.ok(Math.abs(investor.coins - before - res.payout) < 0.02);
});

test('le cours d\'une entreprise inactive est divisé par deux', () => {
  const p = richPlayer();
  game.found(p, 'Dormeur', 0);
  const active = game.ipoAnchor(p.company, HOUR);
  const inactive = game.ipoAnchor(p.company, ECONOMY.inactiveMs + HOUR);
  assert.equal(inactive, active / 2);
});

test('patrimoine = liquidités + placements + entreprise', () => {
  const market = M.createMarket(0);
  const p = richPlayer('u1', 10_000);
  game.found(p, 'Test', 0);
  game.buy(p, market, 'DORV', 10);
  const expected = p.coins + 10 * market.assets.DORV.price + game.valuation(p.company);
  assert.ok(Math.abs(game.netWorth(p, market) - expected) < 1e-6);
});

test('normalizePlayer complète une ancienne sauvegarde', () => {
  const p = game.normalizePlayer({ id: 'x', coins: 5, company: { name: 'A', levels: { employes: 2 }, pending: 0, lastUpdate: 0, lastCollect: 0, spent: 0 } });
  assert.equal(p.company.levels.locaux, 0);
  assert.equal(p.stats.trades, 0);
  assert.deepEqual(p.holdings, {});
});

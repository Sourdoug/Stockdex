// Logique du jeu : joueurs, entreprise, ordres de bourse, entrée en bourse, dividendes.
// Aucune dépendance à Discord : tout est testable directement.
const M = require('./market');
const { UPGRADES, UPGRADE_KEYS, ECONOMY } = require('./data/company');

const HOUR = 3_600_000;
const round2 = (x) => Math.round(x * 100) / 100;
const round4 = (x) => Math.round(x * 10_000) / 10_000;
const fail = (error, extra = {}) => ({ ok: false, error, ...extra });

// ---------- Joueurs ----------

const defaultLevels = () => Object.fromEntries(UPGRADE_KEYS.map((k) => [k, 0]));

function createPlayer(id) {
  return {
    id,
    coins: ECONOMY.startingCoins,
    holdings: {}, // { CODE: { qty, cost } } — cost = prix de revient total
    company: null,
    cooldowns: { work: 0 },
    stats: { trades: 0, worked: 0, dividends: 0, audits: 0, realized: 0 },
  };
}

function normalizePlayer(p) {
  const base = createPlayer(p.id);
  return {
    ...base,
    ...p,
    holdings: { ...p.holdings },
    cooldowns: { ...base.cooldowns, ...p.cooldowns },
    stats: { ...base.stats, ...p.stats },
    company: p.company ? { ...p.company, levels: { ...defaultLevels(), ...p.company.levels } } : null,
  };
}

/** Ajoute (ou retire si négatif) des pièces sans passer sous zéro. Renvoie le montant réellement appliqué. */
function addCoins(player, amount) {
  const before = player.coins;
  player.coins = round2(Math.max(0, player.coins + amount));
  return round2(player.coins - before);
}

// ---------- Entreprise ----------

const tier = (company, key) => UPGRADES[key].tiers[company.levels[key]];
const revenuePerHour = (company) => tier(company, 'employes').revenue;
const cashCapacity = (company) => revenuePerHour(company) * tier(company, 'locaux').hours;

/** Fait entrer dans la caisse les revenus gagnés depuis la dernière fois (plafonnés par les locaux). */
function accrue(company, now = Date.now()) {
  const elapsed = Math.max(0, now - company.lastUpdate);
  company.pending = Math.min(cashCapacity(company), company.pending + (revenuePerHour(company) * elapsed) / HOUR);
  company.lastUpdate = now;
}

/** Valeur de l'entreprise : investissements + 5 jours de revenus. */
const valuation = (company) => Math.round(company.spent + revenuePerHour(company) * 24 * 5);

/** Retire tout ce qui pourrait casser l'affichage Discord (mentions, mise en forme). */
const sanitizeName = (name) =>
  String(name || '')
    .replace(/[@`*_~|<>#\\[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32);

function found(player, rawName, now = Date.now()) {
  if (player.company) return fail(`Vous dirigez déjà **${player.company.name}**.`);
  const name = sanitizeName(rawName);
  if (name.length < 2) return fail('Donnez un nom à votre entreprise (2 à 32 caractères).');
  player.company = {
    name,
    foundedAt: now,
    levels: defaultLevels(),
    pending: 0,
    lastUpdate: now,
    lastCollect: now,
    spent: 0,
    collected: 0,
    ticker: null,
  };
  return { ok: true, company: player.company };
}

function upgrade(player, key, now = Date.now()) {
  const company = player.company;
  if (!company) return fail('Vous n\'avez pas encore d\'entreprise.');
  const cat = UPGRADES[key];
  if (!cat) return fail('Amélioration inconnue.');
  const next = cat.tiers[company.levels[key] + 1];
  if (!next) return fail(`${cat.emoji} ${cat.label} : vous avez déjà le niveau maximum.`);
  if (player.coins < next.price) return fail(`Il vous faut **${next.price}** pièces pour « ${next.name} » (vous avez ${Math.floor(player.coins)}).`, { missing: next.price - player.coins });
  accrue(company, now); // les revenus déjà gagnés le sont à l'ancien rythme
  player.coins = round2(player.coins - next.price);
  company.levels[key]++;
  company.spent += next.price;
  return { ok: true, key, tier: next };
}

function work(player, { rng = Math.random, now = Date.now() } = {}) {
  if (now < player.cooldowns.work) return fail('cooldown', { remainingMs: player.cooldowns.work - now });
  const [min, max] = ECONOMY.workPay;
  const pay = Math.round(min + (max - min) * rng());
  player.coins = round2(player.coins + pay);
  player.cooldowns.work = now + ECONOMY.workCooldownMs;
  player.stats.worked++;
  return { ok: true, pay };
}

const holdersOf = (players, id) => players.filter((p) => p.holdings[id]?.qty > 0);
const totalHeld = (players, id) => holdersOf(players, id).reduce((s, p) => s + p.holdings[id].qty, 0);

/**
 * Encaisse la caisse de l'entreprise. Si elle est cotée, une part va aux actionnaires.
 * Peut déclencher un coup de pub (bonus) ou un contrôle fiscal.
 */
function collect(player, { rng = Math.random, now = Date.now(), players = [] } = {}) {
  const company = player.company;
  if (!company) return fail('Vous n\'avez pas encore d\'entreprise.');
  accrue(company, now);
  const amount = Math.floor(company.pending);
  if (amount < 1) return fail('La caisse est vide, revenez un peu plus tard.');
  company.pending -= amount;

  const bonus = rng() < tier(company, 'marketing').bonusChance ? Math.round(amount * ECONOMY.marketingBonus) : 0;
  const gross = amount + bonus;

  // Dividendes des entreprises cotées : proportionnels aux actions détenues par les joueurs.
  let payout = 0;
  let holderCount = 0;
  if (company.ticker) {
    const holders = holdersOf(players, company.ticker);
    const held = holders.reduce((s, p) => s + p.holdings[company.ticker].qty, 0);
    payout = round2(gross * ECONOMY.ipoDividend * (held / ECONOMY.ipoShares));
    player.coins = round2(player.coins + gross - payout);
    for (const h of holders) {
      const share = round2((payout * h.holdings[company.ticker].qty) / held);
      h.coins = round2(h.coins + share);
      h.stats.dividends = round2(h.stats.dividends + share);
    }
    holderCount = holders.length;
  } else {
    player.coins = round2(player.coins + gross);
  }

  let audit = 0;
  if (rng() < ECONOMY.auditChance * tier(company, 'juridique').auditFactor) {
    const [min, max] = ECONOMY.auditRate;
    audit = Math.round(player.coins * (min + (max - min) * rng()));
    player.coins = round2(player.coins - audit);
    player.stats.audits++;
  }

  company.lastCollect = now;
  company.collected += gross;
  return { ok: true, amount, bonus, gross, payout, holderCount, audit };
}

// ---------- Bourse ----------

/** qtyArg : nombre, ou 'max' (tout ce qu'on peut acheter / tout vendre). */
function buy(player, market, id, qtyArg, players = []) {
  const asset = M.getAsset(market, id);
  if (!asset) return fail('Actif inconnu.');
  let q = qtyArg === 'max' ? M.maxBuyQty(asset, player.coins) : M.roundQty(asset, Number(qtyArg));
  if (!(q > 0)) {
    return fail(qtyArg === 'max' ? `Pas assez d'argent pour acheter du ${asset.name}.` : asset.type === 'crypto' ? 'Quantité invalide (4 décimales maximum).' : 'Quantité invalide : les actions s\'achètent à l\'unité.');
  }
  const maxOrder = M.maxOrderQty(asset);
  if (q > maxOrder) return fail(`Ordre trop gros : **${maxOrder}** ${asset.id} maximum par ordre (le marché n'est pas assez profond).`);

  if (asset.type === 'ipo') {
    const remaining = asset.shares - totalHeld(players, id);
    if (remaining <= 0) return fail(`Toutes les actions de ${asset.name} sont déjà détenues par des joueurs.`);
    if (q > remaining) {
      if (qtyArg !== 'max') return fail(`Il ne reste que **${remaining}** actions ${asset.id} disponibles.`);
      q = remaining;
    }
  }

  const quote = M.quoteBuy(asset, q);
  if (quote.total > player.coins + 1e-9) {
    return fail(`Il vous faut **${Math.ceil(quote.total)}** pièces pour cet ordre (vous avez ${Math.floor(player.coins)}).`);
  }
  player.coins = round2(Math.max(0, player.coins - quote.total));
  const h = (player.holdings[id] ||= { qty: 0, cost: 0 });
  h.qty = round4(h.qty + q);
  h.cost = round2(h.cost + quote.total);
  M.applyTrade(market, id, quote.newPrice);
  player.stats.trades++;
  return { ok: true, asset, quote };
}

function sell(player, market, id, qtyArg) {
  const asset = M.getAsset(market, id);
  if (!asset) return fail('Actif inconnu.');
  const h = player.holdings[id];
  if (!h || h.qty <= 0) return fail(`Vous ne possédez pas de ${asset.name}.`);
  const maxOrder = M.maxOrderQty(asset);
  let q = qtyArg === 'max' ? h.qty : M.roundQty(asset, Number(qtyArg));
  if (!(q > 0)) return fail('Quantité invalide.');
  if (q > h.qty + 1e-9) return fail(`Vous ne possédez que **${h.qty}** ${asset.id}.`);
  let partial = false;
  if (q > maxOrder) {
    if (qtyArg !== 'max') return fail(`Ordre trop gros : **${maxOrder}** ${asset.id} maximum par ordre.`);
    q = maxOrder;
    partial = true;
  }

  const quote = M.quoteSell(asset, q);
  const costPart = (h.cost * q) / h.qty;
  const profit = quote.total - costPart;
  player.coins = round2(player.coins + quote.total);
  h.qty = round4(h.qty - q);
  h.cost = round2(h.cost - costPart);
  if (h.qty <= 0) delete player.holdings[id];
  M.applyTrade(market, id, quote.newPrice);
  player.stats.trades++;
  player.stats.realized = round2(player.stats.realized + profit);
  return { ok: true, asset, quote, profit, partial };
}

/** Lignes du portefeuille avec leur valeur actuelle et la plus/moins-value latente. */
function positions(player, market) {
  return Object.entries(player.holdings)
    .map(([id, h]) => {
      const asset = M.getAsset(market, id);
      if (!asset) return null;
      const value = h.qty * asset.price;
      return { asset, qty: h.qty, cost: h.cost, value, pnl: value - h.cost };
    })
    .filter(Boolean)
    .sort((a, b) => b.value - a.value);
}

const portfolioValue = (player, market) => positions(player, market).reduce((s, p) => s + p.value, 0);
const netWorth = (player, market) => player.coins + portfolioValue(player, market) + (player.company ? valuation(player.company) : 0);

// ---------- Entrée en bourse ----------

const normalizeTicker = (name) =>
  name
    .normalize('NFD')
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase();

/** Code boursier de 4 lettres tiré du nom, rendu unique si besoin. */
function makeTicker(name, market) {
  const taken = new Set(M.assetIds(market));
  const base = (normalizeTicker(name) + 'XXXX').slice(0, 4);
  if (!taken.has(base)) return base;
  for (let i = 1; i <= 9; i++) {
    const t = base.slice(0, 3) + i;
    if (!taken.has(t)) return t;
  }
  for (let i = 10; i <= 99; i++) {
    const t = base.slice(0, 2) + i;
    if (!taken.has(t)) return t;
  }
  return `P${Date.now() % 1000}`;
}

function ipo(player, market, now = Date.now()) {
  const company = player.company;
  if (!company) return fail('Vous n\'avez pas encore d\'entreprise.');
  if (company.ticker) return fail(`**${company.name}** est déjà cotée sous le code \`${company.ticker}\`.`);
  if (company.levels.employes < ECONOMY.ipoMinEmployes) {
    const needed = UPGRADES.employes.tiers[ECONOMY.ipoMinEmployes].name;
    return fail(`Votre entreprise est trop petite pour entrer en bourse : il faut au moins le niveau d'employés « ${needed} ».`);
  }
  accrue(company, now);
  const val = valuation(company);
  const price = val / ECONOMY.ipoShares;
  const ticker = makeTicker(company.name, market);
  market.ipos[ticker] = {
    id: ticker,
    name: company.name,
    emoji: '🏢',
    type: 'ipo',
    ownerId: player.id,
    base: price,
    vol: 0.008,
    depth: ECONOMY.ipoShares * 0.4,
    shares: ECONOMY.ipoShares,
    shock: [0.05, 0.15],
    listedAt: now,
  };
  market.assets[ticker] = { price, anchor: price, history: [price] };
  const raise = Math.round(val * ECONOMY.ipoRaise);
  player.coins = round2(player.coins + raise);
  company.ticker = ticker;
  const text = `🔔 **Introduction en bourse !** **${company.name}** entre sur le marché sous le code \`${ticker}\` à **${price.toFixed(2).replace('.', ',')}** pièces l'action. ${ECONOMY.ipoShares} actions disponibles.`;
  M.pushNews(market, now, text, { id: ticker });
  market.outbox.push({ type: 'ipo', id: ticker, text });
  return { ok: true, ticker, price, raise, valuation: val };
}

/** Prix de référence de l'action d'un joueur : sa valorisation, divisée par deux s'il est inactif. */
function ipoAnchor(company, now = Date.now()) {
  const inactive = now - company.lastCollect > ECONOMY.inactiveMs;
  return (valuation(company) / ECONOMY.ipoShares) * (inactive ? 0.5 : 1);
}

// ---------- Mise à jour périodique ----------

/**
 * Une mise à jour complète : cours, nouvelles, rug pull (les détenteurs perdent tout),
 * dividendes quotidiens. Renvoie les évènements à annoncer.
 */
function tickAll(market, players, { rng = Math.random, now = Date.now() } = {}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const ipoAnchors = {};
  for (const [id, def] of Object.entries(market.ipos)) {
    const owner = byId.get(def.ownerId);
    if (owner?.company?.ticker === id) ipoAnchors[id] = ipoAnchor(owner.company, now);
  }

  const events = [...market.outbox, ...M.tick(market, { rng, now, ipoAnchors })];
  market.outbox = [];

  for (const e of events) {
    if (e.type !== 'rug') continue;
    e.losers = 0;
    for (const p of players) {
      if (p.holdings[e.id]) {
        delete p.holdings[e.id];
        e.losers++;
      }
    }
  }

  const today = M.dayKey(now);
  if (today !== market.lastDividendDay) {
    market.lastDividendDay = today;
    let total = 0;
    for (const p of players) {
      for (const [id, h] of Object.entries(p.holdings)) {
        const asset = M.getAsset(market, id);
        if (!asset?.dividend) continue;
        const amount = round2(h.qty * asset.price * asset.dividend);
        if (amount <= 0) continue;
        p.coins = round2(p.coins + amount);
        p.stats.dividends = round2(p.stats.dividends + amount);
        total += amount;
      }
    }
    if (total > 0) {
      const text = `💰 **Dividendes du jour versés** : ${Math.round(total).toLocaleString('fr-FR')} pièces réparties entre les actionnaires.`;
      M.pushNews(market, now, text);
      events.push({ type: 'dividends', total, text });
    }
  }
  return events;
}

module.exports = {
  createPlayer,
  normalizePlayer,
  addCoins,
  tier,
  revenuePerHour,
  cashCapacity,
  accrue,
  valuation,
  sanitizeName,
  found,
  upgrade,
  work,
  collect,
  holdersOf,
  totalHeld,
  buy,
  sell,
  positions,
  portfolioValue,
  netWorth,
  makeTicker,
  ipo,
  ipoAnchor,
  tickAll,
};

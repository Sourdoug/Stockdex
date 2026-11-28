// Moteur du marché : évolution des cours, nouvelles, et calcul du prix des ordres.
// Fonctions pures (le hasard et l'heure sont injectables pour les tests).
const { ASSETS, ASSET_BY_ID, MEME_NAMES, NEWS } = require('./data/assets');

const TICK_MS = 10 * 60 * 1000; // une mise à jour des cours toutes les 10 minutes
const HISTORY = 144; // 24 h d'historique
const FEE = 0.005; // frais de courtage : 0,5 % par ordre
const REVERSION = 0.02; // force de rappel du prix vers sa « vraie valeur » à chaque mise à jour
const NEWS_CHANCE = 0.04; // chance d'une nouvelle à chaque mise à jour (≈ 6 par jour)
const MAX_ORDER_DEPTH = 0.7; // un ordre ne peut pas dépasser 70 % de la profondeur (≈ +100 % de prix)
const MAX_NEWS = 20;
const MIN_PRICE = 0.0001;

const dayKey = (now) => new Date(now).toISOString().slice(0, 10);
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));

/** Loi normale centrée réduite (Box-Muller). */
function gauss(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

function freshState(def) {
  return { price: def.base, anchor: def.base, history: [def.base] };
}

function createMarket(now = Date.now()) {
  const market = { assets: {}, ipos: {}, news: [], outbox: [], lastTick: now, lastDividendDay: dayKey(now), memeIndex: 0 };
  for (const def of ASSETS) market.assets[def.id] = freshState(def);
  market.assets.MEME.name = MEME_NAMES[0];
  return market;
}

/** Complète une sauvegarde ancienne (nouveaux actifs ajoutés au catalogue, champs manquants). */
function normalizeMarket(raw, now = Date.now()) {
  const market = { ...createMarket(now), ...raw };
  market.assets = { ...raw.assets };
  market.ipos = raw.ipos || {};
  market.news = raw.news || [];
  market.outbox = raw.outbox || [];
  for (const def of ASSETS) if (!market.assets[def.id]) market.assets[def.id] = freshState(def);
  if (!market.assets.MEME.name) market.assets.MEME.name = MEME_NAMES[market.memeIndex % MEME_NAMES.length];
  return market;
}

/** Définition + état courant d'un actif (ou null). */
function getAsset(market, id) {
  const def = ASSET_BY_ID[id] || market.ipos[id];
  const state = market.assets[id];
  if (!def || !state) return null;
  return { ...def, ...state, name: state.name ?? def.name };
}

const assetIds = (market) => [...ASSETS.map((a) => a.id), ...Object.keys(market.ipos)];
const listAssets = (market) => assetIds(market).map((id) => getAsset(market, id));

/** Les actions se négocient à l'unité, les cryptos jusqu'à 4 décimales. */
function roundQty(asset, q) {
  return asset.type === 'crypto' ? Math.floor(q * 10_000 + 1e-9) / 10_000 : Math.floor(q + 1e-9);
}

/** Profondeur du marché, en nombre de titres. */
const depth = (asset) => asset.depth ?? asset.liquidity / asset.base;

// Un achat de q titres fait monter le prix de façon exponentielle : P → P·e^(q/D).
// Le coût est l'intégrale du prix sur l'ordre, donc acheter puis revendre la même quantité
// est exactement neutre avant frais : impossible de s'enrichir en faisant bouger le prix soi-même.

function quoteBuy(asset, q) {
  const d = depth(asset);
  const cost = asset.price * d * (Math.exp(q / d) - 1);
  const fee = cost * FEE;
  return { qty: q, cost, fee, total: cost + fee, avg: cost / q, newPrice: asset.price * Math.exp(q / d) };
}

function quoteSell(asset, q) {
  const d = depth(asset);
  const proceeds = asset.price * d * (1 - Math.exp(-q / d));
  const fee = proceeds * FEE;
  return { qty: q, proceeds, fee, total: proceeds - fee, avg: proceeds / q, newPrice: Math.max(MIN_PRICE, asset.price * Math.exp(-q / d)) };
}

/** Plus grande quantité achetable avec `cash` pièces (frais compris). */
function maxBuyQty(asset, cash) {
  const d = depth(asset);
  const q = d * Math.log(1 + cash / (1 + FEE) / (asset.price * d));
  return roundQty(asset, Math.min(q, maxOrderQty(asset)));
}

const maxOrderQty = (asset) => roundQty(asset, depth(asset) * MAX_ORDER_DEPTH);

function applyTrade(market, id, newPrice) {
  const state = market.assets[id];
  state.price = newPrice;
  state.history[state.history.length - 1] = newPrice; // le point courant suit le prix
}

function pushNews(market, now, text, extra = {}) {
  const item = { at: now, text, ...extra };
  market.news.unshift(item);
  market.news.length = Math.min(market.news.length, MAX_NEWS);
  return item;
}

function newsTitle(asset, up, rng) {
  const generic = NEWS[asset.type === 'ipo' ? 'ipo' : asset.type][up ? 'up' : 'down'];
  const own = asset.news?.[up ? 'up' : 'down'] || [];
  return pick([...generic, ...own], rng).replaceAll('{name}', `**${asset.name}**`);
}

/**
 * Fait avancer le marché d'une mise à jour.
 * ipoAnchors : { CODE: prix de référence } pour les entreprises de joueurs (calculé par le jeu).
 * Renvoie la liste des évènements : { type: 'news' | 'rug', ... }.
 */
function tick(market, { rng = Math.random, now = Date.now(), ipoAnchors = {} } = {}) {
  const events = [];

  for (const id of assetIds(market)) {
    const def = ASSET_BY_ID[id] || market.ipos[id];
    const s = market.assets[id];

    if (def.stable) {
      s.price = clamp(def.base * Math.exp(def.vol * gauss(rng)), def.base * 0.98, def.base * 1.02);
    } else {
      if (def.type === 'ipo') {
        if (ipoAnchors[id]) s.anchor = ipoAnchors[id];
      } else {
        // La « vraie valeur » dérive lentement : elle crée des tendances sur plusieurs jours.
        const range = def.meme ? [def.base / 100, def.base * 50] : [def.base / 20, def.base * 20];
        s.anchor = clamp(s.anchor * Math.exp(def.drift + def.vol * 0.15 * gauss(rng)), ...range);
      }
      // Le prix oscille autour de cette valeur (retour à la moyenne + bruit).
      const logP = Math.log(s.price);
      s.price = Math.max(MIN_PRICE, Math.exp(logP + REVERSION * (Math.log(s.anchor) - logP) + def.vol * gauss(rng)));
    }
    s.history.push(s.price);
    if (s.history.length > HISTORY) s.history.splice(0, s.history.length - HISTORY);
  }

  // Rug pull de la memecoin : elle tombe à zéro et une nouvelle prend sa place.
  const meme = ASSETS.find((a) => a.meme);
  if (meme && rng() < meme.rugChance) {
    const oldName = market.assets[meme.id].name;
    market.memeIndex = (market.memeIndex || 0) + 1;
    const newName = MEME_NAMES[market.memeIndex % MEME_NAMES.length];
    market.assets[meme.id] = { ...freshState(meme), name: newName };
    const text = `🧨 **RUG PULL !** Les créateurs de **${oldName}** ont disparu avec la caisse : la crypto ne vaut plus rien. Une nouvelle memecoin, **${newName}**, est lancée sous le code \`${meme.id}\`.`;
    pushNews(market, now, text);
    events.push({ type: 'rug', id: meme.id, oldName, newName, text });
  }

  // Nouvelle aléatoire : un actif fait un bond ou une chute.
  if (rng() < NEWS_CHANCE) {
    const candidates = listAssets(market).filter((a) => !a.stable);
    const asset = pick(candidates, rng);
    const up = rng() < (asset.meme ? 0.6 : 0.52);
    const [min, max] = asset.shock || [0.05, 0.15];
    const m = min + (max - min) * rng();
    const factor = up ? 1 + m : 1 / (1 + m);
    const s = market.assets[asset.id];
    s.price = Math.max(MIN_PRICE, s.price * factor);
    s.history[s.history.length - 1] = s.price;
    // Une partie du choc est durable : la « vraie valeur » bouge aussi (sauf pour les entreprises de joueurs).
    if (asset.type !== 'ipo') s.anchor *= Math.exp(Math.log(factor) * 0.6);
    const change = factor - 1;
    const text = `${up ? '📈' : '📉'} ${newsTitle(asset, up, rng)} — \`${asset.id}\` **${change >= 0 ? '+' : ''}${(change * 100).toFixed(1).replace('.', ',')} %**`;
    pushNews(market, now, text, { id: asset.id });
    events.push({ type: 'news', id: asset.id, change, text });
  }

  market.lastTick = now;
  return events;
}

/** Variation sur l'historique disponible (jusqu'à 24 h). */
function change24h(asset) {
  const first = asset.history[0];
  return first ? asset.price / first - 1 : 0;
}

module.exports = {
  TICK_MS,
  HISTORY,
  FEE,
  MAX_ORDER_DEPTH,
  dayKey,
  gauss,
  createMarket,
  normalizeMarket,
  getAsset,
  assetIds,
  listAssets,
  roundQty,
  depth,
  quoteBuy,
  quoteSell,
  maxBuyQty,
  maxOrderQty,
  applyTrade,
  pushNews,
  tick,
  change24h,
};

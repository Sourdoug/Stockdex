// Catalogue des actifs cotés (entreprises et cryptos fictives).
//
// base      : prix de départ (et prix de référence pour la liquidité)
// vol       : volatilité à chaque mise à jour (toutes les 10 min) — 0,01 ≈ ±1 %
// drift     : tendance de fond par mise à jour (0,0002 ≈ +3 %/jour)
// liquidity : « profondeur » du marché en pièces. Plus elle est faible, plus un gros ordre fait bouger le prix.
// dividend  : part du prix versée chaque jour (minuit UTC) aux actionnaires (0,004 = 0,4 %/jour)
// shock     : [min, max] de l'ampleur des nouvelles (0,1 = ±10 %)
// news      : titres propres à l'actif, en plus des titres génériques

const ASSETS = [
  {
    id: 'NEBM', name: 'Nébula Motors', emoji: '🚗', type: 'action', sector: 'Automobile',
    base: 120, vol: 0.012, drift: 0.00015, liquidity: 400_000, dividend: 0, shock: [0.06, 0.22],
    news: {
      up: ['{name} dévoile une voiture volante (qui vole vraiment)', 'Les précommandes de la {name} X explosent'],
      down: ['Rappel massif de véhicules chez {name}', 'Le PDG de {name} publie un message très étrange à 3 h du matin'],
    },
  },
  {
    id: 'QNTX', name: 'Quantix IA', emoji: '🤖', type: 'action', sector: 'Intelligence artificielle',
    base: 85, vol: 0.015, drift: 0.00025, liquidity: 300_000, dividend: 0, shock: [0.08, 0.25],
    news: {
      up: ['L\'IA de {name} réussit l\'examen du permis de conduire', '{name} signe un contrat avec tous les gouvernements à la fois'],
      down: ['L\'IA de {name} a commandé 40 000 pizzas par erreur', 'Bulle de l\'IA : les analystes doutent de {name}'],
    },
  },
  {
    id: 'DORV', name: 'Boulangeries Dorval', emoji: '🥐', type: 'action', sector: 'Alimentation',
    base: 40, vol: 0.003, drift: 0.00004, liquidity: 250_000, dividend: 0.004, shock: [0.03, 0.08],
    news: {
      up: ['Le croissant {name} élu meilleur du pays', '{name} ouvre 200 nouvelles boutiques'],
      down: ['Pénurie de beurre : {name} sous pression', 'Grève des boulangers chez {name}'],
    },
  },
  {
    id: 'LUMN', name: 'Lumen Énergie', emoji: '⚡', type: 'action', sector: 'Énergie',
    base: 65, vol: 0.004, drift: 0.00006, liquidity: 300_000, dividend: 0.003, shock: [0.03, 0.1],
    news: {
      up: ['{name} inaugure la plus grande centrale solaire du monde', 'Vague de froid : la demande d\'électricité de {name} s\'envole'],
      down: ['Panne géante sur le réseau {name}', 'Hiver doux : les ventes de {name} reculent'],
    },
  },
  {
    id: 'ORBF', name: 'Orbital Fret', emoji: '🚀', type: 'action', sector: 'Spatial',
    base: 150, vol: 0.008, drift: 0.0001, liquidity: 250_000, dividend: 0, shock: [0.06, 0.2],
    news: {
      up: ['{name} livre son premier colis sur la Lune', 'Lancement parfait pour la fusée de {name}'],
      down: ['La fusée de {name} explose au décollage', 'Un satellite de {name} perdu dans l\'espace'],
    },
  },
  {
    id: 'MEDP', name: 'MédiPlus', emoji: '💊', type: 'action', sector: 'Santé',
    base: 95, vol: 0.006, drift: 0.0001, liquidity: 250_000, dividend: 0.001, shock: [0.08, 0.3],
    news: {
      up: ['Essai clinique réussi pour le nouveau médicament de {name}', '{name} obtient l\'autorisation de son vaccin contre le hoquet'],
      down: ['L\'essai clinique de {name} est un échec', 'Les autorités suspendent un médicament de {name}'],
    },
  },
  {
    id: 'GFRM', name: 'Gigafromage SA', emoji: '🧀', type: 'action', sector: 'Agroalimentaire',
    base: 28, vol: 0.005, drift: 0.00005, liquidity: 150_000, dividend: 0.002, shock: [0.04, 0.15],
    news: {
      up: ['{name} lance un fromage qui ne sent rien : succès mondial', '{name} rachète son principal concurrent'],
      down: ['Pénurie de lait : {name} plonge', 'Un fromage {name} interdit dans les avions'],
    },
  },
  {
    id: 'AQUA', name: 'AquaPure', emoji: '💧', type: 'action', sector: 'Eau',
    base: 55, vol: 0.006, drift: 0.00008, liquidity: 200_000, dividend: 0.0015, shock: [0.04, 0.12],
  },

  // ---------- Cryptos ----------
  {
    id: 'FSH', name: 'BitPoisson', emoji: '🐟', type: 'crypto',
    base: 2400, vol: 0.02, drift: 0.0002, liquidity: 500_000, dividend: 0, shock: [0.1, 0.3],
    news: {
      up: ['Un pays adopte le {name} comme monnaie officielle', 'Un fonds géant achète du {name}'],
      down: ['Le {name} accusé de consommer autant d\'énergie qu\'un océan', 'Interdiction du {name} dans un grand pays'],
    },
  },
  {
    id: 'ETN', name: 'Ethernité', emoji: '💎', type: 'crypto',
    base: 180, vol: 0.028, drift: 0.0002, liquidity: 250_000, dividend: 0, shock: [0.12, 0.35],
  },
  {
    // La memecoin : très volatile, peut faire ×10… ou disparaître (rug pull).
    // Après un rug pull, une nouvelle memecoin prend sa place sous le même code.
    id: 'MEME', name: 'MiaouCoin', emoji: '🐱', type: 'crypto', meme: true,
    base: 0.05, vol: 0.05, drift: 0, liquidity: 60_000, dividend: 0, shock: [0.3, 1.5],
    rugChance: 0.002, // par mise à jour ≈ un rug pull tous les 3-4 jours
  },
  {
    // Le « stablecoin » : reste autour de 1, sans risque et sans gain.
    id: 'STB', name: 'Stablo', emoji: '🪙', type: 'crypto', stable: true,
    base: 1, vol: 0.0008, drift: 0, liquidity: 10_000_000, dividend: 0, shock: [0, 0],
  },
];

// Nom successif de la memecoin après chaque rug pull.
const MEME_NAMES = ['MiaouCoin', 'OuafCoin', 'CoinCoin', 'PingouinCash', 'LamaToken', 'HamsterGold', 'CrêpeCoin', 'Moustache Finance'];

// Titres génériques. {name} = nom de l'actif.
const NEWS = {
  action: {
    up: ['{name} annonce des résultats record', '{name} décroche un contrat géant', 'Rumeur de rachat autour de {name}', 'Les analystes recommandent massivement {name}'],
    down: ['Scandale comptable chez {name}', 'Le PDG de {name} démissionne', 'Une enquête vise {name}', '{name} rate ses objectifs trimestriels'],
  },
  crypto: {
    up: ['Une grande plateforme d\'échange liste le {name}', 'Un influenceur ne parle plus que du {name}', 'Les baleines achètent du {name}'],
    down: ['Piratage d\'un portefeuille {name}', 'Les baleines vendent leur {name}', 'Un régulateur s\'intéresse au {name}'],
  },
  ipo: {
    up: ['{name} attire de nouveaux investisseurs', 'Bonne rumeur autour de {name}'],
    down: ['Les investisseurs doutent de {name}', 'Mauvaise rumeur autour de {name}'],
  },
};

const ASSET_BY_ID = Object.fromEntries(ASSETS.map((a) => [a.id, a]));

module.exports = { ASSETS, ASSET_BY_ID, MEME_NAMES, NEWS };

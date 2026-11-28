// L'entreprise des joueurs : améliorations et réglages économiques.
// Chaque catégorie a des niveaux ; le niveau 0 est gratuit (donné à la fondation).

const UPGRADES = {
  employes: {
    label: 'Employés',
    emoji: '👥',
    description: 'Revenus par heure de l\'entreprise.',
    tiers: [
      { name: 'Vous tout seul', price: 0, revenue: 40 },
      { name: '2 stagiaires', price: 1_500, revenue: 100 },
      { name: 'Petite équipe (5)', price: 5_000, revenue: 250 },
      { name: 'PME (20 salariés)', price: 18_000, revenue: 700 },
      { name: 'Entreprise (80 salariés)', price: 60_000, revenue: 2_000 },
      { name: 'Groupe (300 salariés)', price: 200_000, revenue: 6_000 },
      { name: 'Multinationale', price: 750_000, revenue: 18_000 },
    ],
  },
  locaux: {
    label: 'Locaux',
    emoji: '🏢',
    description: 'Nombre d\'heures de revenus que la caisse peut contenir avant d\'être pleine.',
    tiers: [
      { name: 'Garage', price: 0, hours: 3 },
      { name: 'Bureau', price: 2_000, hours: 6 },
      { name: 'Plateau de bureaux', price: 8_000, hours: 12 },
      { name: 'Immeuble', price: 30_000, hours: 24 },
      { name: 'Tour de verre', price: 120_000, hours: 48 },
    ],
  },
  marketing: {
    label: 'Marketing',
    emoji: '📣',
    description: 'Chance d\'un « coup de pub » (+50 %) à chaque encaissement.',
    tiers: [
      { name: 'Bouche-à-oreille', price: 0, bonusChance: 0.03 },
      { name: 'Flyers', price: 1_500, bonusChance: 0.1 },
      { name: 'Réseaux sociaux', price: 7_000, bonusChance: 0.18 },
      { name: 'Pub à la télé', price: 35_000, bonusChance: 0.28 },
      { name: 'Égérie célèbre', price: 150_000, bonusChance: 0.4 },
    ],
  },
  juridique: {
    label: 'Juridique',
    emoji: '⚖️',
    description: 'Réduit le risque de contrôle fiscal.',
    tiers: [
      { name: 'Aucun', price: 0, auditFactor: 1 },
      { name: 'Comptable', price: 3_000, auditFactor: 0.6 },
      { name: 'Cabinet d\'avocats', price: 20_000, auditFactor: 0.3 },
      { name: 'Armée d\'avocats', price: 100_000, auditFactor: 0.1 },
    ],
  },
};

const ECONOMY = {
  startingCoins: 1_000,
  workCooldownMs: 60 * 60 * 1000, // 1 h
  workPay: [120, 280], // pièces par « travailler »
  marketingBonus: 0.5, // +50 % lors d'un coup de pub
  auditChance: 0.03, // par encaissement, avant réduction juridique
  auditRate: [0.1, 0.2], // part du solde prélevée
  // Entrée en bourse
  ipoMinEmployes: 3, // niveau d'employés minimum (PME)
  ipoShares: 1_000, // nombre total d'actions
  ipoRaise: 0.2, // part de la valorisation versée au fondateur à l'introduction
  ipoDividend: 0.25, // part de chaque encaissement reversée aux actionnaires
  inactiveMs: 48 * 60 * 60 * 1000, // sans encaissement depuis 48 h → l'action baisse
};

const UPGRADE_KEYS = Object.keys(UPGRADES);

module.exports = { UPGRADES, UPGRADE_KEYS, ECONOMY };

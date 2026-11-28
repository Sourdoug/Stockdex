// Commandes slash et réponses Discord (partagées avec les commandes à préfixe).
const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
} = require('discord.js');
const game = require('./game');
const M = require('./market');
const storage = require('./storage');
const guilds = require('./guilds');
const { UPGRADES, UPGRADE_KEYS, ECONOMY } = require('./data/company');
const { findAsset, findUpgrade, suggestAssets, normalize } = require('./match');
const f = require('./format');

const PREFIX = process.env.PREFIX || '$';
const MAX_GIVE = 10_000_000;
const COLORS = { up: 0x2ecc71, down: 0xe74c3c, info: 0x3498db, gold: 0xf1c40f, company: 0x9b59b6 };

const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral });
const nameOf = (user) => user.displayName ?? user.username;
const typeLabel = { action: 'Action', crypto: 'Crypto', ipo: 'Entreprise de joueur' };

/** « 10 », « 0,5 », « max », « tout » → nombre ou 'max' (NaN si illisible, null si vide). */
function parseQty(text) {
  if (text == null || text === '') return null;
  const t = normalize(String(text));
  if (['max', 'tout', 'all', 'tous', 'toutes'].includes(t)) return 'max';
  const n = Number(t.replace(',', '.').replace(/_/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

// ---------- Définitions slash ----------

const assetOption = (o, desc = 'Code ou nom (ex. NEBM, Ethernité)') => o.setName('actif').setDescription(desc).setRequired(true).setAutocomplete(true);

const definitions = [
  new SlashCommandBuilder().setName('aide').setDescription('Règles et liste des commandes'),
  new SlashCommandBuilder().setName('marche').setDescription('Tous les cours de la bourse 📈'),
  new SlashCommandBuilder().setName('cours').setDescription('Détail d\'une action ou d\'une crypto').addStringOption((o) => assetOption(o)),
  new SlashCommandBuilder()
    .setName('acheter')
    .setDescription('Acheter une action ou une crypto')
    .addStringOption((o) => assetOption(o))
    .addStringOption((o) => o.setName('quantite').setDescription('Nombre de titres (ex. 10, 0,5) ou « max »').setRequired(true)),
  new SlashCommandBuilder()
    .setName('vendre')
    .setDescription('Vendre une action ou une crypto')
    .addStringOption((o) => assetOption(o))
    .addStringOption((o) => o.setName('quantite').setDescription('Nombre de titres ou « tout » (par défaut : tout)')),
  new SlashCommandBuilder()
    .setName('portefeuille')
    .setDescription('Vos placements (ou ceux d\'un autre joueur)')
    .addUserOption((o) => o.setName('joueur').setDescription('Joueur à consulter')),
  new SlashCommandBuilder()
    .setName('fonder')
    .setDescription('Fonder votre entreprise')
    .addStringOption((o) => o.setName('nom').setDescription('Nom de l\'entreprise').setRequired(true).setMaxLength(32)),
  new SlashCommandBuilder()
    .setName('entreprise')
    .setDescription('Votre entreprise (ou celle d\'un autre joueur)')
    .addUserOption((o) => o.setName('joueur').setDescription('Joueur à consulter')),
  new SlashCommandBuilder().setName('encaisser').setDescription('Récupérer l\'argent de la caisse de votre entreprise'),
  new SlashCommandBuilder().setName('travailler').setDescription('Faire des heures sup\' (une fois par heure)'),
  new SlashCommandBuilder()
    .setName('ameliorer')
    .setDescription('Améliorer votre entreprise (sans choix : voir les améliorations)')
    .addStringOption((o) =>
      o.setName('categorie').setDescription('Ce que vous voulez améliorer').addChoices(...UPGRADE_KEYS.map((k) => ({ name: `${UPGRADES[k].emoji} ${UPGRADES[k].label}`, value: k }))),
    ),
  new SlashCommandBuilder().setName('ipo').setDescription('Faire entrer votre entreprise en bourse 🔔'),
  new SlashCommandBuilder().setName('actus').setDescription('Les dernières nouvelles du marché'),
  new SlashCommandBuilder().setName('classement').setDescription('Les joueurs les plus riches (patrimoine total)'),
  new SlashCommandBuilder()
    .setName('give')
    .setDescription('[Admin] Donner (ou retirer) des pièces à un joueur')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addUserOption((o) => o.setName('joueur').setDescription('Joueur à créditer').setRequired(true))
    .addIntegerOption((o) => o.setName('montant').setDescription('Pièces (négatif pour en retirer)').setRequired(true).setMinValue(-MAX_GIVE).setMaxValue(MAX_GIVE)),
  new SlashCommandBuilder()
    .setName('salon')
    .setDescription('[Admin] Publier les nouvelles du marché dans ce salon (ou les arrêter)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addBooleanOption((o) => o.setName('arreter').setDescription('Arrêter les nouvelles sur ce serveur')),
  new SlashCommandBuilder()
    .setName('activer')
    .setDescription('[Admin] Activer le bot sur ce serveur avec la clé fournie par son propriétaire')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addStringOption((o) => o.setName('cle').setDescription('Clé d\'activation').setRequired(true)),
];

// ---------- Composants ----------

const companyButtons = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('collect').setLabel('Encaisser').setEmoji('💰').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('work').setLabel('Travailler').setEmoji('💼').setStyle(ButtonStyle.Secondary),
  );

// ---------- Aide ----------

function handleHelp() {
  const p = PREFIX;
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.info)
        .setTitle('📈 Stockdex — le jeu de bourse')
        .setDescription(
          [
            '**Le principe** : votre entreprise rapporte de l\'argent chaque heure. Placez-le en bourse dans des entreprises et des cryptos fictives, faites entrer votre entreprise en bourse, et devenez le plus riche du serveur.',
            '',
            '**🏢 Votre entreprise**',
            `\`${p}fonder <nom>\` — créer votre entreprise`,
            `\`${p}entreprise\` (\`${p}ent\`) — voir votre entreprise · \`${p}entreprise @joueur\``,
            `\`${p}encaisser\` (\`${p}e\`) — récupérer la caisse (elle a un plafond : revenez souvent !)`,
            `\`${p}travailler\` (\`${p}w\`) — un petit salaire, une fois par heure`,
            `\`${p}ameliorer\` — voir les améliorations · \`${p}ameliorer employes\` — acheter le niveau suivant`,
            `\`${p}ipo\` — faire entrer votre entreprise en bourse (les autres joueurs pourront investir dedans)`,
            '',
            '**📊 La bourse**',
            `\`${p}marche\` (\`${p}m\`) — tous les cours · \`${p}cours NEBM\` — détail et graphique`,
            `\`${p}acheter NEBM 10\` · \`${p}acheter ETN 0,5\` · \`${p}acheter FSH max\``,
            `\`${p}vendre NEBM 5\` · \`${p}vendre NEBM\` (tout)`,
            `\`${p}portefeuille\` (\`${p}pf\`) — vos placements · \`${p}actus\` — les nouvelles`,
            `\`${p}classement\` (\`${p}top\`) — patrimoine total des joueurs`,
            '',
            '**⚙️ Admin** : `' + p + 'give @joueur 500` · `' + p + 'salon` (nouvelles ici) · `' + p + 'activer <clé>`',
            '',
            `-# Les cours changent toutes les 10 min. Frais de courtage : ${M.FEE * 100} %. Les gros ordres font bouger le prix.`,
          ].join('\n'),
        ),
    ],
  };
}

// ---------- Marché ----------

function assetLine(a) {
  const ch = M.change24h(a);
  return `${a.emoji} \`${a.id}\` ${a.name} — **${f.price(a.price)}** ${f.trend(ch)} ${f.pct(ch)}`;
}

function handleMarket() {
  const market = storage.getMarket();
  const all = M.listAssets(market);
  const embed = new EmbedBuilder()
    .setColor(COLORS.info)
    .setTitle('📊 Marché')
    .setDescription(`Prix en ${f.COIN} · variation sur 24 h · détail avec \`${PREFIX}cours <code>\``)
    .addFields(
      { name: '🏛️ Actions', value: all.filter((a) => a.type === 'action').map(assetLine).join('\n') },
      { name: '🪙 Cryptos', value: all.filter((a) => a.type === 'crypto').map(assetLine).join('\n') },
    );
  const ipos = all.filter((a) => a.type === 'ipo').sort((a, b) => b.price - a.price);
  if (ipos.length) {
    const shown = ipos.slice(0, 12).map(assetLine);
    if (ipos.length > 12) shown.push(`-# … et ${ipos.length - 12} autres`);
    embed.addFields({ name: '🔔 Entreprises de joueurs', value: shown.join('\n') });
  }
  const next = Math.max(0, market.lastTick + M.TICK_MS - Date.now());
  embed.setFooter({ text: `Prochaine mise à jour des cours dans ${f.duration(next)}` });
  return { embeds: [embed] };
}

function handleQuote(user, text) {
  const market = storage.getMarket();
  const asset = text && findAsset(market, text);
  if (!asset) return ephemeral(`❓ Actif inconnu${text ? ` : « ${text} »` : ''}. Voir \`${PREFIX}marche\` pour la liste.`);
  const ch = M.change24h(asset);
  const hist = asset.history;
  // Impact approximatif d'un ordre de 10 000 pièces : aide à comprendre la liquidité.
  const impact = Math.exp(10_000 / asset.price / M.depth(asset)) - 1;

  const embed = new EmbedBuilder()
    .setColor(ch >= 0 ? COLORS.up : COLORS.down)
    .setTitle(`${asset.emoji} ${asset.name} (${asset.id})`)
    .setDescription(`# ${f.price(asset.price)} ${f.COIN}\n${f.trend(ch)} **${f.pct(ch)}** sur 24 h\n\`${f.sparkline(hist)}\``)
    .addFields(
      { name: 'Type', value: `${typeLabel[asset.type]}${asset.sector ? ` · ${asset.sector}` : ''}`, inline: true },
      { name: 'Plus haut / bas 24 h', value: `${f.price(Math.max(...hist))} / ${f.price(Math.min(...hist))}`, inline: true },
      { name: 'Liquidité', value: `un ordre de 10 000 ${f.COIN} fait bouger le prix de ~${f.pct(impact).replace('+', '')}`, inline: true },
    );
  if (asset.dividend) embed.addFields({ name: 'Dividende', value: `${f.pct(asset.dividend).replace('+', '')} du prix par jour (minuit UTC)`, inline: true });
  if (asset.meme) embed.addFields({ name: '⚠️ Memecoin', value: 'Peut s\'envoler… ou tomber à zéro du jour au lendemain (rug pull).', inline: true });
  if (asset.stable) embed.addFields({ name: '🛟 Stablecoin', value: 'Reste autour de 1 : pour mettre son argent à l\'abri.', inline: true });
  if (asset.type === 'ipo') {
    const held = game.totalHeld(storage.allPlayers(), asset.id);
    embed.addFields(
      { name: 'Fondateur', value: `<@${asset.ownerId}>`, inline: true },
      { name: 'Actions détenues', value: `${f.qty(held)} / ${asset.shares}`, inline: true },
      { name: 'Dividendes', value: `${ECONOMY.ipoDividend * 100} % de chaque encaissement du fondateur, partagés entre les actionnaires`, inline: true },
    );
  }
  const h = user && storage.findPlayer(user.id)?.holdings[asset.id];
  if (h) {
    const value = h.qty * asset.price;
    embed.addFields({ name: 'Votre position', value: `${f.qty(h.qty)} ${asset.id} · ${f.money(value)} · ${f.pct(value / h.cost - 1)}` });
  }
  const news = market.news.filter((n) => n.id === asset.id).slice(0, 3);
  if (news.length) embed.addFields({ name: '📰 Dernières nouvelles', value: news.map((n) => `<t:${Math.floor(n.at / 1000)}:R> ${n.text}`).join('\n').slice(0, 1024) });
  return { embeds: [embed] };
}

function handleBuy(user, text, qtyText) {
  const market = storage.getMarket();
  const asset = text && findAsset(market, text);
  if (!asset) return ephemeral(`❓ Actif inconnu${text ? ` : « ${text} »` : ''}. Exemple : \`${PREFIX}acheter NEBM 10\`.`);
  const qty = parseQty(qtyText);
  if (qty === null || Number.isNaN(qty)) return ephemeral(`❓ Indiquez une quantité, par exemple \`${PREFIX}acheter ${asset.id} 10\` ou \`${PREFIX}acheter ${asset.id} max\`.`);
  const player = storage.getPlayer(user.id);
  const res = game.buy(player, market, asset.id, qty, storage.allPlayers());
  if (!res.ok) return ephemeral(`❌ ${res.error}`);
  storage.save();
  const q = res.quote;
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.up)
        .setDescription(
          `🛒 **${nameOf(user)}** achète **${f.qty(q.qty)} ${asset.emoji} ${asset.id}** à ${f.price(q.avg)} en moyenne.\n` +
            `Total : **${f.money(q.total)}** (dont ${f.price(q.fee)} de frais)` +
            (q.newPrice / asset.price - 1 > 0.005 ? `\n-# Votre ordre a fait monter le cours à ${f.price(q.newPrice)} (${f.pct(q.newPrice / asset.price - 1)}).` : ''),
        )
        .setFooter({ text: `Solde : ${Math.floor(player.coins).toLocaleString('fr-FR')} pièces` }),
    ],
  };
}

function handleSell(user, text, qtyText) {
  const market = storage.getMarket();
  const asset = text && findAsset(market, text);
  if (!asset) return ephemeral(`❓ Actif inconnu${text ? ` : « ${text} »` : ''}. Exemple : \`${PREFIX}vendre NEBM 10\`.`);
  const qty = parseQty(qtyText) ?? 'max';
  if (Number.isNaN(qty)) return ephemeral('❓ Quantité illisible. Exemple : `10`, `0,5` ou `tout`.');
  const player = storage.getPlayer(user.id);
  const res = game.sell(player, market, asset.id, qty);
  if (!res.ok) return ephemeral(`❌ ${res.error}`);
  storage.save();
  const q = res.quote;
  const gain = res.profit >= 0 ? `📈 plus-value **+${f.money(res.profit)}**` : `📉 moins-value **-${f.money(-res.profit)}**`;
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(res.profit >= 0 ? COLORS.up : COLORS.down)
        .setDescription(
          `💰 **${nameOf(user)}** vend **${f.qty(q.qty)} ${asset.emoji} ${asset.id}** à ${f.price(q.avg)} en moyenne.\n` +
            `Reçu : **${f.money(q.total)}** (après ${f.price(q.fee)} de frais) · ${gain}` +
            (res.partial ? `\n-# Ordre limité à ${f.qty(q.qty)} titres : relancez la commande pour vendre le reste.` : ''),
        )
        .setFooter({ text: `Solde : ${Math.floor(player.coins).toLocaleString('fr-FR')} pièces` }),
    ],
  };
}

function handlePortfolio(user) {
  const market = storage.getMarket();
  const player = storage.findPlayer(user.id);
  if (!player) return ephemeral(`${nameOf(user)} n'a pas encore joué.`);
  const pos = game.positions(player, market);
  const total = pos.reduce((s, p) => s + p.value, 0);
  const cost = pos.reduce((s, p) => s + p.cost, 0);
  const embed = new EmbedBuilder()
    .setColor(COLORS.gold)
    .setTitle(`💼 Portefeuille de ${nameOf(user)}`)
    .setThumbnail(user.displayAvatarURL?.() || null);
  if (!pos.length) {
    embed.setDescription(`Aucun placement pour l'instant. Voir \`${PREFIX}marche\` puis \`${PREFIX}acheter\`.`);
  } else {
    const lines = pos.slice(0, 20).map((p) => `${p.asset.emoji} \`${p.asset.id}\` ×${f.qty(p.qty)} — **${f.money(p.value)}** ${f.trend(p.pnl / p.cost)} ${f.pct(p.pnl / p.cost)}`);
    embed.setDescription(`${lines.join('\n')}\n\nValeur des placements : **${f.money(total)}** (${f.pct(cost ? total / cost - 1 : 0)})`);
  }
  embed.addFields(
    { name: 'Liquidités', value: f.money(player.coins), inline: true },
    { name: 'Patrimoine total', value: f.money(game.netWorth(player, market)), inline: true },
    { name: 'Gains réalisés', value: `${player.stats.realized >= 0 ? '+' : '-'}${f.money(Math.abs(player.stats.realized))}`, inline: true },
    { name: 'Dividendes reçus', value: f.money(player.stats.dividends), inline: true },
  );
  return { embeds: [embed] };
}

// ---------- Entreprise ----------

function handleFound(user, name) {
  const player = storage.getPlayer(user.id);
  const res = game.found(player, name);
  if (!res.ok) return ephemeral(`❌ ${res.error}`);
  storage.save();
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.company)
        .setTitle(`🎉 ${res.company.name} est née !`)
        .setDescription(
          `Votre entreprise gagne **${f.money(game.revenuePerHour(res.company))} par heure**, même quand vous n'êtes pas là.\n` +
            `Pensez à \`${PREFIX}encaisser\` : la caisse a un plafond. Puis \`${PREFIX}ameliorer\` pour grandir et \`${PREFIX}marche\` pour investir.`,
        ),
    ],
    components: [companyButtons()],
  };
}

function handleCompany(user, viewer = user) {
  const player = storage.findPlayer(user.id);
  const own = user.id === viewer.id;
  if (!player?.company) {
    return ephemeral(own ? `Vous n'avez pas encore d'entreprise. Créez-la avec \`${PREFIX}fonder <nom>\`.` : `${nameOf(user)} n'a pas d'entreprise.`);
  }
  const c = player.company;
  game.accrue(c);
  const cap = game.cashCapacity(c);
  const full = c.pending >= cap - 0.5;
  const embed = new EmbedBuilder()
    .setColor(COLORS.company)
    .setTitle(`🏢 ${c.name}${c.ticker ? ` · \`${c.ticker}\`` : ''}`)
    .setDescription(`Dirigée par **${nameOf(user)}** depuis <t:${Math.floor(c.foundedAt / 1000)}:D>`)
    .addFields(
      { name: 'Revenus', value: `${f.money(game.revenuePerHour(c))} / h`, inline: true },
      { name: 'Caisse', value: `${f.money(c.pending)} / ${f.money(cap)}${full ? ' ⚠️ **pleine**' : ''}`, inline: true },
      { name: 'Valorisation', value: f.money(game.valuation(c)), inline: true },
      { name: 'Équipement', value: UPGRADE_KEYS.map((k) => `${UPGRADES[k].emoji} ${UPGRADES[k].label} : ${game.tier(c, k).name}`).join('\n') },
    );
  if (c.ticker) {
    const asset = M.getAsset(storage.getMarket(), c.ticker);
    if (asset) embed.addFields({ name: '🔔 En bourse', value: `\`${c.ticker}\` à **${f.price(asset.price)}** · ${f.qty(game.totalHeld(storage.allPlayers(), c.ticker))}/${asset.shares} actions détenues` });
  } else if (own) {
    embed.setFooter({ text: c.levels.employes >= ECONOMY.ipoMinEmployes ? `Prête pour l'entrée en bourse : ${PREFIX}ipo` : `Entrée en bourse possible au niveau d'employés « ${UPGRADES.employes.tiers[ECONOMY.ipoMinEmployes].name} »` });
  }
  return { embeds: [embed], components: own ? [companyButtons()] : [] };
}

function handleCollect(user) {
  const player = storage.getPlayer(user.id);
  if (!player.company) return ephemeral(`Vous n'avez pas encore d'entreprise. Créez-la avec \`${PREFIX}fonder <nom>\`.`);
  const res = game.collect(player, { players: storage.allPlayers() });
  if (!res.ok) return ephemeral(`⏳ ${res.error}`);
  storage.save();
  const lines = [`💰 **${player.company.name}** vous rapporte **${f.money(res.amount)}**.`];
  if (res.bonus) lines.push(`📣 **Coup de pub !** +${f.money(res.bonus)} de bonus.`);
  if (res.payout) lines.push(`🔔 ${f.money(res.payout)} reversés en dividendes à ${res.holderCount} actionnaire(s).`);
  const embed = new EmbedBuilder().setColor(COLORS.gold).setDescription(lines.join('\n'));
  if (res.audit) embed.addFields({ name: '🧾 Contrôle fiscal !', value: `Le fisc vous prélève **${f.money(res.audit)}**. Un service juridique réduit ce risque.` });
  embed.setFooter({ text: `Solde : ${Math.floor(player.coins).toLocaleString('fr-FR')} pièces` });
  return { embeds: [embed], components: [companyButtons()] };
}

function handleWork(user) {
  const player = storage.getPlayer(user.id);
  const res = game.work(player);
  if (!res.ok) return ephemeral(`😮‍💨 Vous avez déjà travaillé. Réessayez dans **${f.duration(res.remainingMs)}**.`);
  storage.save();
  const jobs = ['livré des colis', 'fait la plonge', 'donné des cours particuliers', 'réparé des ordinateurs', 'tenu la caisse', 'promené des chiens'];
  const job = jobs[Math.floor(Math.random() * jobs.length)];
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.gold)
        .setDescription(`💼 Vous avez ${job} et gagné **${f.money(res.pay)}**.`)
        .setFooter({ text: `Solde : ${Math.floor(player.coins).toLocaleString('fr-FR')} pièces · prochain travail dans 1 h` }),
    ],
  };
}

function upgradeStat(key, t) {
  switch (key) {
    case 'employes': return `${f.money(t.revenue)} / h`;
    case 'locaux': return `caisse de ${t.hours} h`;
    case 'marketing': return `${Math.round(t.bonusChance * 100)} % de coup de pub`;
    case 'juridique': return `risque fiscal ×${t.auditFactor}`;
    default: return '';
  }
}

function handleUpgradeList(user) {
  const player = storage.getPlayer(user.id);
  if (!player.company) return ephemeral(`Vous n'avez pas encore d'entreprise. Créez-la avec \`${PREFIX}fonder <nom>\`.`);
  const c = player.company;
  const embed = new EmbedBuilder()
    .setColor(COLORS.company)
    .setTitle(`🛠️ Améliorer ${c.name}`)
    .setDescription(`Solde : **${f.money(player.coins)}** · \`${PREFIX}ameliorer <catégorie>\` achète le niveau suivant.`);
  for (const key of UPGRADE_KEYS) {
    const cat = UPGRADES[key];
    const lvl = c.levels[key];
    const lines = cat.tiers.map((t, i) => {
      const status = i === lvl ? '✅' : i < lvl ? '✔️' : f.money(t.price);
      return `${i === lvl ? '**' : ''}${t.name}${i === lvl ? '**' : ''} — ${upgradeStat(key, t)} · ${status}`;
    });
    embed.addFields({ name: `${cat.emoji} ${cat.label} · \`${key}\``, value: `-# ${cat.description}\n${lines.join('\n')}` });
  }
  return { embeds: [embed] };
}

function handleUpgrade(user, text) {
  if (!text) return handleUpgradeList(user);
  const key = findUpgrade(text);
  if (!key) return ephemeral(`❓ Catégorie inconnue. Choix : ${UPGRADE_KEYS.map((k) => `\`${k}\``).join(', ')}.`);
  const player = storage.getPlayer(user.id);
  const res = game.upgrade(player, key);
  if (!res.ok) return ephemeral(`❌ ${res.error}`);
  storage.save();
  const cat = UPGRADES[key];
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.up)
        .setDescription(`${cat.emoji} **${player.company.name}** passe à « **${res.tier.name}** » (${upgradeStat(key, res.tier)}) pour ${f.money(res.tier.price)}.`)
        .setFooter({ text: `Solde : ${Math.floor(player.coins).toLocaleString('fr-FR')} pièces` }),
    ],
  };
}

function handleIpo(user) {
  const player = storage.getPlayer(user.id);
  const res = game.ipo(player, storage.getMarket());
  if (!res.ok) return ephemeral(`❌ ${res.error}`);
  storage.save();
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.gold)
        .setTitle(`🔔 ${player.company.name} entre en bourse !`)
        .setDescription(
          `Code : \`${res.ticker}\` · prix d'introduction : **${f.price(res.price)}** ${f.COIN} (valorisation ${f.money(res.valuation)}).\n` +
            `Vous levez **${f.money(res.raise)}** auprès des investisseurs.\n\n` +
            `Les autres joueurs peuvent maintenant acheter vos ${ECONOMY.ipoShares} actions avec \`${PREFIX}acheter ${res.ticker} <quantité>\`. ` +
            `À chaque encaissement, ${ECONOMY.ipoDividend * 100} % (au prorata des actions détenues) leur est reversé. ` +
            'Le cours suit la valeur de votre entreprise : si vous n\'encaissez plus pendant 48 h, il s\'effondre.',
        ),
    ],
  };
}

function handleNews() {
  const news = storage.getMarket().news.slice(0, 10);
  const embed = new EmbedBuilder().setColor(COLORS.info).setTitle('📰 Nouvelles du marché');
  embed.setDescription(news.length ? news.map((n) => `<t:${Math.floor(n.at / 1000)}:R> ${n.text}`).join('\n').slice(0, 4000) : 'Calme plat pour le moment…');
  return { embeds: [embed] };
}

async function handleLeaderboard(client) {
  const market = storage.getMarket();
  const top = storage
    .allPlayers()
    .map((p) => ({ p, worth: game.netWorth(p, market) }))
    .sort((a, b) => b.worth - a.worth)
    .slice(0, 10);
  if (!top.length) return ephemeral('Personne n\'a encore joué !');
  const medals = ['🥇', '🥈', '🥉'];
  const lines = await Promise.all(
    top.map(async ({ p, worth }, i) => {
      const u = await client.users?.fetch(p.id).catch(() => null);
      const company = p.company ? ` · 🏢 ${p.company.name}${p.company.ticker ? ` (\`${p.company.ticker}\`)` : ''}` : '';
      return `${medals[i] ?? `**${i + 1}.**`} ${u ? u.username : 'Inconnu'} — **${f.money(worth)}**${company}`;
    }),
  );
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(COLORS.gold)
        .setTitle('🏆 Les plus grandes fortunes')
        .setDescription(lines.join('\n'))
        .setFooter({ text: 'Patrimoine = liquidités + placements + valeur de l\'entreprise' }),
    ],
  };
}

// ---------- Administration ----------

const isAdmin = (permissions) => Boolean(permissions?.has(PermissionFlagsBits.ManageGuild));

function handleGive(admin, target, amount) {
  if (!target) return ephemeral(`❓ Indiquez le joueur, par exemple \`${PREFIX}give @joueur 500\`.`);
  if (target.bot) return ephemeral('🤖 Les bots ne jouent pas en bourse.');
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > MAX_GIVE) {
    return ephemeral(`❌ Le montant doit être un entier entre -${MAX_GIVE.toLocaleString('fr-FR')} et ${MAX_GIVE.toLocaleString('fr-FR')}, différent de 0.`);
  }
  const player = storage.getPlayer(target.id);
  const applied = game.addCoins(player, amount);
  storage.save();
  console.log(`[give] ${admin.username} (${admin.id}) -> ${target.username} (${target.id}) : ${applied}, solde ${player.coins}`);
  const text = applied >= 0 ? `🎁 **${f.money(applied)}** donnés à **${nameOf(target)}** !` : `💸 **${f.money(-applied)}** retirés à **${nameOf(target)}**.`;
  return { embeds: [new EmbedBuilder().setColor(applied >= 0 ? COLORS.up : COLORS.down).setDescription(text)] };
}

function handleActivate(guildId, key) {
  if (guilds.isAllowed(guildId)) return ephemeral('✅ Ce serveur est déjà activé.');
  if (!key || !process.env.ACTIVATION_KEY || key !== process.env.ACTIVATION_KEY) {
    return ephemeral('❌ Clé invalide. Demandez la clé d\'activation au propriétaire du bot.');
  }
  guilds.allow(guildId);
  return ephemeral(`✅ Serveur activé ! Tapez \`${PREFIX}aide\` pour commencer, et \`${PREFIX}salon\` dans le salon où publier les nouvelles du marché.`);
}

function handleNewsChannel(guildId, channelId, stop) {
  guilds.setNewsChannel(guildId, stop ? null : channelId);
  return ephemeral(stop ? '🔕 Les nouvelles du marché ne seront plus publiées sur ce serveur.' : `📰 Les nouvelles du marché seront publiées dans <#${channelId}>.`);
}

const NOT_ACTIVATED = (cmd) => `🔒 Ce serveur n'est pas encore activé. Un administrateur doit utiliser \`${cmd} <clé>\` avec la clé fournie par le propriétaire du bot.`;

// ---------- Routage slash ----------

async function handleInteraction(interaction) {
  if (interaction.isAutocomplete()) {
    const focused = interaction.options.getFocused(true);
    const results = focused.name === 'actif' ? suggestAssets(storage.getMarket(), focused.value) : [];
    return interaction.respond(results).catch(() => {});
  }

  if (interaction.guildId && !guilds.isAllowed(interaction.guildId) && !(interaction.isChatInputCommand() && ['activer', 'aide'].includes(interaction.commandName))) {
    if (interaction.isRepliable()) return interaction.reply(ephemeral(NOT_ACTIVATED('/activer')));
    return;
  }

  if (interaction.isButton()) {
    if (interaction.customId === 'collect') return interaction.reply(handleCollect(interaction.user));
    if (interaction.customId === 'work') return interaction.reply(handleWork(interaction.user));
    return;
  }
  if (!interaction.isChatInputCommand()) return;

  const { user, options } = interaction;
  const adminOnly = () => interaction.reply(ephemeral('⛔ Cette commande est réservée aux administrateurs du serveur.'));

  switch (interaction.commandName) {
    case 'aide': return interaction.reply(handleHelp());
    case 'marche': return interaction.reply(handleMarket());
    case 'cours': return interaction.reply(handleQuote(user, options.getString('actif', true)));
    case 'acheter': return interaction.reply(handleBuy(user, options.getString('actif', true), options.getString('quantite', true)));
    case 'vendre': return interaction.reply(handleSell(user, options.getString('actif', true), options.getString('quantite')));
    case 'portefeuille': return interaction.reply(handlePortfolio(options.getUser('joueur') ?? user));
    case 'fonder': return interaction.reply(handleFound(user, options.getString('nom', true)));
    case 'entreprise': return interaction.reply(handleCompany(options.getUser('joueur') ?? user, user));
    case 'encaisser': return interaction.reply(handleCollect(user));
    case 'travailler': return interaction.reply(handleWork(user));
    case 'ameliorer': return interaction.reply(handleUpgrade(user, options.getString('categorie')));
    case 'ipo': return interaction.reply(handleIpo(user));
    case 'actus': return interaction.reply(handleNews());
    case 'classement': return interaction.reply(await handleLeaderboard(interaction.client));
    case 'give':
      if (!isAdmin(interaction.memberPermissions)) return adminOnly();
      return interaction.reply(handleGive(user, options.getUser('joueur', true), options.getInteger('montant', true)));
    case 'salon':
      if (!isAdmin(interaction.memberPermissions)) return adminOnly();
      return interaction.reply(handleNewsChannel(interaction.guildId, interaction.channelId, options.getBoolean('arreter') ?? false));
    case 'activer':
      if (!isAdmin(interaction.memberPermissions)) return adminOnly();
      return interaction.reply(handleActivate(interaction.guildId, options.getString('cle', true)));
  }
}

module.exports = {
  PREFIX,
  definitions,
  handleInteraction,
  isAdmin,
  parseQty,
  NOT_ACTIVATED,
  handlers: {
    help: handleHelp,
    market: handleMarket,
    quote: handleQuote,
    buy: handleBuy,
    sell: handleSell,
    portfolio: handlePortfolio,
    found: handleFound,
    company: handleCompany,
    collect: handleCollect,
    work: handleWork,
    upgrade: handleUpgrade,
    ipo: handleIpo,
    news: handleNews,
    leaderboard: handleLeaderboard,
    give: handleGive,
    activate: handleActivate,
    newsChannel: handleNewsChannel,
  },
};

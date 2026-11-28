// Commandes avec préfixe dans le chat (par défaut « $ », pour ne pas croiser le bot de pêche en « ! »).
// Elles réutilisent les mêmes réponses que les commandes slash.
const { handlers, isAdmin, parseQty, PREFIX, NOT_ACTIVATED } = require('./commands');
const { normalize } = require('./match');
const guilds = require('./guilds');

// Alias → commande. Tout le reste est ignoré (autres bots qui utilisent le même préfixe).
const ALIASES = {
  aide: 'aide', help: 'aide',
  marche: 'marche', m: 'marche', bourse: 'marche',
  cours: 'cours', c: 'cours',
  acheter: 'acheter', a: 'acheter', buy: 'acheter',
  vendre: 'vendre', v: 'vendre', sell: 'vendre',
  portefeuille: 'portefeuille', pf: 'portefeuille', wallet: 'portefeuille',
  fonder: 'fonder',
  entreprise: 'entreprise', ent: 'entreprise',
  encaisser: 'encaisser', e: 'encaisser', collect: 'encaisser',
  travailler: 'travailler', w: 'travailler', work: 'travailler',
  ameliorer: 'ameliorer', up: 'ameliorer',
  ipo: 'ipo',
  actus: 'actus', news: 'actus',
  classement: 'classement', top: 'classement',
  give: 'give', donner: 'give',
  salon: 'salon',
  activer: 'activer',
};
const ALWAYS_ALLOWED = new Set(['activer', 'aide']);

const isQty = (text) => {
  const q = parseQty(text);
  return q !== null && !Number.isNaN(q);
};

/** Sépare « Boulangeries Dorval 5 » en actif + quantité (la quantité est le dernier mot, si c'en est une). */
function splitAssetQty(args) {
  if (args.length >= 2 && isQty(args[args.length - 1])) {
    return { asset: args.slice(0, -1).join(' '), qty: args[args.length - 1] };
  }
  return { asset: args.join(' '), qty: null };
}

// Les messages « éphémères » n'existent pas hors commandes slash : on retire ce drapeau.
const toMessage = ({ flags, ...payload }) => ({ ...payload, allowedMentions: { repliedUser: false, parse: [] } });

/** Premier joueur mentionné, en ignorant l'auteur du message auquel on répond. */
function mentioned(message) {
  const repliedId = message.mentions.repliedUser?.id;
  const users = message.mentions.users;
  return users.find?.((u) => u.id !== repliedId) ?? users.first();
}

async function handleMessage(message) {
  if (message.author.bot || !message.content.startsWith(PREFIX)) return;
  if (!message.guild) return;

  const [rawName, ...args] = message.content.slice(PREFIX.length).trim().split(/\s+/).filter(Boolean);
  const name = ALIASES[normalize(rawName || '')];
  if (!name) return;
  const user = message.author;
  const rest = args.join(' ');

  if (!ALWAYS_ALLOWED.has(name) && !guilds.isAllowed(message.guild.id)) {
    return message.reply(toMessage({ content: NOT_ACTIVATED(`${PREFIX}activer`) }));
  }
  const adminOnly = { content: '⛔ Cette commande est réservée aux administrateurs du serveur (permission « Gérer le serveur »).' };

  let reply;
  switch (name) {
    case 'aide': reply = handlers.help(); break;
    case 'marche': reply = handlers.market(); break;
    case 'cours': reply = handlers.quote(user, rest); break;
    case 'acheter': {
      const { asset, qty } = splitAssetQty(args);
      reply = handlers.buy(user, asset, qty);
      break;
    }
    case 'vendre': {
      const { asset, qty } = splitAssetQty(args);
      reply = handlers.sell(user, asset, qty);
      break;
    }
    case 'portefeuille': reply = handlers.portfolio(mentioned(message) ?? user); break;
    case 'fonder':
      reply = rest ? handlers.found(user, rest) : { content: `❓ Donnez un nom : \`${PREFIX}fonder Pizzas Martin\`.` };
      break;
    case 'entreprise': reply = handlers.company(mentioned(message) ?? user, user); break;
    case 'encaisser': reply = handlers.collect(user); break;
    case 'travailler': reply = handlers.work(user); break;
    case 'ameliorer': reply = handlers.upgrade(user, rest || null); break;
    case 'ipo': reply = handlers.ipo(user); break;
    case 'actus': reply = handlers.news(); break;
    case 'classement': reply = await handlers.leaderboard(message.client); break;
    case 'give': {
      if (!isAdmin(message.member?.permissions)) { reply = adminOnly; break; }
      const amountArg = args.find((a) => /^[-+]?\d[\d\s_.]*$/.test(a));
      const amount = amountArg ? Number(amountArg.replace(/[\s_.]/g, '')) : NaN;
      reply = handlers.give(user, mentioned(message), amount);
      break;
    }
    case 'salon': {
      if (!isAdmin(message.member?.permissions)) { reply = adminOnly; break; }
      const stop = ['off', 'stop', 'arreter', 'non'].includes(normalize(args[0] || ''));
      reply = handlers.newsChannel(message.guild.id, message.channel.id, stop);
      break;
    }
    case 'activer': {
      if (!isAdmin(message.member?.permissions)) {
        reply = { content: '⛔ Seul un administrateur du serveur (permission « Gérer le serveur ») peut activer le bot.' };
        break;
      }
      reply = handlers.activate(message.guild.id, args[0]);
      break;
    }
  }
  await message.reply(toMessage(reply));
}

module.exports = { PREFIX, handleMessage, splitAssetQty };

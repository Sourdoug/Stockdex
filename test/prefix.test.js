const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');

// Sauvegardes isolées pour ne pas toucher aux vraies données.
process.env.DATA_FILE = path.join(os.tmpdir(), `bourse-test-players-${process.pid}.json`);
process.env.MARKET_FILE = path.join(os.tmpdir(), `bourse-test-market-${process.pid}.json`);
process.env.GUILDS_FILE = path.join(os.tmpdir(), `bourse-test-guilds-${process.pid}.json`);
process.env.ACTIVATION_KEY = 'sesame-test';
delete process.env.PREFIX;

const { handleMessage, splitAssetQty } = require('../src/prefix');
const { parseQty, definitions } = require('../src/commands');
const { findAsset, suggestAssets } = require('../src/match');
const storage = require('../src/storage');
const guilds = require('../src/guilds');

guilds.load();
guilds.allow('g1');

const emptyMentions = { users: { first: () => undefined, find: () => undefined } };

function fakeMessage(content, { userId = 'u1', guildId = 'g1', admin = false, mentions = emptyMentions } = {}) {
  const msg = {
    content,
    author: { id: userId, bot: false, username: `joueur-${userId}`, displayAvatarURL: () => '' },
    guild: guildId ? { id: guildId } : null,
    channel: { id: 'c1' },
    member: { permissions: { has: () => admin } },
    mentions,
    client: { users: { fetch: async (id) => ({ username: `joueur-${id}` }) } },
    replies: [],
    reply: async (payload) => msg.replies.push(payload),
  };
  return msg;
}

const text = (payload) => payload.content ?? payload.embeds?.map((e) => JSON.stringify(e.toJSON())).join('\n') ?? '';

async function run(content, opts) {
  const m = fakeMessage(content, opts);
  await handleMessage(m);
  return m.replies;
}

test('parseQty comprend les nombres, les virgules et « max »', () => {
  assert.equal(parseQty('10'), 10);
  assert.equal(parseQty('0,5'), 0.5);
  assert.equal(parseQty('tout'), 'max');
  assert.equal(parseQty('MAX'), 'max');
  assert.equal(parseQty(''), null);
  assert.ok(Number.isNaN(parseQty('abc')));
});

test('splitAssetQty accepte les noms en plusieurs mots', () => {
  assert.deepEqual(splitAssetQty(['Boulangeries', 'Dorval', '5']), { asset: 'Boulangeries Dorval', qty: '5' });
  assert.deepEqual(splitAssetQty(['NEBM']), { asset: 'NEBM', qty: null });
});

test('recherche d\'un actif par code, nom ou début de nom', () => {
  const market = storage.getMarket();
  assert.equal(findAsset(market, 'nebm').id, 'NEBM');
  assert.equal(findAsset(market, 'Éthernité').id, 'ETN');
  assert.equal(findAsset(market, 'gigafro').id, 'GFRM');
  assert.equal(findAsset(market, 'zzz'), null);
  assert.ok(suggestAssets(market, 'q').some((s) => s.value === 'QNTX'));
});

test('ignore les messages sans préfixe, de bots, ou les commandes inconnues', async () => {
  assert.equal((await run('marche')).length, 0);
  assert.equal((await run('!marche')).length, 0); // préfixe du bot de pêche
  assert.equal((await run('$pecher')).length, 0);
  const bot = fakeMessage('$marche');
  bot.author.bot = true;
  await handleMessage(bot);
  assert.equal(bot.replies.length, 0);
});

test('serveur non activé : seules aide et activer répondent', async () => {
  const [locked] = await run('$marche', { guildId: 'g2' });
  assert.match(locked.content, /pas encore activé/);
  const [help] = await run('$aide', { guildId: 'g2' });
  assert.ok(help.embeds);
  const [bad] = await run('$activer mauvaise', { guildId: 'g2', admin: true });
  assert.match(bad.content, /Clé invalide/);
  const [ok] = await run('$activer sesame-test', { guildId: 'g2', admin: true });
  assert.match(ok.content, /Serveur activé/);
  const [market] = await run('$m', { guildId: 'g2' });
  assert.ok(market.embeds);
});

test('$marche et $cours affichent les cours', async () => {
  const [m] = await run('$marche');
  assert.match(text(m), /NEBM/);
  assert.match(text(m), /MiaouCoin/);
  const [c] = await run('$cours ethernite');
  assert.match(text(c), /Ethernité \(ETN\)/);
  const [unknown] = await run('$cours zzz');
  assert.match(unknown.content, /Actif inconnu/);
});

test('parcours complet : fonder, encaisser, améliorer, acheter, vendre, portefeuille', async () => {
  const opts = { userId: 'p1' };
  const [found] = await run('$fonder Pizzas Martin', opts);
  assert.match(text(found), /Pizzas Martin est née/);

  const player = storage.getPlayer('p1');
  player.company.lastUpdate -= 3 * 3_600_000; // 3 h plus tard
  const [collect] = await run('$encaisser', opts);
  assert.match(text(collect), /vous rapporte/);

  const [list] = await run('$ameliorer', opts);
  assert.match(text(list), /Employés/);
  const [up] = await run('$ameliorer employés', opts);
  assert.match(text(up), /2 stagiaires/);

  const [buy] = await run('$acheter DORV 5', opts);
  assert.match(text(buy), /achète/);
  assert.equal(player.holdings.DORV.qty, 5);
  const [noQty] = await run('$acheter DORV', opts);
  assert.match(noQty.content, /Indiquez une quantité/);

  const [pf] = await run('$pf', opts);
  assert.match(text(pf), /DORV/);

  const [sell] = await run('$vendre dorval', opts);
  assert.match(text(sell), /vend/);
  assert.equal(player.holdings.DORV, undefined);

  const [ent] = await run('$ent', opts);
  assert.match(text(ent), /Pizzas Martin/);
  assert.equal(ent.flags, undefined); // pas d'éphémère hors slash
});

test('$travailler puis temps d\'attente', async () => {
  const [w] = await run('$w', { userId: 'p2' });
  assert.match(text(w), /gagné/);
  const [again] = await run('$travailler', { userId: 'p2' });
  assert.match(again.content, /Réessayez dans/);
});

test('$ipo refuse une petite entreprise', async () => {
  await run('$fonder Mini', { userId: 'p3' });
  const [res] = await run('$ipo', { userId: 'p3' });
  assert.match(res.content, /trop petite/);
});

test('$classement trie par patrimoine', async () => {
  storage.getPlayer('riche').coins = 9_999_999;
  const [top] = await run('$top');
  assert.match(text(top), /🥇 joueur-riche/);
});

test('commandes admin : refusées sans permission, $give et $salon avec', async () => {
  const target = { id: 'cible', bot: false, username: 'cible' };
  const mentions = { users: { first: () => target, find: () => target } };
  const [denied] = await run('$give @cible 500', { mentions });
  assert.match(denied.content, /réservée aux administrateurs/);
  const before = storage.getPlayer('cible').coins;
  await run('$give @cible 500', { mentions, admin: true });
  assert.equal(storage.getPlayer('cible').coins, before + 500);

  const [salon] = await run('$salon', { admin: true });
  assert.match(salon.content, /publiées dans <#c1>/);
  assert.deepEqual(guilds.newsTargets(), ['c1']);
  await run('$salon off', { admin: true });
  assert.deepEqual(guilds.newsTargets(), []);
});

test('toutes les commandes slash sont valides', () => {
  const names = definitions.map((d) => d.toJSON().name);
  assert.equal(new Set(names).size, names.length);
  for (const n of ['marche', 'cours', 'acheter', 'vendre', 'fonder', 'encaisser', 'ipo', 'activer']) assert.ok(names.includes(n), n);
});

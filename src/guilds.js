// Serveurs autorisés (activation par clé) et salon des nouvelles du marché de chaque serveur.
const fs = require('node:fs');
const path = require('node:path');

const FILE = process.env.GUILDS_FILE || path.join(__dirname, '..', 'data', 'guilds.json');

let allowed = new Set();
let newsChannels = {};

function load() {
  // ALLOWED_GUILDS (.env) : serveurs pré-autorisés sans passer par la clé.
  const fromEnv = (process.env.ALLOWED_GUILDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  allowed = new Set(fromEnv);
  newsChannels = {};
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const id of raw.allowed || []) allowed.add(id);
    newsChannels = raw.news || {};
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('Impossible de lire la configuration des serveurs :', err);
  }
}

function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ allowed: [...allowed], news: newsChannels }, null, 2));
}

const isAllowed = (guildId) => allowed.has(guildId);

function allow(guildId) {
  allowed.add(guildId);
  save();
}

/** channelId = null pour désactiver les nouvelles sur ce serveur. */
function setNewsChannel(guildId, channelId) {
  if (channelId) newsChannels[guildId] = channelId;
  else delete newsChannels[guildId];
  save();
}

/** Salons où publier les nouvelles (serveurs activés uniquement). */
const newsTargets = () => Object.entries(newsChannels).filter(([g]) => allowed.has(g)).map(([, c]) => c);

module.exports = { load, isAllowed, allow, setNewsChannel, newsTargets };

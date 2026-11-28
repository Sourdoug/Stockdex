// Sauvegarde JSON des joueurs et de l'état du marché.
const fs = require('node:fs');
const path = require('node:path');
const { createPlayer, normalizePlayer } = require('./game');
const { createMarket, normalizeMarket } = require('./market');

const DATA_DIR = path.join(__dirname, '..', 'data');
const PLAYERS_FILE = process.env.DATA_FILE || path.join(DATA_DIR, 'players.json');
const MARKET_FILE = process.env.MARKET_FILE || path.join(DATA_DIR, 'market.json');

let players = {};
let market = createMarket();

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`Impossible de lire ${file} :`, err);
    return null;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file); // écriture atomique
}

function load() {
  const rawPlayers = readJson(PLAYERS_FILE) || {};
  players = Object.fromEntries(Object.entries(rawPlayers).map(([id, p]) => [id, normalizePlayer(p)]));
  const rawMarket = readJson(MARKET_FILE);
  market = rawMarket ? normalizeMarket(rawMarket) : createMarket();
}

function save() {
  writeJson(PLAYERS_FILE, players);
  writeJson(MARKET_FILE, market);
}

function getPlayer(userId) {
  if (!players[userId]) players[userId] = createPlayer(userId);
  return players[userId];
}

const findPlayer = (userId) => players[userId] ?? null;
const allPlayers = () => Object.values(players);
const getMarket = () => market;

module.exports = { load, save, getPlayer, findPlayer, allPlayers, getMarket };

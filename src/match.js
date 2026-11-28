// Recherche d'un actif ou d'une amélioration par code ou par nom (accents et majuscules ignorés).
const { listAssets } = require('./market');
const { UPGRADES, UPGRADE_KEYS } = require('./data/company');

const normalize = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');

/** Trouve par code ou nom exact ; sinon par sous-chaîne s'il n'y a qu'un résultat. */
function findByText(list, text, getId, getName) {
  const q = normalize(text);
  if (!q) return null;
  const exact = list.find((x) => normalize(getId(x)) === q || normalize(getName(x)) === q);
  if (exact) return exact;
  const partial = list.filter((x) => normalize(getId(x)).includes(q) || normalize(getName(x)).includes(q));
  return partial.length === 1 ? partial[0] : null;
}

const findAsset = (market, text) => findByText(listAssets(market), text, (a) => a.id, (a) => a.name);
const findUpgrade = (text) => findByText(UPGRADE_KEYS, text, (k) => k, (k) => UPGRADES[k].label);

/** Suggestions pour l'autocomplétion des commandes slash (25 max). */
function suggestAssets(market, text) {
  const q = normalize(text);
  return listAssets(market)
    .filter((a) => !q || normalize(a.id).includes(q) || normalize(a.name).includes(q))
    .slice(0, 25)
    .map((a) => ({ name: `${a.id} — ${a.name}`, value: a.id }));
}

module.exports = { normalize, findAsset, findUpgrade, suggestAssets };

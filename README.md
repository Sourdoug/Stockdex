# 📈 Stockdex — le jeu de bourse pour Discord

![Logo Stockdex](docs/logo.png)

Mini-jeu de bourse pour Discord : votre entreprise vous rapporte de l'argent chaque heure, vous le placez dans des **entreprises et des cryptos fictives**, puis vous faites entrer votre propre entreprise en bourse pour que les autres joueurs investissent dedans.

Tout est fictif : aucune vraie monnaie, aucune vraie entreprise.

## Commandes

Préfixe : `$` (modifiable avec `PREFIX=` dans `.env`). Il est volontairement différent du `!` du bot de pêche, pour que les deux bots puissent cohabiter sur un même serveur. Les mêmes commandes existent en commandes slash (`/marche`…).

| Commande | Description |
|---|---|
| `$fonder <nom>` | Créer son entreprise |
| `$entreprise` (`$ent`) / `$ent @joueur` | Revenus, caisse, valorisation, équipement (boutons **Encaisser** / **Travailler**) |
| `$encaisser` (`$e`) | Récupérer l'argent de la caisse |
| `$travailler` (`$w`) | Un petit salaire, une fois par heure |
| `$ameliorer` / `$ameliorer employes` | Voir les améliorations / acheter le niveau suivant |
| `$ipo` | Faire entrer son entreprise en bourse |
| `$marche` (`$m`) | Tous les cours avec la variation sur 24 h |
| `$cours NEBM` (`$c`) | Détail, mini-graphique 24 h, liquidité, nouvelles |
| `$acheter NEBM 10` (`$a`) | Acheter (`0,5` pour les cryptos, `max` pour tout son argent) |
| `$vendre NEBM 5` (`$v`) | Vendre (`$vendre NEBM` = tout vendre) |
| `$portefeuille` (`$pf`) / `$pf @joueur` | Placements, plus/moins-values, patrimoine |
| `$actus` | Les 10 dernières nouvelles du marché |
| `$classement` (`$top`) | Top 10 par patrimoine total |
| `$aide` | Règles et commandes |
| `$give @joueur 500` | **Admin** : donner des pièces (négatif pour en retirer) |
| `$salon` / `$salon off` | **Admin** : publier les nouvelles du marché dans ce salon / arrêter |
| `$activer <clé>` | **Admin** : activer le bot sur ce serveur |

Les noms marchent aussi à la place des codes, sans accents ni majuscules : `$acheter boulangeries dorval 5`, `$cours ethernite`.

## Règles du jeu

### 🏢 L'entreprise : d'où vient l'argent

Chaque joueur commence avec **1 000 pièces** et fonde une entreprise. Elle gagne de l'argent **chaque heure, même hors ligne**, mais la **caisse a un plafond** : il faut revenir `$encaisser` régulièrement.

| Amélioration | Effet |
|---|---|
| 👥 Employés | Revenus par heure (40 → 18 000) |
| 🏢 Locaux | Taille de la caisse (3 h → 48 h de revenus) |
| 📣 Marketing | Chance d'un **coup de pub** (+50 %) à chaque encaissement |
| ⚖️ Juridique | Réduit le risque de **contrôle fiscal** (3 % de chance par encaissement de perdre 10 à 20 % de son solde) |

**Valorisation** = argent investi en améliorations + 5 jours de revenus. Elle compte dans le patrimoine.

### 📊 Le marché

- **8 actions** : Nébula Motors, Quantix IA, Boulangeries Dorval, Lumen Énergie, Orbital Fret, MédiPlus, Gigafromage SA, AquaPure. Chacune a sa volatilité, et certaines versent un **dividende chaque jour** à minuit UTC (Dorval, Lumen…).
- **4 cryptos** : BitPoisson 🐟, Ethernité 💎, une **memecoin** 🐱 (très volatile, et un **rug pull** tous les 3-4 jours en moyenne : les détenteurs perdent tout, puis une nouvelle memecoin la remplace) et **Stablo**, un stablecoin qui reste autour de 1.
- **Mise à jour toutes les 10 minutes.** Chaque prix oscille autour d'une « vraie valeur » qui dérive lentement, ce qui crée des tendances sur plusieurs jours.
- **Nouvelles** 📰 : environ 6 par jour, chacune fait bondir ou chuter un titre de 5 à 30 % (bien plus pour la memecoin). Elles sont publiées dans le salon choisi avec `$salon`.
- **Offre et demande** : un gros achat fait monter le cours, une grosse vente le fait baisser. Acheter puis revendre aussitôt ne rapporte rien : on perd seulement les frais. Un ordre est limité en taille.
- **Frais de courtage** : 0,5 % par ordre.

### 🔔 L'entrée en bourse (IPO)

Avec au moins le niveau d'employés **PME (20 salariés)**, `$ipo` fait entrer votre entreprise en bourse :

- Vous touchez immédiatement **20 % de sa valorisation**.
- **1 000 actions** sont mises en vente. Les autres joueurs (et vous-même) peuvent les acheter tant qu'il en reste.
- À chaque encaissement, **25 % de ce que vous encaissez**, en proportion des actions détenues, est reversé aux actionnaires.
- Le cours suit la valorisation de votre entreprise : améliorez-la et il monte. Si vous n'encaissez plus pendant **48 h**, il est **divisé par deux**.

Les réglages se trouvent dans [`src/data/assets.js`](src/data/assets.js) (actifs) et [`src/data/company.js`](src/data/company.js) (entreprise, IPO).

## Installation

Prérequis : [Node.js](https://nodejs.org) 18.17 ou plus, et une **nouvelle application Discord** (pas celle du bot de pêche).

1. Sur le [portail développeur Discord](https://discord.com/developers/applications), créez une application. Dans l'onglet **Bot** : **Reset Token**, et activez **Message Content Intent**.
2. Invitez le bot : **OAuth2 → URL Generator**, cochez `bot` et `applications.commands`, puis ouvrez l'URL.
3. Configurez et lancez :

```bash
npm install
cp .env.example .env    # remplissez DISCORD_TOKEN, CLIENT_ID, ACTIVATION_KEY (et GUILD_ID pour tester)
npm run deploy          # enregistre les commandes slash
npm start
```

4. Sur le serveur : `$activer <clé>`, puis `$salon` dans le salon qui recevra les nouvelles du marché.

Les données sont sauvegardées dans `data/` (`players.json`, `market.json`, `guilds.json`).

## Tests

```bash
npm test
```

## Structure

```
src/
  index.js            démarrage du bot, mise à jour des cours et publication des nouvelles
  deploy-commands.js  enregistrement des commandes slash
  commands.js         commandes slash et messages Discord
  prefix.js           commandes « $ » dans le chat
  game.js             joueurs, entreprise, ordres, IPO, dividendes
  market.js           évolution des cours, nouvelles, prix des ordres
  match.js            recherche d'un actif / d'une amélioration par nom ou code
  format.js           nombres, pourcentages, mini-graphiques
  storage.js          sauvegarde JSON
  guilds.js           serveurs activés et salons de nouvelles
  data/assets.js      catalogue des actions et cryptos
  data/company.js     améliorations et réglages économiques
test/
  market.test.js      moteur du marché
  game.test.js        logique du jeu
  prefix.test.js      commandes « $ » de bout en bout
```

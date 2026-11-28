require('dotenv').config();
const { Client, GatewayIntentBits, Events, MessageFlags, EmbedBuilder } = require('discord.js');
const storage = require('./storage');
const guilds = require('./guilds');
const game = require('./game');
const { TICK_MS } = require('./market');
const { handleInteraction, PREFIX } = require('./commands');
const { handleMessage } = require('./prefix');

if (!process.env.DISCORD_TOKEN) {
  console.error('DISCORD_TOKEN manquant : copiez .env.example en .env et remplissez-le.');
  process.exit(1);
}

storage.load();
guilds.load();

// MessageContent est un intent « privilégié » : à activer dans le portail développeur
// (Bot > Privileged Gateway Intents > Message Content Intent) pour lire les commandes à préfixe.
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

const NEWS_COLORS = { news: 0x3498db, rug: 0xe74c3c, ipo: 0xf1c40f, dividends: 0x2ecc71 };

/** Publie les évènements du marché dans les salons de nouvelles configurés. */
async function announce(events) {
  if (!events.length) return;
  const embeds = events.slice(0, 10).map((e) =>
    new EmbedBuilder()
      .setColor(NEWS_COLORS[e.type] ?? 0x95a5a6)
      .setDescription(e.type === 'rug' && e.losers ? `${e.text}\n-# ${e.losers} investisseur(s) ont tout perdu.` : e.text),
  );
  for (const channelId of guilds.newsTargets()) {
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (channel?.isTextBased()) {
      await channel.send({ embeds, allowedMentions: { parse: [] } }).catch((err) => console.error(`[news] ${channelId} :`, err.message));
    }
  }
}

/** Vérifie chaque minute si une mise à jour des cours est due (une seule mise à jour après un arrêt). */
async function maybeTick() {
  const market = storage.getMarket();
  if (Date.now() - market.lastTick < TICK_MS) return;
  const events = game.tickAll(market, storage.allPlayers());
  storage.save();
  await announce(events);
}

client.once(Events.ClientReady, (c) => {
  console.log(`📈 Connecté en tant que ${c.user.tag}`);
  setInterval(() => maybeTick().catch(console.error), 60_000);
  maybeTick().catch(console.error);
});

client.on(Events.GuildCreate, async (guild) => {
  console.log(`[guild] rejoint : ${guild.name} (${guild.id})`);
  if (guilds.isAllowed(guild.id)) return;
  const channel = guild.systemChannel ?? guild.channels.cache.find((c) => c.isTextBased?.() && c.viewable);
  if (channel) {
    await channel
      .send(`🔒 Merci de m'avoir invité ! Ce serveur doit être activé avant de pouvoir jouer : un administrateur (permission *Gérer le serveur*) doit entrer \`${PREFIX}activer <clé>\` avec la clé fournie par le propriétaire du bot.`)
      .catch(() => {});
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    await handleInteraction(interaction);
  } catch (err) {
    console.error(err);
    const msg = { content: '❌ Une erreur est survenue.', flags: MessageFlags.Ephemeral };
    if (interaction.isRepliable()) {
      if (interaction.replied || interaction.deferred) await interaction.followUp(msg).catch(() => {});
      else await interaction.reply(msg).catch(() => {});
    }
  }
});

client.on(Events.MessageCreate, async (message) => {
  try {
    await handleMessage(message);
  } catch (err) {
    console.error(err);
    await message.reply('❌ Une erreur est survenue.').catch(() => {});
  }
});

client.login(process.env.DISCORD_TOKEN);

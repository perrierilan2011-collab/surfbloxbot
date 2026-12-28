'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Client, Collection, GatewayIntentBits } = require('discord.js');
const { requireEnv } = require('./config');
const {
  ConfigStore,
  GiveawayStore,
  TicketStore,
  TempVoiceStore,
} = require('./lib/store');
const { GiveawayManager } = require('./lib/giveaways');
const { TicketManager } = require('./lib/tickets');
const { TempVoiceManager } = require('./lib/tempVoice');

const env = requireEnv({ requireClientId: false });
const dataDir = path.join(__dirname, '..', 'data');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

// Stockages persistants (fichiers JSON dans /data).
client.config = new ConfigStore(path.join(dataDir, 'config.json'));
client.giveaways = new GiveawayManager(client, new GiveawayStore(path.join(dataDir, 'giveaways.json')));
client.tickets = new TicketManager(
  client,
  new TicketStore(path.join(dataDir, 'tickets.json')),
  client.config,
);
client.tempVoice = new TempVoiceManager(
  client,
  new TempVoiceStore(path.join(dataDir, 'temp-voice.json')),
  client.config,
);

// Chargement des commandes.
client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsPath).filter((name) => name.endsWith('.js'))) {
  const command = require(path.join(commandsPath, file));
  if (!command.data || typeof command.execute !== 'function') {
    console.warn(`[index] Commande ignorée (data/execute manquant) : ${file}`);
    continue;
  }
  client.commands.set(command.data.name, command);
}

// Chargement des événements.
const eventsPath = path.join(__dirname, 'events');
for (const file of fs.readdirSync(eventsPath).filter((name) => name.endsWith('.js'))) {
  const event = require(path.join(eventsPath, file));
  if (!event.name || typeof event.execute !== 'function') {
    console.warn(`[index] Événement ignoré (name/execute manquant) : ${file}`);
    continue;
  }
  const handler = (...args) => {
    Promise.resolve(event.execute(...args)).catch((error) => {
      console.error(`[event:${event.name}] Erreur non gérée :`, error);
    });
  };
  if (event.once) client.once(event.name, handler);
  else client.on(event.name, handler);
}

process.on('unhandledRejection', (error) => {
  console.error('[process] Promesse rejetée non gérée :', error);
});

function shutdown() {
  try {
    client.giveaways?.shutdown();
    client.tempVoice?.shutdown();
    client.destroy();
  } catch {
    // Rien à faire de plus.
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

client.login(env.token).catch((error) => {
  console.error('❌ Connexion à Discord impossible :', error.message);
  console.error('   Vérifie que DISCORD_TOKEN dans .env est le bon (Developer Portal > Bot > Reset Token).');
  process.exitCode = 1;
});

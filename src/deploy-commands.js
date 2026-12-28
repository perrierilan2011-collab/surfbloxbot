'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { REST, Routes } = require('discord.js');
const { requireEnv } = require('./config');

const env = requireEnv();

const commands = [];
const commandsPath = path.join(__dirname, 'commands');

for (const file of fs.readdirSync(commandsPath).filter((name) => name.endsWith('.js'))) {
  const command = require(path.join(commandsPath, file));
  if (!command.data) {
    console.warn(`[deploy] Commande ignorée (data manquant) : ${file}`);
    continue;
  }
  commands.push(command.data.toJSON());
}

const rest = new REST({ version: '10' }).setToken(env.token);

(async () => {
  try {
    const route = env.guildId
      ? Routes.applicationGuildCommands(env.clientId, env.guildId)
      : Routes.applicationCommands(env.clientId);

    const data = await rest.put(route, { body: commands });

    if (env.guildId) {
      console.log(`✅ ${data.length} commande(s) déployée(s) instantanément sur le serveur ${env.guildId}.`);
    } else {
      console.log(
        `✅ ${data.length} commande(s) déployée(s) globalement. La propagation peut prendre jusqu’à 1 heure (astuce : renseigne GUILD_ID dans .env pour un déploiement instantané).`,
      );
    }
  } catch (error) {
    console.error('❌ Déploiement des commandes impossible :', error);
    process.exitCode = 1;
  }
})();

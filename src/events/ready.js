'use strict';

const { Events } = require('discord.js');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`✅ Connecté en tant que ${client.user.tag}`);
    console.log(`   ${client.commands.size} commande(s) chargée(s), ${client.guilds.cache.size} serveur(s).`);

    try {
      await client.giveaways.resume();
    } catch (error) {
      console.error('[ready] Reprise des giveaways impossible :', error);
    }

    try {
      await client.tempVoice.cleanup();
    } catch (error) {
      console.error('[ready] Nettoyage des vocaux temporaires impossible :', error);
    }
  },
};

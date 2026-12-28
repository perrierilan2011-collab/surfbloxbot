'use strict';

const { Events, MessageFlags } = require('discord.js');

async function respondWithError(interaction) {
  if (!interaction) return;

  try {
    if (interaction.isAutocomplete?.()) {
      if (!interaction.responded) await interaction.respond([]);
      return;
    }

    if (!interaction.isRepliable?.()) return;

    const payload = {
      content: '❌ Une erreur inattendue est survenue. Réessaie dans un instant.',
      flags: MessageFlags.Ephemeral,
    };

    if (interaction.deferred) {
      await interaction.editReply({ content: payload.content });
    } else if (interaction.replied) {
      await interaction.followUp(payload);
    } else {
      await interaction.reply(payload);
    }
  } catch {
    // Interaction expirée ou déjà close : rien de plus à faire.
  }
}

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
    const client = interaction.client;

    try {
      if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);
        if (!command) {
          console.warn(`[interactionCreate] Commande inconnue : ${interaction.commandName}`);
          await respondWithError(interaction);
          return;
        }
        await command.execute(interaction);
        return;
      }

      if (interaction.isAutocomplete()) {
        const command = client.commands.get(interaction.commandName);
        if (!command) return;
        if (typeof command.autocomplete === 'function') {
          await command.autocomplete(interaction);
        } else if (!interaction.responded) {
          await interaction.respond([]);
        }
        return;
      }

      const customId = interaction.customId ?? '';
      if (customId.startsWith('giveaway:')) {
        await client.giveaways.handleInteraction(interaction);
        return;
      }
      if (customId.startsWith('ticket:')) {
        await client.tickets.handleInteraction(interaction);
        return;
      }
      if (customId.startsWith('voc:')) {
        await client.tempVoice.handleInteraction(interaction);
      }
    } catch (error) {
      console.error('[interactionCreate] Erreur :', error);
      await respondWithError(interaction);
    }
  },
};

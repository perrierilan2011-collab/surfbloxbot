'use strict';

const { Events } = require('discord.js');
const { buildWelcomeEmbed } = require('../lib/welcome');

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    if (member.user.bot) return;

    const welcome = member.client.config.getSection(member.guild.id, 'welcome');
    if (!welcome.channelId) return;

    const channel =
      member.guild.channels.cache.get(welcome.channelId) ??
      (await member.guild.channels.fetch(welcome.channelId).catch(() => null));

    if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
      console.warn(
        `[bienvenue] Salon ${welcome.channelId} introuvable sur ${member.guild.name}.`,
      );
      return;
    }

    try {
      await channel.send({
        embeds: [buildWelcomeEmbed(member, welcome)],
        allowedMentions: { users: [member.id], parse: [] },
      });
    } catch (error) {
      console.error('[bienvenue] Envoi du message d’arrivée impossible :', error.message);
    }
  },
};

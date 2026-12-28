'use strict';

const { EmbedBuilder } = require('discord.js');
const { DEFAULT_COLOR, parseColor, truncate } = require('./utils');
const { DEFAULT_WELCOME_MESSAGE } = require('./store');

const WELCOME_PLACEHOLDERS = [
  { token: '{mention}', description: 'mentionne le nouveau membre' },
  { token: '{user}', description: 'nom d’utilisateur Discord' },
  { token: '{username}', description: 'nom d’utilisateur Discord' },
  { token: '{displayname}', description: 'pseudo affiché sur le serveur' },
  { token: '{servername}', description: 'nom du serveur' },
  { token: '{membercount}', description: 'nombre de membres du serveur' },
];

/**
 * Remplace les variables du message de bienvenue.
 *
 * @param {string} template
 * @param {import('discord.js').GuildMember} member
 * @returns {string}
 */
function formatWelcomeMessage(template, member) {
  const username = member.user?.username ?? member.displayName ?? 'membre';
  const displayName = member.displayName ?? username;
  const values = {
    '{mention}': `<@${member.id}>`,
    '{user}': username,
    '{username}': username,
    '{displayname}': displayName,
    '{servername}': member.guild?.name ?? 'le serveur',
    '{membercount}': String(member.guild?.memberCount ?? 0),
  };

  let result = String(template || DEFAULT_WELCOME_MESSAGE);
  for (const [token, value] of Object.entries(values)) {
    result = result.replaceAll(token, () => value);
  }
  return result;
}

/**
 * Construit l'embed d'arrivée d'un membre.
 *
 * @param {import('discord.js').GuildMember} member
 * @param {{ message?: string|null, color?: string|null }} settings
 * @returns {EmbedBuilder}
 */
function buildWelcomeEmbed(member, settings = {}) {
  const color = parseColor(settings.color, DEFAULT_COLOR) ?? DEFAULT_COLOR;
  const description = truncate(
    formatWelcomeMessage(settings.message || DEFAULT_WELCOME_MESSAGE, member),
    4096,
  );

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle('👋 Bienvenue !')
    .setDescription(description)
    .setThumbnail(member.user.displayAvatarURL({ extension: 'png', size: 256 }))
    .setFooter({
      text: truncate(
        `Membre n°${member.guild?.memberCount ?? 0} • ${member.guild?.name ?? 'Serveur'}`,
        2048,
      ),
    })
    .setTimestamp();

  return embed;
}

module.exports = {
  WELCOME_PLACEHOLDERS,
  formatWelcomeMessage,
  buildWelcomeEmbed,
};

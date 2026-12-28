'use strict';

const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const {
  DEFAULT_COLOR,
  colorToHex,
  messageLink,
  parseColor,
  truncate,
} = require('../lib/utils');
const {
  WELCOME_PLACEHOLDERS,
  buildWelcomeEmbed,
  formatWelcomeMessage,
} = require('../lib/welcome');

const EPHEMERAL = MessageFlags.Ephemeral;

function placeholdersText() {
  return WELCOME_PLACEHOLDERS.map(
    (placeholder) => `\`${placeholder.token}\` — ${placeholder.description}`,
  ).join('\n');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('bienvenue')
    .setDescription('👋 Configurer le message d’arrivée des nouveaux membres')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('configurer')
        .setDescription('Définir le salon, le message et la couleur de bienvenue')
        .addChannelOption((option) =>
          option
            .setName('salon')
            .setDescription('Salon où envoyer le message d’arrivée')
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addStringOption((option) =>
          option
            .setName('message')
            .setDescription('Message de bienvenue (variables : {mention}, {user}, {servername}…)')
            .setRequired(false)
            .setMaxLength(1000),
        )
        .addStringOption((option) =>
          option
            .setName('couleur')
            .setDescription('Couleur hexadécimale de l’embed, ex. #FF5733')
            .setRequired(false)
            .setMaxLength(7),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('test').setDescription('Envoyer un aperçu du message de bienvenue'),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('desactiver').setDescription('Désactiver les messages de bienvenue'),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('statut').setDescription('Afficher la configuration actuelle de bienvenue'),
    ),

  async execute(interaction) {
    const client = interaction.client;
    const guild = interaction.guild;
    const subcommand = interaction.options.getSubcommand();
    const config = client.config.getSection(guild.id, 'welcome');

    if (subcommand === 'configurer') {
      const channel = interaction.options.getChannel('salon', true);
      const messageInput = interaction.options.getString('message');
      const colorInput = interaction.options.getString('couleur');

      let color = config.color;
      if (colorInput !== null) {
        const parsed = parseColor(colorInput, DEFAULT_COLOR);
        if (parsed === null) {
          await interaction.reply({
            content: '❌ Couleur invalide. Utilise un format hexadécimal comme `#FF5733`.',
            flags: EPHEMERAL,
          });
          return;
        }
        color = colorToHex(parsed);
      }

      const message = messageInput && messageInput.trim() ? truncate(messageInput.trim(), 1000) : config.message;
      const updated = client.config.updateSection(guild.id, 'welcome', {
        channelId: channel.id,
        message,
        color,
      });

      const embed = new EmbedBuilder()
        .setColor(parseColor(updated.color, DEFAULT_COLOR) ?? DEFAULT_COLOR)
        .setTitle('✅ Message de bienvenue configuré')
        .setDescription(
          'Les nouveaux membres recevront désormais ce message dans le salon choisi.',
        )
        .addFields(
          { name: '📍 Salon', value: `${channel}`, inline: true },
          { name: '🎨 Couleur', value: `\`${updated.color}\``, inline: true },
          { name: '💬 Message', value: truncate(updated.message, 1024) },
          { name: '🔤 Variables disponibles', value: placeholdersText() },
        )
        .setFooter({ text: 'Utilise /bienvenue test pour vérifier le rendu.' });

      await interaction.reply({ embeds: [embed], flags: EPHEMERAL });
      return;
    }

    if (subcommand === 'test') {
      if (!config.channelId) {
        await interaction.reply({
          content: '❌ Le message de bienvenue n’est pas configuré. Utilise d’abord `/bienvenue configurer`.',
          flags: EPHEMERAL,
        });
        return;
      }

      const channel =
        guild.channels.cache.get(config.channelId) ??
        (await guild.channels.fetch(config.channelId).catch(() => null));

      if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
        await interaction.reply({
          content:
            '❌ Le salon de bienvenue configuré est introuvable. Relance `/bienvenue configurer`.',
          flags: EPHEMERAL,
        });
        return;
      }

      const me = guild.members.me ?? (await guild.members.fetchMe());
      if (
        !channel.permissionsFor(me)?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
        ])
      ) {
        await interaction.reply({
          content: `❌ Il me manque des permissions dans ${channel} (Voir le salon, Envoyer des messages, Intégrer des liens).`,
          flags: EPHEMERAL,
        });
        return;
      }

      const member = await guild.members.fetch(interaction.user.id);
      const embed = buildWelcomeEmbed(member, config);
      await interaction.deferReply({ flags: EPHEMERAL });
      const sent = await channel.send({
        embeds: [embed],
        allowedMentions: { users: [member.id], parse: [] },
      });

      await interaction.editReply({
        content: `✅ Aperçu envoyé dans ${channel} !\n🔗 ${messageLink(guild.id, channel.id, sent.id)}`,
      });
      return;
    }

    if (subcommand === 'desactiver') {
      if (!config.channelId) {
        await interaction.reply({
          content: 'ℹ️ Les messages de bienvenue sont déjà désactivés.',
          flags: EPHEMERAL,
        });
        return;
      }

      client.config.updateSection(guild.id, 'welcome', { channelId: null });
      await interaction.reply({
        content: '✅ Les messages de bienvenue ont été désactivés. Ton message et ta couleur sont conservés pour plus tard.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (subcommand === 'statut') {
      const channel = config.channelId
        ? guild.channels.cache.get(config.channelId) ?? null
        : null;
      const member = await guild.members.fetch(interaction.user.id);
      const embed = new EmbedBuilder()
        .setColor(parseColor(config.color, DEFAULT_COLOR) ?? DEFAULT_COLOR)
        .setTitle('👋 Configuration de bienvenue')
        .addFields(
          {
            name: 'État',
            value: config.channelId ? '✅ Activé' : '⛔ Désactivé',
            inline: true,
          },
          {
            name: 'Salon',
            value: config.channelId
              ? channel
                ? `${channel}`
                : `<#${config.channelId}> (introuvable ?)`
              : 'Aucun',
            inline: true,
          },
          {
            name: 'Couleur',
            value: `\`${config.color}\``,
            inline: true,
          },
          {
            name: 'Message',
            value: truncate(config.message, 1024),
          },
          {
            name: '🔤 Variables disponibles',
            value: placeholdersText(),
          },
        )
        .setDescription(
          `Aperçu : ${truncate(formatWelcomeMessage(config.message, member), 500)}`,
        );

      await interaction.reply({ embeds: [embed], flags: EPHEMERAL });
    }
  },
};

'use strict';

const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const { parseColor, truncate, messageLink, DEFAULT_COLOR } = require('../lib/utils');

const EPHEMERAL = MessageFlags.Ephemeral;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('annonce')
    .setDescription('📢 Envoyer une annonce dans un salon')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false)
    .addChannelOption((option) =>
      option
        .setName('salon')
        .setDescription('Salon où envoyer l’annonce')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('titre')
        .setDescription('Titre de l’annonce')
        .setRequired(true)
        .setMaxLength(250),
    )
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription('Contenu de l’annonce (le formatage Markdown est accepté)')
        .setRequired(true)
        .setMaxLength(4000),
    )
    .addStringOption((option) =>
      option
        .setName('couleur')
        .setDescription('Couleur hexadécimale, ex. #FF5733 (défaut : bleu Discord)')
        .setRequired(false)
        .setMaxLength(7),
    )
    .addRoleOption((option) =>
      option
        .setName('ping')
        .setDescription('Rôle à mentionner avec l’annonce')
        .setRequired(false),
    )
    .addAttachmentOption((option) =>
      option
        .setName('image')
        .setDescription('Image à afficher dans l’annonce')
        .setRequired(false),
    ),

  async execute(interaction) {
    const channel = interaction.options.getChannel('salon', true);
    const title = interaction.options.getString('titre', true).trim();
    const message = interaction.options.getString('message', true).trim();
    const colorInput = interaction.options.getString('couleur');
    const pingRole = interaction.options.getRole('ping');
    const image = interaction.options.getAttachment('image');

    const color = parseColor(colorInput, DEFAULT_COLOR);
    if (color === null) {
      await interaction.reply({
        content: '❌ Couleur invalide. Utilise un format hexadécimal comme `#FF5733`.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (image && image.contentType && !image.contentType.startsWith('image/')) {
      await interaction.reply({
        content: '❌ Le fichier fourni dans `image` n’est pas une image.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (!channel.isTextBased() || typeof channel.send !== 'function') {
      await interaction.reply({
        content: '❌ Ce salon ne permet pas d’envoyer des messages.',
        flags: EPHEMERAL,
      });
      return;
    }

    const me = interaction.guild.members.me ?? (await interaction.guild.members.fetchMe());
    const permissions = channel.permissionsFor(me);
    const required = [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
    ];
    if (!permissions?.has(required)) {
      await interaction.reply({
        content: `❌ Il me manque des permissions dans ${channel} (Voir le salon, Envoyer des messages, Intégrer des liens).`,
        flags: EPHEMERAL,
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(truncate(title, 256))
      .setDescription(truncate(message, 4096))
      .setAuthor({
        name: interaction.user.username,
        iconURL: interaction.user.displayAvatarURL({ extension: 'png', size: 128 }),
      })
      .setTimestamp();

    if (image) embed.setImage(image.url);
    if (pingRole) embed.addFields({ name: '\u200b', value: `${pingRole}` });

    await interaction.deferReply({ flags: EPHEMERAL });

    const sent = await channel.send({
      content: pingRole ? `${pingRole}` : undefined,
      embeds: [embed],
      allowedMentions: {
        roles: pingRole ? [pingRole.id] : [],
        parse: [],
      },
    });

    await interaction.editReply({
      content: `✅ Annonce envoyée dans ${channel} !\n🔗 ${messageLink(interaction.guildId, channel.id, sent.id)}`,
    });
  },
};

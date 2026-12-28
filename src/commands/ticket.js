'use strict';

const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const { messageLink, truncate } = require('../lib/utils');

const EPHEMERAL = MessageFlags.Ephemeral;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('🎫 Configurer et gérer les tickets de support')
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('setup')
        .setDescription('Publier le panneau de tickets et configurer le système')
        .addChannelOption((option) =>
          option
            .setName('salon')
            .setDescription('Salon où publier le panneau « Ouvrir un ticket »')
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addChannelOption((option) =>
          option
            .setName('categorie')
            .setDescription('Catégorie où créer les salons de tickets')
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildCategory),
        )
        .addRoleOption((option) =>
          option
            .setName('role_support')
            .setDescription('Rôle de l’équipe support qui voit et gère les tickets')
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName('description')
            .setDescription('Texte affiché dans le panneau de tickets')
            .setRequired(false)
            .setMaxLength(1000),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('ajouter')
        .setDescription('Ajouter un membre à ce ticket')
        .addUserOption((option) =>
          option
            .setName('membre')
            .setDescription('Membre à ajouter au ticket')
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('retirer')
        .setDescription('Retirer un membre de ce ticket')
        .addUserOption((option) =>
          option
            .setName('membre')
            .setDescription('Membre à retirer du ticket')
            .setRequired(true),
        ),
    ),

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'setup') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({
          content:
            '❌ Seuls les membres avec la permission **Gérer le serveur** peuvent configurer les tickets.',
          flags: EPHEMERAL,
        });
        return;
      }

      const panelChannel = interaction.options.getChannel('salon', true);
      const category = interaction.options.getChannel('categorie', true);
      const supportRole = interaction.options.getRole('role_support');
      const description = interaction.options.getString('description');
      const guild = interaction.guild;

      if (supportRole && supportRole.id === guild.roles.everyone.id) {
        await interaction.reply({
          content:
            '❌ Le rôle support ne peut pas être `@everyone` (les tickets ne seraient plus privés).',
          flags: EPHEMERAL,
        });
        return;
      }

      const me = guild.members.me ?? (await guild.members.fetchMe());
      if (
        !me.permissions.has([
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.ManageRoles,
        ])
      ) {
        await interaction.reply({
          content:
            '❌ Il me faut les permissions **Gérer les salons** et **Gérer les rôles** pour gérer les tickets.',
          flags: EPHEMERAL,
        });
        return;
      }

      const panelPermissions = panelChannel.permissionsFor(me);
      if (
        !panelPermissions?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
        ])
      ) {
        await interaction.reply({
          content: `❌ Il me manque des permissions dans ${panelChannel} (Voir le salon, Envoyer des messages, Intégrer des liens).`,
          flags: EPHEMERAL,
        });
        return;
      }

      if (supportRole) {
        const botHighest = me.roles.highest;
        if (supportRole.position >= botHighest.position && !me.permissions.has(PermissionFlagsBits.Administrator)) {
          await interaction.reply({
            content:
              '❌ Le rôle support est placé au-dessus (ou au même niveau) que le rôle du bot. Place le rôle du bot plus haut pour qu’il puisse configurer l’accès des tickets.',
            flags: EPHEMERAL,
          });
          return;
        }
      }

      await interaction.deferReply({ flags: EPHEMERAL });

      try {
        const { settings, message } = await interaction.client.tickets.setup({
          guild,
          panelChannel,
          category,
          supportRole,
          description,
        });

        const embed = new EmbedBuilder()
          .setColor(0x57f287)
          .setTitle('✅ Système de tickets configuré')
          .setDescription('Le panneau de tickets est en ligne. Les membres peuvent désormais ouvrir un ticket privé.')
          .addFields(
            {
              name: '📍 Panneau',
              value: `${panelChannel}\n[Ouvrir le message](${messageLink(guild.id, panelChannel.id, message.id)})`,
              inline: true,
            },
            {
              name: '📁 Catégorie',
              value: `${category}`,
              inline: true,
            },
            {
              name: '🛡️ Rôle support',
              value: settings.supportRoleId ? `<@&${settings.supportRoleId}>` : 'Aucun',
              inline: true,
            },
          )
          .setFooter({
            text: truncate(
              'Les tickets sont privés : seul leur créateur, l’équipe support et le bot y ont accès.',
              2048,
            ),
          });

        await interaction.editReply({
          embeds: [embed],
          allowedMentions: { parse: [] },
        });
      } catch (error) {
        console.error('[tickets] Configuration impossible :', error);
        await interaction.editReply({
          content:
            '❌ Impossible de publier le panneau de tickets. Vérifie mes permissions et que la catégorie existe toujours.',
        });
      }
      return;
    }

    const targetUser = interaction.options.getUser('membre', true);
    if (subcommand === 'ajouter') {
      await interaction.client.tickets.addMember(interaction, targetUser);
    } else if (subcommand === 'retirer') {
      await interaction.client.tickets.removeMember(interaction, targetUser);
    }
  },
};

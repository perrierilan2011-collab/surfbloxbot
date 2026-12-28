'use strict';

const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const { DEFAULT_VOICE } = require('../lib/store');
const { truncate } = require('../lib/utils');

const EPHEMERAL = MessageFlags.Ephemeral;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('voc')
    .setDescription('🔊 Configurer les salons vocaux temporaires')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('setup')
        .setDescription('Choisir le salon « créateur » qui génère les vocaux temporaires')
        .addChannelOption((option) =>
          option
            .setName('salon')
            .setDescription('Salon vocal d’origine : rejoins-le pour créer ton salon temporaire')
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildVoice),
        )
        .addChannelOption((option) =>
          option
            .setName('categorie')
            .setDescription('Catégorie où placer les salons temporaires (défaut : celle du salon d’origine)')
            .setRequired(false)
            .addChannelTypes(ChannelType.GuildCategory),
        )
        .addStringOption((option) =>
          option
            .setName('nom')
            .setDescription('Modèle du nom, ex. « 🔊・{username} » (défaut : 🔊・{username})')
            .setRequired(false)
            .setMaxLength(100),
        )
        .addIntegerOption((option) =>
          option
            .setName('limite')
            .setDescription('Limite de membres par défaut, 0 = illimitée (défaut : 0)')
            .setRequired(false)
            .setMinValue(0)
            .setMaxValue(99),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('statut').setDescription('Afficher la configuration des vocaux temporaires'),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('desactiver').setDescription('Désactiver la création de vocaux temporaires'),
    ),

  async execute(interaction) {
    const client = interaction.client;
    const guild = interaction.guild;
    const subcommand = interaction.options.getSubcommand();
    const config = client.config.getSection(guild.id, 'voice');

    if (subcommand === 'setup') {
      const hub = interaction.options.getChannel('salon', true);
      const category = interaction.options.getChannel('categorie');
      const nameInput = interaction.options.getString('nom');
      const limitInput = interaction.options.getInteger('limite');

      if (hub.type !== ChannelType.GuildVoice) {
        await interaction.reply({
          content: '❌ Le salon créateur doit être un **salon vocal**.',
          flags: EPHEMERAL,
        });
        return;
      }

      const me = guild.members.me ?? (await guild.members.fetchMe());
      const globalRequired = [
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ManageRoles,
        PermissionFlagsBits.MoveMembers,
      ];
      if (!me.permissions.has(globalRequired)) {
        await interaction.reply({
          content:
            '❌ Il me faut les permissions **Gérer les salons**, **Gérer les rôles** et **Déplacer des membres** pour créer et gérer les vocaux temporaires.',
          flags: EPHEMERAL,
        });
        return;
      }

      let categoryId = null;
      if (category) {
        const categoryPerms = category.permissionsFor(me);
        if (categoryPerms && !categoryPerms.has(PermissionFlagsBits.ManageChannels)) {
          await interaction.reply({
            content: `❌ Je n’ai pas la permission **Gérer les salons** dans la catégorie ${category}.`,
            flags: EPHEMERAL,
          });
          return;
        }
        categoryId = category.id;
      } else if (hub.parentId) {
        const parent = guild.channels.cache.get(hub.parentId);
        if (parent && parent.type === ChannelType.GuildCategory) categoryId = parent.id;
      }

      const nameTemplate =
        nameInput && nameInput.trim() ? nameInput.trim() : DEFAULT_VOICE.nameTemplate;
      const defaultLimit = limitInput ?? 0;

      const updated = client.config.updateSection(guild.id, 'voice', {
        hubChannelId: hub.id,
        categoryId,
        nameTemplate,
        defaultLimit,
      });

      const embed = new EmbedBuilder()
        .setColor(0x57f287)
        .setTitle('✅ Salons vocaux temporaires configurés')
        .setDescription(
          `Rejoins ${hub} pour qu’un salon vocal temporaire soit créé à ton nom et qu’un panneau de contrôle apparaisse dans son chat.`,
        )
        .addFields(
          { name: '🚪 Salon créateur', value: `${hub}`, inline: true },
          {
            name: '📁 Catégorie',
            value: categoryId ? `<#${categoryId}>` : 'Aucune (racine du serveur)',
            inline: true,
          },
          {
            name: '📝 Modèle de nom',
            value: `\`${updated.nameTemplate}\``,
            inline: true,
          },
          {
            name: '👥 Limite par défaut',
            value: updated.defaultLimit === 0 ? 'Illimitée' : `${updated.defaultLimit} membre(s)`,
            inline: true,
          },
          {
            name: '🎛️ Contrôles disponibles',
            value: [
              '🔒 **Verrouiller / déverrouiller** le salon',
              '✅ **Autoriser** des membres à rejoindre même verrouillé',
              '🚪 **Retirer / expulser** un membre',
              '✏️ **Renommer** le salon',
              '👥 **Limiter** le nombre de membres',
            ].join('\n'),
          },
        )
        .setFooter({ text: 'Astuce : le salon temporaire se supprime tout seul quand il est vide.' });

      await interaction.reply({ embeds: [embed], flags: EPHEMERAL });
      return;
    }

    if (subcommand === 'desactiver') {
      if (!config.hubChannelId) {
        await interaction.reply({
          content: 'ℹ️ Les salons vocaux temporaires sont déjà désactivés.',
          flags: EPHEMERAL,
        });
        return;
      }

      client.config.updateSection(guild.id, 'voice', { hubChannelId: null });
      await interaction.reply({
        content:
          '✅ Création de vocaux temporaires désactivée. Les salons déjà ouverts restent actifs et seront supprimés automatiquement quand ils seront vides.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (subcommand === 'statut') {
      const active = client.tempVoice.store
        .all()
        .filter((record) => record.guildId === guild.id).length;
      const hub = config.hubChannelId
        ? guild.channels.cache.get(config.hubChannelId) ?? null
        : null;

      const embed = new EmbedBuilder()
        .setColor(config.hubChannelId ? 0x57f287 : 0x95a5a6)
        .setTitle('🔊 Configuration des vocaux temporaires')
        .addFields(
          {
            name: 'État',
            value: config.hubChannelId ? '✅ Activé' : '⛔ Désactivé',
            inline: true,
          },
          {
            name: 'Salon créateur',
            value: config.hubChannelId
              ? hub
                ? `${hub}`
                : `<#${config.hubChannelId}> (introuvable ?)`
              : 'Aucun',
            inline: true,
          },
          {
            name: 'Catégorie',
            value: config.categoryId ? `<#${config.categoryId}>` : 'Celle du salon créateur',
            inline: true,
          },
          {
            name: 'Modèle de nom',
            value: `\`${config.nameTemplate}\``,
            inline: true,
          },
          {
            name: 'Limite par défaut',
            value: config.defaultLimit === 0 ? 'Illimitée' : `${config.defaultLimit} membre(s)`,
            inline: true,
          },
          {
            name: 'Salons temporaires actifs',
            value: String(active),
            inline: true,
          },
        )
        .setFooter({
          text: truncate(
            'Variables du nom : {username}, {displayname}, {voc}, {tag}',
            2048,
          ),
        });

      await interaction.reply({ embeds: [embed], flags: EPHEMERAL });
    }
  },
};

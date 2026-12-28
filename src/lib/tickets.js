'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
} = require('discord.js');
const { truncate, sanitizeChannelName } = require('./utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const TICKET_COLOR = 0x5865f2;
const CLOSE_COLOR = 0xed4245;

const TICKET_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks,
];

/**
 * Gère le panneau de tickets, l'ouverture des salons privés et leur fermeture.
 */
class TicketManager {
  /**
   * @param {import('discord.js').Client} client
   * @param {import('./store').TicketStore} store
   * @param {import('./store').ConfigStore} config
   */
  constructor(client, store, config) {
    this.client = client;
    this.store = store;
    this.config = config;
    /** @type {Set<string>} */
    this.opening = new Set();
  }

  /**
   * Construit l'embed et le bouton du panneau de tickets.
   */
  buildPanel(guild, settings = {}) {
    const embed = new EmbedBuilder()
      .setColor(TICKET_COLOR)
      .setTitle('🎫 Support • Tickets')
      .setDescription(
        truncate(
          settings.description ||
            'Besoin d’aide ou d’une question ? Ouvre un ticket privé et notre équipe te répondra dès que possible.',
          4096,
        ),
      )
      .addFields({
        name: '📌 Comment ça marche ?',
        value: [
          '1️⃣ Clique sur **Ouvrir un ticket**',
          '2️⃣ Explique ta demande dans le salon privé',
          '3️⃣ Un membre de l’équipe prendra en charge ton ticket',
        ].join('\n'),
      })
      .setFooter({ text: guild?.name ?? 'Support' })
      .setTimestamp();

    const button = new ButtonBuilder()
      .setCustomId('ticket:open')
      .setLabel('Ouvrir un ticket')
      .setEmoji('🎫')
      .setStyle(ButtonStyle.Primary);

    return {
      embeds: [embed],
      components: [new ActionRowBuilder().addComponents(button)],
      allowedMentions: { parse: [] },
    };
  }

  /**
   * Publie (ou republie) le panneau de tickets et enregistre la configuration.
   */
  async setup({ guild, panelChannel, category, supportRole, description }) {
    const current = this.config.getGuild(guild.id).tickets;
    const nextSettings = {
      panelChannelId: panelChannel.id,
      panelMessageId: null,
      categoryId: category.id,
      supportRoleId: supportRole?.id ?? null,
      description:
        description && description.trim() ? truncate(description.trim(), 1000) : current.description,
    };

    const message = await panelChannel.send(this.buildPanel(guild, nextSettings));
    nextSettings.panelMessageId = message.id;
    this.config.updateSection(guild.id, 'tickets', nextSettings);

    if (current.panelMessageId && current.panelMessageId !== message.id) {
      await this._deleteOldPanel(guild, current);
    }

    return { settings: nextSettings, message };
  }

  async _deleteOldPanel(guild, oldSettings) {
    try {
      const channel =
        guild.channels.cache.get(oldSettings.panelChannelId) ??
        (await guild.channels.fetch(oldSettings.panelChannelId).catch(() => null));
      if (!channel || !channel.isTextBased()) return;
      const message = await channel.messages.fetch(oldSettings.panelMessageId).catch(() => null);
      if (message) await message.delete();
    } catch (error) {
      console.warn('[tickets] Ancien panneau non supprimé :', error.message);
    }
  }

  getTicketByChannel(guildId, channelId) {
    const ticket = this.store.get(channelId);
    if (!ticket || ticket.guildId !== guildId) return null;
    return ticket;
  }

  async _resolveMember(interaction) {
    const guild = interaction.guild;
    return (
      guild.members.cache.get(interaction.user.id) ??
      (await guild.members.fetch(interaction.user.id).catch(() => null)) ??
      interaction.member
    );
  }

  _getSupportRoleId(ticket) {
    return ticket.supportRoleId ?? this.config.getGuild(ticket.guildId).tickets.supportRoleId ?? null;
  }

  _canManage(ticket, member) {
    if (!member) return false;
    if (member.id === ticket.ownerId) return true;
    const supportRoleId = this._getSupportRoleId(ticket);
    if (supportRoleId && member.roles?.cache?.has(supportRoleId)) return true;
    return Boolean(
      member.permissions?.has(PermissionFlagsBits.ManageChannels) ||
        member.permissions?.has(PermissionFlagsBits.ManageGuild),
    );
  }

  async handleInteraction(interaction) {
    if (!interaction.isButton()) return;
    const [namespace, action, channelId] = interaction.customId.split(':');
    if (namespace !== 'ticket') return;

    switch (action) {
      case 'open':
        await this.openTicket(interaction);
        break;
      case 'close':
        await this.askClose(interaction, channelId);
        break;
      case 'close_confirm':
        await this.confirmClose(interaction, channelId);
        break;
      case 'close_cancel':
        await this.cancelClose(interaction);
        break;
      default:
        break;
    }
  }

  async openTicket(interaction) {
    const guild = interaction.guild;
    const settings = this.config.getGuild(guild.id).tickets;

    if (!settings.categoryId) {
      await interaction.reply({
        content:
          '❌ Le système de tickets n’est pas configuré. Un administrateur doit utiliser `/ticket setup`.',
        flags: EPHEMERAL,
      });
      return;
    }

    const existing = this.store
      .all()
      .find((ticket) => ticket.guildId === guild.id && ticket.ownerId === interaction.user.id);

    if (existing) {
      const existingChannel =
        guild.channels.cache.get(existing.channelId) ??
        (await guild.channels.fetch(existing.channelId).catch(() => null));
      if (existingChannel) {
        await interaction.reply({
          content: `🎫 Tu as déjà un ticket ouvert : <#${existing.channelId}>`,
          flags: EPHEMERAL,
        });
        return;
      }
      this.store.remove(existing.id);
    }

    const lockKey = `${guild.id}:${interaction.user.id}`;
    if (this.opening.has(lockKey)) {
      await interaction.reply({
        content: '⏳ Ton ticket est déjà en cours d’ouverture, patiente quelques secondes.',
        flags: EPHEMERAL,
      });
      return;
    }

    this.opening.add(lockKey);

    try {
      await interaction.deferReply({ flags: EPHEMERAL });

      const category =
        guild.channels.cache.get(settings.categoryId) ??
        (await guild.channels.fetch(settings.categoryId).catch(() => null));

      if (!category || category.type !== ChannelType.GuildCategory) {
        await interaction.editReply({
          content:
            '❌ La catégorie configurée pour les tickets est introuvable. Un administrateur doit relancer `/ticket setup`.',
        });
        return;
      }

      const me = guild.members.me ?? (await guild.members.fetchMe());
      if (!me.permissions.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles])) {
        await interaction.editReply({
          content:
            '❌ Il me manque les permissions **Gérer les salons** et **Gérer les rôles** pour créer un ticket.',
        });
        return;
      }

      const categoryPerms = category.permissionsFor(me);
      if (categoryPerms && !categoryPerms.has(PermissionFlagsBits.ManageChannels)) {
        await interaction.editReply({
          content:
            '❌ Je n’ai pas la permission **Gérer les salons** dans la catégorie des tickets.',
        });
        return;
      }

      const supportRole = settings.supportRoleId
        ? guild.roles.cache.get(settings.supportRoleId) ?? null
        : null;
      const everyoneId = guild.roles.everyone.id;

      const permissionOverwrites = [
        {
          id: everyoneId,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: interaction.user.id,
          allow: TICKET_ALLOW,
        },
        {
          id: me.id,
          allow: [
            ...TICKET_ALLOW,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.ManageMessages,
          ],
        },
      ];

      if (supportRole && supportRole.id !== everyoneId) {
        permissionOverwrites.push({
          id: supportRole.id,
          allow: [...TICKET_ALLOW, PermissionFlagsBits.ManageMessages],
        });
      }

      const channelName = `ticket-${sanitizeChannelName(interaction.user.username, 'membre')}`;
      const channel = await guild.channels.create({
        name: truncate(channelName, 95),
        type: ChannelType.GuildText,
        parent: category.id,
        topic: truncate(`Ticket de ${interaction.user.tag} (${interaction.user.id})`, 1024),
        permissionOverwrites,
      });

      this.store.add({
        id: channel.id,
        guildId: guild.id,
        channelId: channel.id,
        ownerId: interaction.user.id,
        supportRoleId: supportRole?.id ?? null,
        createdAt: Date.now(),
      });

      const openedAt = Math.floor(Date.now() / 1000);
      const ownerMention = `<@${interaction.user.id}>`;
      const welcomeEmbed = new EmbedBuilder()
        .setColor(TICKET_COLOR)
        .setTitle(`🎫 Ticket de ${truncate(interaction.user.username, 200)}`)
        .setDescription(
          `Bonjour ${ownerMention}, merci d’avoir ouvert un ticket !\nDécris ta demande ci-dessous, un membre de l’équipe va te répondre dès que possible.`,
        )
        .addFields(
          {
            name: '👤 Ouvert par',
            value: `${ownerMention}\n\`${interaction.user.id}\``,
            inline: true,
          },
          {
            name: '🕒 Ouvert',
            value: `<t:${openedAt}:R>`,
            inline: true,
          },
        )
        .setFooter({ text: `Ticket • ${channel.id}` });

      const closeButton = new ButtonBuilder()
        .setCustomId(`ticket:close:${channel.id}`)
        .setLabel('Fermer le ticket')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Danger);

      const mentionContent = `${ownerMention}${
        supportRole ? ` • <@&${supportRole.id}>` : ''
      }`;

      try {
        await channel.send({
          content: mentionContent,
          embeds: [welcomeEmbed],
          components: [new ActionRowBuilder().addComponents(closeButton)],
          allowedMentions: {
            users: [interaction.user.id],
            roles: supportRole ? [supportRole.id] : [],
            parse: [],
          },
        });
      } catch (error) {
        console.error('[tickets] Message d’accueil du ticket non envoyé :', error.message);
      }

      await interaction.editReply({
        content: `✅ Ton ticket a été créé : <#${channel.id}>`,
      });
    } catch (error) {
      console.error('[tickets] Erreur à l’ouverture d’un ticket :', error);
      const payload = {
        content:
          '❌ Impossible de créer le ticket. Vérifie que le bot a bien les permissions **Gérer les salons** et **Gérer les rôles**.',
      };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload).catch(() => {});
      } else {
        await interaction.reply({ ...payload, flags: EPHEMERAL }).catch(() => {});
      }
    } finally {
      this.opening.delete(lockKey);
    }
  }

  async askClose(interaction, channelId) {
    const ticket = this.getTicketByChannel(interaction.guildId, channelId);
    if (!ticket || interaction.channelId !== channelId) {
      await interaction.reply({
        content: '❌ Ce ticket n’est plus ouvert.',
        flags: EPHEMERAL,
      });
      return;
    }

    const member = await this._resolveMember(interaction);
    if (!this._canManage(ticket, member)) {
      await interaction.reply({
        content:
          '❌ Seul le propriétaire du ticket ou un membre de l’équipe support peut le fermer.',
        flags: EPHEMERAL,
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(CLOSE_COLOR)
      .setTitle('🔒 Fermer ce ticket ?')
      .setDescription(
        'Le salon sera **supprimé définitivement** avec tous les messages qu’il contient. Cette action est irréversible.',
      );

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`ticket:close_confirm:${channelId}`)
        .setLabel('Confirmer la fermeture')
        .setEmoji('🔒')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId('ticket:close_cancel')
        .setLabel('Annuler')
        .setStyle(ButtonStyle.Secondary),
    );

    await interaction.reply({
      embeds: [embed],
      components: [row],
      flags: EPHEMERAL,
    });
  }

  async confirmClose(interaction, channelId) {
    const ticket = this.getTicketByChannel(interaction.guildId, channelId);
    if (!ticket || interaction.channelId !== channelId) {
      await interaction.reply({
        content: '❌ Ce ticket n’est plus ouvert.',
        flags: EPHEMERAL,
      });
      return;
    }

    const member = await this._resolveMember(interaction);
    if (!this._canManage(ticket, member)) {
      await interaction.reply({
        content:
          '❌ Seul le propriétaire du ticket ou un membre de l’équipe support peut le fermer.',
        flags: EPHEMERAL,
      });
      return;
    }

    await interaction.deferUpdate();

    const channel =
      interaction.guild.channels.cache.get(channelId) ??
      (await interaction.guild.channels.fetch(channelId).catch(() => null));

    if (!channel) {
      this.store.remove(channelId);
      return;
    }

    try {
      await channel.delete(`Ticket fermé par ${interaction.user.tag}`);
    } catch (error) {
      console.error('[tickets] Impossible de supprimer le salon :', error);
      await interaction
        .followUp({
          content:
            '❌ Impossible de supprimer ce salon (permission **Gérer les salons** manquante ?).',
          flags: EPHEMERAL,
        })
        .catch(() => {});
      return;
    }

    this.store.remove(channelId);
  }

  async cancelClose(interaction) {
    await interaction.update({
      content: '✅ Fermeture annulée.',
      embeds: [],
      components: [],
    });
  }

  async addMember(interaction, targetUser) {
    const ticket = this.getTicketByChannel(interaction.guildId, interaction.channelId);
    if (!ticket) {
      await interaction.reply({
        content: '❌ Cette commande doit être utilisée dans un salon de ticket.',
        flags: EPHEMERAL,
      });
      return;
    }

    const member = await this._resolveMember(interaction);
    if (!this._canManage(ticket, member)) {
      await interaction.reply({
        content:
          '❌ Seul le propriétaire du ticket ou un membre de l’équipe support peut ajouter quelqu’un.',
        flags: EPHEMERAL,
      });
      return;
    }

    const target = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (!target) {
      await interaction.reply({
        content: '❌ Ce membre est introuvable sur le serveur.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (target.user.bot) {
      await interaction.reply({
        content: '❌ Impossible d’ajouter un bot au ticket.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (target.id === ticket.ownerId) {
      await interaction.reply({
        content: 'ℹ️ Ce membre est déjà le propriétaire du ticket.',
        flags: EPHEMERAL,
      });
      return;
    }

    const supportRoleId = this._getSupportRoleId(ticket);
    if (supportRoleId && target.roles.cache.has(supportRoleId)) {
      await interaction.reply({
        content: 'ℹ️ Ce membre fait déjà partie de l’équipe support et voit déjà le ticket.',
        flags: EPHEMERAL,
      });
      return;
    }

    try {
      await interaction.channel.permissionOverwrites.edit(target.id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
        AttachFiles: true,
        EmbedLinks: true,
      });
    } catch (error) {
      console.error('[tickets] Impossible d’ajouter le membre :', error);
      await interaction.reply({
        content: '❌ Impossible d’ajouter ce membre (permission **Gérer les rôles** manquante ?).',
        flags: EPHEMERAL,
      });
      return;
    }

    await interaction.reply({
      content: `✅ ${target} a été ajouté au ticket.`,
      flags: EPHEMERAL,
    });
  }

  async removeMember(interaction, targetUser) {
    const ticket = this.getTicketByChannel(interaction.guildId, interaction.channelId);
    if (!ticket) {
      await interaction.reply({
        content: '❌ Cette commande doit être utilisée dans un salon de ticket.',
        flags: EPHEMERAL,
      });
      return;
    }

    const member = await this._resolveMember(interaction);
    if (!this._canManage(ticket, member)) {
      await interaction.reply({
        content:
          '❌ Seul le propriétaire du ticket ou un membre de l’équipe support peut retirer quelqu’un.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (targetUser.id === ticket.ownerId) {
      await interaction.reply({
        content: '❌ Impossible de retirer le propriétaire du ticket.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (targetUser.id === this.client.user.id) {
      await interaction.reply({
        content: '❌ Impossible de retirer le bot du ticket.',
        flags: EPHEMERAL,
      });
      return;
    }

    const target = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (!target) {
      await interaction.reply({
        content: '❌ Ce membre est introuvable sur le serveur.',
        flags: EPHEMERAL,
      });
      return;
    }

    const supportRoleId = this._getSupportRoleId(ticket);
    if (supportRoleId && target.roles.cache.has(supportRoleId)) {
      await interaction.reply({
        content:
          '❌ Impossible de retirer un membre de l’équipe support (il verrait le ticket via son rôle).',
        flags: EPHEMERAL,
      });
      return;
    }

    try {
      await interaction.channel.permissionOverwrites.edit(target.id, {
        ViewChannel: false,
        SendMessages: false,
      });
    } catch (error) {
      console.error('[tickets] Impossible de retirer le membre :', error);
      await interaction.reply({
        content: '❌ Impossible de retirer ce membre (permission **Gérer les rôles** manquante ?).',
        flags: EPHEMERAL,
      });
      return;
    }

    await interaction.reply({
      content: `🚪 ${target} a été retiré du ticket.`,
      flags: EPHEMERAL,
    });
  }

  /**
   * Si un salon de ticket est supprimé manuellement, on nettoie l'enregistrement.
   */
  handleChannelDelete(channel) {
    if (this.store.get(channel.id)) {
      this.store.remove(channel.id);
    }
  }
}

module.exports = { TicketManager };

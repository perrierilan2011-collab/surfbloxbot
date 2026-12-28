'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  OverwriteType,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} = require('discord.js');
const { cleanVoiceChannelName, formatVoiceTemplate, truncate } = require('./utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const OPEN_COLOR = 0x57f287;
const LOCKED_COLOR = 0xed4245;

const BOT_VOICE_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.MoveMembers,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.ManageMessages,
];

const OWNER_VOICE_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.Speak,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.MoveMembers,
];

const ALLOWED_MEMBER_VOICE_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.Speak,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
];

/**
 * Gère les salons vocaux temporaires créés quand un membre rejoint le salon « hub ».
 */
class TempVoiceManager {
  /**
   * @param {import('discord.js').Client} client
   * @param {import('./store').TempVoiceStore} store
   * @param {import('./store').ConfigStore} config
   */
  constructor(client, store, config) {
    this.client = client;
    this.store = store;
    this.config = config;
    /** @type {Set<string>} */
    this.creating = new Set();
    /** @type {Map<string, NodeJS.Timeout>} */
    this.emptyTimers = new Map();
  }

  _clampLimit(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.min(99, Math.max(0, Math.trunc(number)));
  }

  /**
   * Construit l'embed et les composants du panneau de contrôle.
   */
  buildPanel(record) {
    const allowedIds = Array.isArray(record.allowedUserIds) ? record.allowedUserIds : [];
    const limit = this._clampLimit(record.limit ?? 0);
    const allowedText =
      allowedIds.length > 0
        ? truncate(
            allowedIds.map((id) => `<@${id}>`).join(', '),
            1024,
          )
        : 'Aucun';
    const limitText =
      limit === 0 ? 'Illimitée' : `${limit} membre${limit > 1 ? 's' : ''} maximum`;

    const embed = new EmbedBuilder()
      .setColor(record.locked ? LOCKED_COLOR : OPEN_COLOR)
      .setTitle('🎛️ Contrôle du salon vocal')
      .setDescription(
        'Gère ton salon temporaire avec les boutons ci-dessous.\nIl sera supprimé automatiquement dès qu’il sera vide.',
      )
      .addFields(
        {
          name: '👑 Propriétaire',
          value: `<@${record.ownerId}>`,
          inline: true,
        },
        {
          name: '🔐 Accès',
          value: record.locked ? '🔒 Privé (verrouillé)' : '🌐 Public',
          inline: true,
        },
        {
          name: '👥 Limite',
          value: limitText,
          inline: true,
        },
        {
          name: '✅ Membres autorisés',
          value: allowedText,
        },
      )
      .setFooter({ text: `Salon temporaire • ${record.id}` });

    const buttons = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`voc:lock:${record.id}`)
        .setLabel(record.locked ? 'Déverrouiller' : 'Verrouiller')
        .setEmoji(record.locked ? '🔓' : '🔒')
        .setStyle(record.locked ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`voc:limit:${record.id}`)
        .setLabel(`Limite : ${limit === 0 ? 'illimitée' : limit}`)
        .setEmoji('👥')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`voc:rename:${record.id}`)
        .setLabel('Renommer')
        .setEmoji('✏️')
        .setStyle(ButtonStyle.Secondary),
    );

    const allowSelect = new ActionRowBuilder().addComponents(
      new UserSelectMenuBuilder()
        .setCustomId(`voc:allow:${record.id}`)
        .setPlaceholder('✅ Autoriser un membre à rejoindre le salon')
        .setMinValues(1)
        .setMaxValues(1),
    );

    const removeSelect = new ActionRowBuilder().addComponents(
      new UserSelectMenuBuilder()
        .setCustomId(`voc:remove:${record.id}`)
        .setPlaceholder('🚪 Retirer / expulser un membre du salon')
        .setMinValues(1)
        .setMaxValues(1),
    );

    return {
      embeds: [embed],
      components: [buttons, allowSelect, removeSelect],
      allowedMentions: { parse: [] },
    };
  }

  _buildLimitModal(record) {
    const input = new TextInputBuilder()
      .setCustomId('limit')
      .setLabel('Limite (0 = illimité, max 99)')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(2)
      .setValue(String(this._clampLimit(record.limit ?? 0)))
      .setPlaceholder('0 à 99');

    return new ModalBuilder()
      .setCustomId(`voc:limit_modal:${record.id}`)
      .setTitle('Limite de membres')
      .addComponents(new ActionRowBuilder().addComponents(input));
  }

  _buildRenameModal(channel) {
    const input = new TextInputBuilder()
      .setCustomId('name')
      .setLabel('Nouveau nom du salon')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(100)
      .setValue(truncate(channel.name, 100));

    return new ModalBuilder()
      .setCustomId(`voc:rename_modal:${channel.id}`)
      .setTitle('Renommer le salon')
      .addComponents(new ActionRowBuilder().addComponents(input));
  }

  // ---------------------------------------------------------------------------
  // Événements vocaux
  // ---------------------------------------------------------------------------

  async handleVoiceStateUpdate(oldState, newState) {
    const member = newState.member ?? oldState.member;
    if (!member || member.user?.bot) return;

    const guild = newState.guild ?? oldState.guild;
    if (!guild) return;

    const settings = this.config.getSection(guild.id, 'voice');

    // Un membre qui quitte un salon temporaire (même pour rejoindre le salon créateur)
    // peut l'avoir laissé vide : on programme toujours sa vérification.
    if (oldState.channelId && oldState.channelId !== newState.channelId) {
      const record = this.store.get(oldState.channelId);
      if (record) this._scheduleEmptyCheck(guild, oldState.channelId);
    }

    if (
      settings.hubChannelId &&
      newState.channelId === settings.hubChannelId &&
      oldState.channelId !== settings.hubChannelId
    ) {
      await this._handleHubJoin(member, settings).catch((error) => {
        console.error('[voc] Erreur lors du join du salon créateur :', error);
      });
    }
  }

  async _handleHubJoin(member, settings) {
    const guild = member.guild;
    const key = `${guild.id}:${member.id}`;
    if (this.creating.has(key)) return;
    this.creating.add(key);

    try {
      // Si le membre possède déjà un salon temporaire actif, on l'y replace.
      const existing = this.store
        .all()
        .find((record) => record.guildId === guild.id && record.ownerId === member.id);
      if (existing) {
        // Annule la vérification « salon vide » éventuellement programmée quand le
        // propriétaire vient de quitter son salon pour rejoindre le hub.
        const pendingCleanup = this.emptyTimers.get(existing.id);
        if (pendingCleanup) {
          clearTimeout(pendingCleanup);
          this.emptyTimers.delete(existing.id);
        }

        const existingChannel =
          guild.channels.cache.get(existing.id) ??
          (await guild.channels.fetch(existing.id).catch(() => null));
        if (existingChannel && existingChannel.type === ChannelType.GuildVoice) {
          try {
            await member.voice.setChannel(existingChannel, 'Retour dans son salon vocal temporaire');
          } catch (error) {
            console.error('[voc] Retour dans le salon existant impossible :', error.message);
            this._scheduleEmptyCheck(guild, existing.id);
          }
          return;
        }
        this._removeRecord(existing.id);
      }

      const hub =
        guild.channels.cache.get(settings.hubChannelId) ??
        (await guild.channels.fetch(settings.hubChannelId).catch(() => null));
      if (!hub || hub.type !== ChannelType.GuildVoice) {
        console.warn(`[voc] Salon créateur introuvable sur le serveur ${guild.id}.`);
        return;
      }

      const me = guild.members.me ?? (await guild.members.fetchMe());
      const required = [
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ManageRoles,
        PermissionFlagsBits.MoveMembers,
      ];
      if (!me.permissions.has(required)) {
        console.warn(
          `[voc] Permissions manquantes sur ${guild.name} : Gérer les salons, Gérer les rôles et Déplacer des membres sont requis.`,
        );
      }

      let categoryId = null;
      if (settings.categoryId) {
        const category =
          guild.channels.cache.get(settings.categoryId) ??
          (await guild.channels.fetch(settings.categoryId).catch(() => null));
        if (category && category.type === ChannelType.GuildCategory) categoryId = category.id;
      }
      if (!categoryId && hub.parentId) {
        const parent = guild.channels.cache.get(hub.parentId);
        if (parent && parent.type === ChannelType.GuildCategory) categoryId = parent.id;
      }

      const name = formatVoiceTemplate(settings.nameTemplate, member);
      const limit = this._clampLimit(settings.defaultLimit ?? 0);

      const permissionOverwrites = [
        {
          id: guild.roles.everyone.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak],
        },
        {
          id: member.id,
          allow: OWNER_VOICE_ALLOW,
        },
        {
          id: me.id,
          allow: BOT_VOICE_ALLOW,
        },
      ];

      let channel;
      try {
        channel = await guild.channels.create({
          name,
          type: ChannelType.GuildVoice,
          parent: categoryId,
          userLimit: limit,
          permissionOverwrites,
          reason: `Salon vocal temporaire pour ${member.user.tag}`,
        });
      } catch (error) {
        console.error(`[voc] Création du salon impossible pour ${member.user.tag} :`, error);
        return;
      }

      // Le membre a pu quitter le salon créateur pendant la création.
      if (member.voice?.channelId !== hub.id) {
        await channel.delete('Membre parti avant la fin de la création').catch(() => {});
        return;
      }

      const record = {
        id: channel.id,
        channelId: channel.id,
        guildId: guild.id,
        ownerId: member.id,
        hubChannelId: hub.id,
        panelMessageId: null,
        locked: false,
        allowedUserIds: [],
        limit,
        createdAt: Date.now(),
      };
      this.store.add(record);

      try {
        await member.voice.setChannel(channel, 'Salon vocal temporaire créé');
      } catch (error) {
        console.error('[voc] Déplacement du propriétaire impossible :', error);
        this._removeRecord(channel.id);
        await channel.delete('Échec du déplacement du propriétaire').catch(() => {});
        return;
      }

      await this._sendPanel(channel, record);
    } finally {
      this.creating.delete(key);
    }
  }

  _scheduleEmptyCheck(guild, channelId) {
    if (this.emptyTimers.has(channelId)) return;
    const timer = setTimeout(() => {
      this.emptyTimers.delete(channelId);
      this._deleteIfEmpty(guild, channelId).catch((error) => {
        console.error('[voc] Erreur lors du nettoyage du salon temporaire :', error);
      });
    }, 700);
    timer.unref?.();
    this.emptyTimers.set(channelId, timer);
  }

  _countHumans(channel) {
    let count = 0;
    for (const member of channel.members?.values?.() ?? []) {
      if (!member.user?.bot) count += 1;
    }
    return count;
  }

  async _deleteIfEmpty(guild, channelId) {
    const record = this.store.get(channelId);
    if (!record) return;

    const channel =
      guild.channels.cache.get(channelId) ??
      (await guild.channels.fetch(channelId).catch(() => null));

    if (!channel) {
      this._removeRecord(channelId);
      return;
    }

    if (this._countHumans(channel) > 0) return;

    try {
      await channel.delete('Salon vocal temporaire vide');
    } catch (error) {
      console.error('[voc] Suppression du salon temporaire impossible :', error.message);
    } finally {
      this._removeRecord(channelId);
    }
  }

  _removeRecord(channelId) {
    const timer = this.emptyTimers.get(channelId);
    if (timer) {
      clearTimeout(timer);
      this.emptyTimers.delete(channelId);
    }
    if (this.store.get(channelId)) this.store.remove(channelId);
  }

  /**
   * Nettoie au démarrage les salons supprimés manuellement ou devenus vides.
   */
  async cleanup() {
    for (const record of [...this.store.all()]) {
      const guild = this.client.guilds.cache.get(record.guildId);
      if (!guild) {
        this._removeRecord(record.id);
        continue;
      }

      const channel =
        guild.channels.cache.get(record.id) ??
        (await guild.channels.fetch(record.id).catch(() => null));

      if (!channel || channel.type !== ChannelType.GuildVoice) {
        this._removeRecord(record.id);
        continue;
      }

      if (this._countHumans(channel) === 0) {
        await this._deleteIfEmpty(guild, record.id);
      }
    }
  }

  handleChannelDelete(channel) {
    if (this.store.get(channel.id)) this._removeRecord(channel.id);
  }

  // ---------------------------------------------------------------------------
  // Panneau de contrôle
  // ---------------------------------------------------------------------------

  /**
   * Applique les permissions du salon temporaire selon l'état verrouillé / autorisé.
   */
  async applyPermissions(channel, record) {
    const guild = channel.guild;
    const reason = 'Mise à jour du salon vocal temporaire';
    const everyoneId = guild.roles.everyone.id;
    const botId = this.client.user.id;

    await channel.permissionOverwrites.edit(
      everyoneId,
      {
        ViewChannel: true,
        Connect: !record.locked,
        Speak: true,
      },
      { type: OverwriteType.Role, reason },
    );

    await channel.permissionOverwrites.edit(
      record.ownerId,
      {
        ViewChannel: true,
        Connect: true,
        Speak: true,
        ManageChannels: true,
        MoveMembers: true,
      },
      { type: OverwriteType.Member, reason },
    );

    await channel.permissionOverwrites.edit(
      botId,
      {
        ViewChannel: true,
        Connect: true,
        ManageChannels: true,
        MoveMembers: true,
        SendMessages: true,
        EmbedLinks: true,
        ReadMessageHistory: true,
        ManageMessages: true,
      },
      { type: OverwriteType.Member, reason },
    );

    for (const userId of record.allowedUserIds ?? []) {
      if (userId === record.ownerId || userId === botId) continue;
      await channel.permissionOverwrites.edit(
        userId,
        {
          ViewChannel: true,
          Connect: true,
          Speak: true,
          SendMessages: true,
          ReadMessageHistory: true,
        },
        { type: OverwriteType.Member, reason },
      );
    }
  }

  async _sendPanel(channel, record) {
    try {
      const message = await channel.send(this.buildPanel(record));
      record.panelMessageId = message.id;
      this.store.update(record.id, { panelMessageId: message.id });
      await message
        .pin('Panneau de contrôle du salon vocal temporaire')
        .catch(() => {});
      return message;
    } catch (error) {
      console.error(`[voc] Panneau de contrôle non envoyé (${record.id}) :`, error.message);
      return null;
    }
  }

  async refreshPanel(channel, record) {
    if (record.panelMessageId) {
      try {
        const message = await channel.messages.fetch(record.panelMessageId);
        if (message) {
          await message.edit(this.buildPanel(record));
          return;
        }
      } catch {
        // Message supprimé ou impossible à modifier : on en renvoie un nouveau.
      }
    }
    await this._sendPanel(channel, record);
  }

  async _canControl(interaction, record) {
    if (interaction.user.id === record.ownerId) return true;
    if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
    const member = await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
    return Boolean(member?.permissions.has(PermissionFlagsBits.ManageGuild));
  }

  async _reply(interaction, content) {
    const payload = { content, flags: EPHEMERAL };
    try {
      if (interaction.isModalSubmit()) {
        if (interaction.deferred || interaction.replied) await interaction.editReply({ content });
        else await interaction.reply(payload);
      } else if (interaction.deferred) {
        await interaction.followUp(payload);
      } else if (interaction.replied) {
        await interaction.followUp(payload);
      } else {
        await interaction.reply(payload);
      }
    } catch {
      // Interaction expirée : on ignore.
    }
  }

  async handleInteraction(interaction) {
    const [namespace, action, channelId] = (interaction.customId ?? '').split(':');
    if (namespace !== 'voc' || !action || !channelId) return;

    const guild = interaction.guild;
    const record = this.store.get(channelId);
    if (!guild || !record || record.guildId !== guild.id) {
      await this._reply(interaction, '❌ Ce salon temporaire n’existe plus.');
      return;
    }

    const channel =
      guild.channels.cache.get(channelId) ??
      (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel) {
      this._removeRecord(channelId);
      await this._reply(interaction, '❌ Ce salon temporaire n’existe plus.');
      return;
    }

    if (!(await this._canControl(interaction, record))) {
      await this._reply(
        interaction,
        '🔒 Seul le propriétaire du salon (ou un administrateur) peut utiliser ces contrôles.',
      );
      return;
    }

    try {
      switch (action) {
        case 'lock':
          await this._handleLock(interaction, channel, record);
          break;
        case 'limit':
          if (interaction.isButton()) await interaction.showModal(this._buildLimitModal(record));
          break;
        case 'rename':
          if (interaction.isButton()) await interaction.showModal(this._buildRenameModal(channel));
          break;
        case 'allow':
          await this._handleAllow(interaction, channel, record);
          break;
        case 'remove':
          await this._handleRemove(interaction, channel, record);
          break;
        case 'limit_modal':
          await this._handleLimitModal(interaction, channel, record);
          break;
        case 'rename_modal':
          await this._handleRenameModal(interaction, channel, record);
          break;
        default:
          break;
      }
    } catch (error) {
      console.error(`[voc] Erreur contrôle « ${action} » (${channelId}) :`, error);
      await this._reply(
        interaction,
        '❌ Une erreur est survenue. Vérifie que le bot a les permissions **Gérer les salons**, **Gérer les rôles** et **Déplacer des membres**.',
      );
    }
  }

  async _handleLock(interaction, channel, record) {
    if (!interaction.isButton()) return;
    await interaction.deferUpdate();

    const previous = Boolean(record.locked);
    const next = !previous;
    record.locked = next;

    try {
      await this.applyPermissions(channel, record);
    } catch (error) {
      record.locked = previous;
      throw error;
    }

    this.store.update(record.id, { locked: next });
    await interaction.editReply(this.buildPanel(record));
  }

  async _handleAllow(interaction, channel, record) {
    if (!interaction.isUserSelectMenu()) return;
    await interaction.deferUpdate();

    const targetId = interaction.values[0];
    if (!targetId) return;

    if (targetId === record.ownerId || targetId === this.client.user.id) {
      await interaction.followUp({
        content: 'ℹ️ Ce membre gère déjà le salon.',
        flags: EPHEMERAL,
      });
      return;
    }

    const allowed = Array.isArray(record.allowedUserIds) ? record.allowedUserIds : [];
    if (allowed.includes(targetId)) {
      await interaction.followUp({
        content: `ℹ️ <@${targetId}> est déjà autorisé à rejoindre le salon.`,
        allowedMentions: { parse: [] },
        flags: EPHEMERAL,
      });
      return;
    }

    await channel.permissionOverwrites.edit(
      targetId,
      {
        ViewChannel: true,
        Connect: true,
        Speak: true,
        SendMessages: true,
        ReadMessageHistory: true,
      },
      { type: OverwriteType.Member, reason: 'Accès autorisé au salon vocal temporaire' },
    );

    const nextAllowed = [...allowed, targetId];
    this.store.update(record.id, { allowedUserIds: nextAllowed });

    await interaction.followUp({
      content: `✅ <@${targetId}> peut maintenant rejoindre le salon, même s’il est verrouillé.`,
      allowedMentions: { parse: [] },
      flags: EPHEMERAL,
    });
    await interaction.editReply(this.buildPanel(record));
  }

  async _handleRemove(interaction, channel, record) {
    if (!interaction.isUserSelectMenu()) return;
    await interaction.deferUpdate();

    const targetId = interaction.values[0];
    if (!targetId) return;

    if (targetId === record.ownerId) {
      await interaction.followUp({
        content: '❌ Impossible de retirer le propriétaire du salon.',
        flags: EPHEMERAL,
      });
      return;
    }
    if (targetId === this.client.user.id) {
      await interaction.followUp({
        content: '❌ Impossible de retirer le bot du salon.',
        flags: EPHEMERAL,
      });
      return;
    }

    const allowed = Array.isArray(record.allowedUserIds) ? record.allowedUserIds : [];
    const wasAllowed = allowed.includes(targetId);
    const member =
      channel.members.get(targetId) ??
      (await interaction.guild.members.fetch(targetId).catch(() => null));
    const inChannel = Boolean(member && member.voice?.channelId === channel.id);

    if (!wasAllowed && !inChannel) {
      await interaction.followUp({
        content: 'ℹ️ Ce membre n’est ni autorisé ni présent dans le salon.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (wasAllowed) {
      await channel.permissionOverwrites.delete(
        targetId,
        'Accès retiré au salon vocal temporaire',
      );
      const nextAllowed = allowed.filter((id) => id !== targetId);
      this.store.update(record.id, { allowedUserIds: nextAllowed });
    }

    if (inChannel) {
      try {
        await member.voice.disconnect('Retiré du salon vocal temporaire');
      } catch (error) {
        console.error('[voc] Impossible d’expulser le membre du vocal :', error.message);
      }
    }

    let content;
    if (inChannel && wasAllowed) {
      content = `🚪 <@${targetId}> a été expulsé du salon et retiré des accès autorisés.`;
    } else if (inChannel) {
      content = `🚪 <@${targetId}> a été expulsé du salon.`;
    } else {
      content = `✅ <@${targetId}> n’est plus autorisé à rejoindre le salon.`;
    }

    await interaction.followUp({
      content,
      allowedMentions: { parse: [] },
      flags: EPHEMERAL,
    });
    await interaction.editReply(this.buildPanel(record));
  }

  async _handleLimitModal(interaction, channel, record) {
    if (!interaction.isModalSubmit()) return;
    await interaction.deferReply({ flags: EPHEMERAL });

    const raw = interaction.fields.getTextInputValue('limit').trim();
    if (!/^\d{1,2}$/.test(raw) || Number(raw) > 99) {
      await interaction.editReply({
        content: '❌ Entre un nombre entier entre **0** et **99** (0 = illimité).',
      });
      return;
    }

    const limit = Number(raw);
    try {
      await channel.setUserLimit(limit, 'Limite du salon vocal temporaire modifiée');
    } catch (error) {
      console.error('[voc] Impossible de modifier la limite :', error);
      await interaction.editReply({
        content: '❌ Impossible de modifier la limite du salon pour le moment.',
      });
      return;
    }

    this.store.update(record.id, { limit });
    await this.refreshPanel(channel, record);
    await interaction.editReply({
      content:
        limit === 0
          ? '✅ Limite retirée : le salon est maintenant **illimité**.'
          : `✅ Limite mise à jour : **${limit} membre${limit > 1 ? 's' : ''}** maximum.`,
    });
  }

  async _handleRenameModal(interaction, channel, record) {
    if (!interaction.isModalSubmit()) return;
    await interaction.deferReply({ flags: EPHEMERAL });

    const name = cleanVoiceChannelName(interaction.fields.getTextInputValue('name'), '');
    if (!name) {
      await interaction.editReply({ content: '❌ Le nom du salon ne peut pas être vide.' });
      return;
    }

    try {
      await channel.setName(name, 'Renommage du salon vocal temporaire');
    } catch (error) {
      console.error('[voc] Impossible de renommer le salon :', error);
      await interaction.editReply({
        content:
          '❌ Impossible de renommer le salon pour le moment (limite de renommage Discord atteinte ?).',
      });
      return;
    }

    await interaction.editReply({
      content: `✅ Le salon a été renommé en **${name.replace(/[*_`~|>]/g, '')}**.`,
    });
  }

  /** Arrête les timers de nettoyage (utile pour les tests). */
  shutdown() {
    for (const timer of this.emptyTimers.values()) clearTimeout(timer);
    this.emptyTimers.clear();
  }
}

module.exports = { TempVoiceManager };

'use strict';

const { randomBytes } = require('node:crypto');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
} = require('discord.js');
const {
  MAX_TIMEOUT,
  discordTime,
  messageLink,
  pickWinners,
  truncate,
} = require('./utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const ACTIVE_COLOR = 0xf1c40f;
const ENDED_COLOR = 0x95a5a6;

/**
 * Gère les giveaways : création, participation, fin programmée, reroll.
 */
class GiveawayManager {
  /**
   * @param {import('discord.js').Client} client
   * @param {import('./store').GiveawayStore} store
   */
  constructor(client, store) {
    this.client = client;
    this.store = store;
    /** @type {Map<string, NodeJS.Timeout>} */
    this.timers = new Map();
    /** @type {Map<string, Promise<object|null>>} */
    this.ending = new Map();
  }

  _newId() {
    let id;
    do {
      id = randomBytes(4).toString('hex');
    } while (this.store.get(id));
    return id;
  }

  /**
   * Construit l'embed et le bouton d'un giveaway.
   *
   * @param {object} record
   */
  buildMessage(record) {
    const ended = Boolean(record.ended);
    const participants = Array.isArray(record.participants) ? record.participants : [];
    const winners = Array.isArray(record.winners) ? record.winners : [];
    const lines = [];

    if (record.description) lines.push(truncate(record.description, 1500));
    if (ended) {
      lines.push(
        winners.length > 0
          ? `🏆 **Gagnant${winners.length > 1 ? 's' : ''} :** ${winners.map((id) => `<@${id}>`).join(', ')}`
          : '😢 **Aucun participant valide.**',
      );
    } else {
      lines.push('Clique sur **Participer** pour tenter ta chance ! 🍀');
    }

    const endTimestamp = ended ? record.endedAt ?? record.endsAt : record.endsAt;
    const embed = new EmbedBuilder()
      .setColor(ended ? ENDED_COLOR : ACTIVE_COLOR)
      .setTitle(truncate(`🎉 ${record.prize}${ended ? ' • Terminé' : ''}`, 256))
      .setDescription(truncate(lines.join('\n\n'), 4096))
      .addFields(
        {
          name: ended ? '⏳ Terminé' : '⏳ Fin',
          value: `${discordTime(endTimestamp, 'R')}\n${discordTime(endTimestamp, 'f')}`,
          inline: true,
        },
        {
          name: '🏆 Gagnant(s)',
          value: String(record.winnersCount),
          inline: true,
        },
        {
          name: '👥 Participants',
          value: String(participants.length),
          inline: true,
        },
      )
      .setFooter({ text: `Giveaway • ${record.id}` });

    if (record.imageUrl) embed.setImage(record.imageUrl);

    const button = new ButtonBuilder()
      .setCustomId(`giveaway:join:${record.id}`)
      .setLabel(ended ? 'Giveaway terminé' : 'Participer')
      .setEmoji(ended ? '🏁' : '🎉')
      .setStyle(ended ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(ended);

    return {
      embeds: [embed],
      components: [new ActionRowBuilder().addComponents(button)],
      allowedMentions: { parse: [] },
    };
  }

  /**
   * Crée et publie un giveaway.
   */
  async create({ guild, channel, hostId, prize, description, winnersCount, durationMs, imageUrl }) {
    const now = Date.now();
    const record = {
      id: this._newId(),
      guildId: guild.id,
      channelId: channel.id,
      messageId: null,
      prize: truncate(prize.trim(), 200),
      description: description?.trim() ? truncate(description.trim(), 1500) : null,
      winnersCount,
      hostId,
      createdAt: now,
      endsAt: now + durationMs,
      ended: false,
      endedAt: null,
      winners: [],
      participants: [],
      imageUrl: imageUrl ?? null,
    };

    this.store.add(record);

    try {
      const message = await channel.send(this.buildMessage(record));
      record.messageId = message.id;
      this.store.update(record.id, { messageId: message.id });
    } catch (error) {
      this.store.remove(record.id);
      throw error;
    }

    this.schedule(record);
    return record;
  }

  /**
   * (Re)programme la fin d'un giveaway actif.
   */
  schedule(record) {
    this._clearTimer(record.id);

    const tick = () => {
      const fresh = this.store.get(record.id);
      if (!fresh || fresh.ended) {
        this.timers.delete(record.id);
        return;
      }

      const remaining = fresh.endsAt - Date.now();
      if (remaining <= 0) {
        this.timers.delete(record.id);
        this.end(fresh.id).catch((error) => {
          console.error(`[giveaway] Erreur lors de la fin de ${fresh.id} :`, error);
        });
        return;
      }

      const timer = setTimeout(tick, Math.min(remaining, MAX_TIMEOUT));
      timer.unref?.();
      this.timers.set(fresh.id, timer);
    };

    tick();
  }

  _clearTimer(id) {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
  }

  /**
   * Reprend les giveaways actifs après un redémarrage du bot.
   */
  async resume() {
    for (const record of [...this.store.all()]) {
      if (record.ended) continue;
      if (!record.messageId) {
        this.store.remove(record.id);
        continue;
      }
      if (record.endsAt <= Date.now()) {
        await this.end(record.id).catch((error) => {
          console.error(`[giveaway] Impossible de terminer ${record.id} au démarrage :`, error);
        });
      } else {
        this.schedule(record);
      }
    }
  }

  /**
   * Termine un giveaway immédiatement. Plusieurs appels simultanés partagent la même promesse.
   *
   * @param {string} id
   * @returns {Promise<object|null>}
   */
  end(id) {
    const inProgress = this.ending.get(id);
    if (inProgress) return inProgress;

    const promise = this._end(id).finally(() => {
      this.ending.delete(id);
    });
    this.ending.set(id, promise);
    return promise;
  }

  async _end(id) {
    const record = this.store.get(id);
    if (!record) throw new Error('Giveaway introuvable.');
    if (record.ended) return record;

    this._clearTimer(id);

    const guild = await this.client.guilds.fetch(record.guildId).catch(() => null);
    const eligible = guild
      ? await this._eligibleParticipants(guild, record.participants ?? [])
      : [];
    const winners = pickWinners(eligible, record.winnersCount);
    const endedAt = Date.now();

    record.ended = true;
    record.endedAt = endedAt;
    record.winners = winners;
    this.store.update(id, { ended: true, endedAt, winners });

    await this._updateMessage(record);
    await this._announceEnd(record);

    return record;
  }

  /**
   * Retire les participants qui ont quitté le serveur (ou qui sont des bots).
   */
  async _eligibleParticipants(guild, ids) {
    const uniqueIds = [...new Set(ids ?? [])];
    const checked = await Promise.all(
      uniqueIds.map(async (id) => {
        let member = guild.members.cache.get(id);
        if (!member) {
          member = await guild.members.fetch(id).catch(() => null);
        }
        return member && !member.user.bot ? id : null;
      }),
    );
    return checked.filter(Boolean);
  }

  async _updateMessage(record) {
    try {
      const channel = await this.client.channels.fetch(record.channelId);
      if (!channel || !channel.isTextBased() || !('messages' in channel)) return;
      const message = await channel.messages.fetch(record.messageId);
      await message.edit(this.buildMessage(record));
    } catch (error) {
      console.error(`[giveaway] Impossible de mettre à jour le message ${record.id} :`, error.message);
    }
  }

  async _announceEnd(record, { reroll = false } = {}) {
    try {
      const channel = await this.client.channels.fetch(record.channelId);
      if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') return false;

      const link = messageLink(record.guildId, record.channelId, record.messageId);
      let content;

      if (record.winners.length > 0) {
        const mentions = record.winners.map((id) => `<@${id}>`).join(', ');
        const plural = record.winners.length > 1;
        if (reroll) {
          content = `🎲 **Reroll** du giveaway **${record.prize}** : félicitations ${mentions} ! ${
            plural ? 'Vous avez' : 'Tu as'
          } gagné !\n🔗 ${link}`;
        } else {
          content = `🎉 Félicitations ${mentions} ! ${
            plural ? 'Vous avez' : 'Tu as'
          } gagné **${record.prize}** !\n🔗 ${link}`;
        }
      } else {
        content = `😢 Le giveaway **${record.prize}** s'est terminé sans participant valide.\n🔗 ${link}`;
      }

      await channel.send({
        content,
        allowedMentions: { users: record.winners, parse: [] },
      });
      return true;
    } catch (error) {
      console.error(`[giveaway] Impossible d'annoncer le résultat de ${record.id} :`, error.message);
      return false;
    }
  }

  /**
   * Reroll un giveaway terminé, en excluant les gagnants précédents.
   */
  async reroll(id, count) {
    const record = this.store.get(id);
    if (!record) throw new Error('Giveaway introuvable.');
    if (!record.ended) throw new Error("Ce giveaway n'est pas encore terminé.");

    const guild = await this.client.guilds.fetch(record.guildId).catch(() => null);
    if (!guild) throw new Error('Serveur introuvable.');

    const eligible = await this._eligibleParticipants(guild, record.participants ?? []);
    const alreadyWon = new Set([...(record.pastWinners ?? []), ...(record.winners ?? [])]);
    const candidates = eligible.filter((userId) => !alreadyWon.has(userId));
    const winners = pickWinners(candidates, count ?? record.winnersCount);

    if (winners.length === 0) {
      throw new Error(
        'Aucun participant éligible pour le reroll (tous les participants ont déjà gagné ou ont quitté le serveur).',
      );
    }

    record.pastWinners = [...alreadyWon];
    record.winners = winners;
    record.rerollCount = (record.rerollCount ?? 0) + 1;
    record.rerolledAt = Date.now();
    this.store.update(id, {
      winners,
      pastWinners: record.pastWinners,
      rerollCount: record.rerollCount,
      rerolledAt: record.rerolledAt,
    });

    await this._updateMessage(record);
    await this._announceEnd(record, { reroll: true });
    return record;
  }

  /**
   * Retrouve un giveaway d'un serveur par son identifiant court ou l'ID de son message.
   */
  findInGuild(guildId, input) {
    const query = String(input ?? '').trim();
    if (!query) return null;
    return (
      this.store
        .all()
        .find(
          (record) =>
            record.guildId === guildId && (record.id === query || record.messageId === query),
        ) ?? null
    );
  }

  listActive(guildId) {
    return this.store
      .all()
      .filter((record) => record.guildId === guildId && !record.ended)
      .sort((a, b) => a.endsAt - b.endsAt);
  }

  listEnded(guildId) {
    return this.store
      .all()
      .filter((record) => record.guildId === guildId && record.ended)
      .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
  }

  async handleInteraction(interaction) {
    if (!interaction.isButton() || !interaction.customId.startsWith('giveaway:join:')) return;

    const id = interaction.customId.split(':')[2];
    const record = this.store.get(id);

    if (!record || record.guildId !== interaction.guildId) {
      await interaction.reply({
        content: '❌ Ce giveaway est introuvable.',
        flags: EPHEMERAL,
      });
      return;
    }

    if (record.ended || this.ending.has(id)) {
      await interaction.reply({
        content: '🏁 Ce giveaway est terminé.',
        flags: EPHEMERAL,
      });
      return;
    }

    await interaction.deferReply({ flags: EPHEMERAL });

    // On relit l'enregistrement après le defer pour éviter une course avec la fin du giveaway.
    const fresh = this.store.get(id);
    if (!fresh || fresh.ended || this.ending.has(id)) {
      await interaction.editReply({ content: '🏁 Ce giveaway est terminé.' });
      return;
    }

    const index = fresh.participants.indexOf(interaction.user.id);
    let joined;
    if (index === -1) {
      fresh.participants.push(interaction.user.id);
      joined = true;
    } else {
      fresh.participants.splice(index, 1);
      joined = false;
    }
    this.store.update(fresh.id, { participants: fresh.participants });

    try {
      if (interaction.message) {
        await interaction.message.edit(this.buildMessage(fresh));
      } else {
        await this._updateMessage(fresh);
      }
    } catch (error) {
      console.error('[giveaway] Impossible de rafraîchir le message après participation :', error.message);
    }

    const deadline = discordTime(fresh.endsAt, 'R');
    await interaction.editReply({
      content: joined
        ? `✅ Tu participes au giveaway **${fresh.prize}** ! Bonne chance ! Fin ${deadline}.`
        : `❌ Tu ne participes plus au giveaway **${fresh.prize}**.`,
    });
  }

  async handleAutocomplete(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const focused = String(interaction.options.getFocused(true).value ?? '').toLowerCase();
    const records =
      subcommand === 'terminer'
        ? this.listActive(interaction.guildId).filter((record) => !this.ending.has(record.id))
        : subcommand === 'reroll'
          ? this.listEnded(interaction.guildId)
          : [];

    const choices = records
      .filter(
        (record) =>
          record.prize.toLowerCase().includes(focused) || record.id.toLowerCase().includes(focused),
      )
      .slice(0, 25)
      .map((record) => ({
        name: truncate(
          `${record.ended ? '🏁' : '🟢'} ${record.prize} — ${record.participants.length} part. — ${record.id}`,
          100,
        ),
        value: record.id,
      }));

    await interaction.respond(choices).catch(() => {});
  }

  /** Arrête tous les timers (utile pour les tests). */
  shutdown() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}

module.exports = { GiveawayManager };

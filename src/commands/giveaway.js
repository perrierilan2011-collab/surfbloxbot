'use strict';

const {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const {
  discordTime,
  formatDuration,
  messageLink,
  parseDuration,
  truncate,
} = require('../lib/utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const MIN_DURATION = 10_000;
const MAX_DURATION = 60 * 24 * 60 * 60 * 1000;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('🎁 Créer et gérer des giveaways')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('creer')
        .setDescription('Créer un nouveau giveaway avec un bouton de participation')
        .addStringOption((option) =>
          option
            .setName('prix')
            .setDescription('Lot à gagner')
            .setRequired(true)
            .setMaxLength(200),
        )
        .addStringOption((option) =>
          option
            .setName('duree')
            .setDescription('Durée : 30s, 10m, 2h, 1j, 1h30m… (entre 10 s et 60 jours)')
            .setRequired(true)
            .setMaxLength(30),
        )
        .addIntegerOption((option) =>
          option
            .setName('gagnants')
            .setDescription('Nombre de gagnants (défaut : 1)')
            .setRequired(false)
            .setMinValue(1)
            .setMaxValue(20),
        )
        .addChannelOption((option) =>
          option
            .setName('salon')
            .setDescription('Salon où publier le giveaway (défaut : salon actuel)')
            .setRequired(false)
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addStringOption((option) =>
          option
            .setName('description')
            .setDescription('Petite description affichée sous le lot')
            .setRequired(false)
            .setMaxLength(1000),
        )
        .addAttachmentOption((option) =>
          option
            .setName('image')
            .setDescription('Image à afficher dans le giveaway')
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('terminer')
        .setDescription('Terminer un giveaway immédiatement et tirer les gagnants')
        .addStringOption((option) =>
          option
            .setName('giveaway')
            .setDescription('Giveaway à terminer (tape pour rechercher)')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('reroll')
        .setDescription('Tirer au sort un nouveau gagnant parmi les autres participants')
        .addStringOption((option) =>
          option
            .setName('giveaway')
            .setDescription('Giveaway terminé (tape pour rechercher)')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addIntegerOption((option) =>
          option
            .setName('gagnants')
            .setDescription('Nombre de gagnants à retirer (défaut : nombre du giveaway)')
            .setRequired(false)
            .setMinValue(1)
            .setMaxValue(20),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('liste').setDescription('Afficher les giveaways en cours sur le serveur'),
    ),

  async autocomplete(interaction) {
    await interaction.client.giveaways.handleAutocomplete(interaction);
  },

  async execute(interaction) {
    const client = interaction.client;
    const guild = interaction.guild;
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'creer') {
      const prize = interaction.options.getString('prix', true).trim();
      const durationInput = interaction.options.getString('duree', true);
      const winnersCount = interaction.options.getInteger('gagnants') ?? 1;
      const channel = interaction.options.getChannel('salon') ?? interaction.channel;
      const description = interaction.options.getString('description');
      const image = interaction.options.getAttachment('image');

      const durationMs = parseDuration(durationInput);
      if (durationMs === null) {
        await interaction.reply({
          content:
            '❌ Durée invalide. Utilise par exemple `30s`, `10m`, `2h`, `1j` ou `1h30m`.',
          flags: EPHEMERAL,
        });
        return;
      }
      if (durationMs < MIN_DURATION) {
        await interaction.reply({
          content: '❌ La durée minimale d’un giveaway est de **10 secondes**.',
          flags: EPHEMERAL,
        });
        return;
      }
      if (durationMs > MAX_DURATION) {
        await interaction.reply({
          content: '❌ La durée maximale d’un giveaway est de **60 jours**.',
          flags: EPHEMERAL,
        });
        return;
      }

      if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
        await interaction.reply({
          content: '❌ Je ne peux pas envoyer de message dans ce salon.',
          flags: EPHEMERAL,
        });
        return;
      }

      if (!prize) {
        await interaction.reply({
          content: '❌ Le lot à gagner ne peut pas être vide.',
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

      const me = guild.members.me ?? (await guild.members.fetchMe());
      const permissions = channel.permissionsFor(me);
      if (
        !permissions?.has([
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

      await interaction.deferReply({ flags: EPHEMERAL });

      const record = await client.giveaways.create({
        guild,
        channel,
        hostId: interaction.user.id,
        prize,
        description,
        winnersCount,
        durationMs,
        imageUrl: image?.url ?? null,
      });

      await interaction.editReply({
        content: `✅ Giveaway créé pour **${record.prize}** !\n⏳ Fin dans **${formatDuration(durationMs)}** (${discordTime(record.endsAt, 'f')})\n🔗 ${messageLink(guild.id, channel.id, record.messageId)}`,
      });
      return;
    }

    if (subcommand === 'terminer') {
      const query = interaction.options.getString('giveaway', true);
      const record = client.giveaways.findInGuild(guild.id, query);
      if (!record) {
        await interaction.reply({
          content: '❌ Giveaway introuvable sur ce serveur.',
          flags: EPHEMERAL,
        });
        return;
      }
      if (record.ended) {
        await interaction.reply({
          content: '🏁 Ce giveaway est déjà terminé.',
          flags: EPHEMERAL,
        });
        return;
      }

      await interaction.deferReply({ flags: EPHEMERAL });
      const finished = await client.giveaways.end(record.id);
      const result =
        finished.winners.length > 0
          ? `🏆 Gagnant${finished.winners.length > 1 ? 's' : ''} : ${finished.winners.map((id) => `<@${id}>`).join(', ')}`
          : '😢 Aucun participant valide.';

      await interaction.editReply({
        content: `✅ Giveaway **${finished.prize}** terminé !\n${result}`,
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (subcommand === 'reroll') {
      const query = interaction.options.getString('giveaway', true);
      const count = interaction.options.getInteger('gagnants') ?? undefined;
      const record = client.giveaways.findInGuild(guild.id, query);
      if (!record) {
        await interaction.reply({
          content: '❌ Giveaway introuvable sur ce serveur.',
          flags: EPHEMERAL,
        });
        return;
      }
      if (!record.ended) {
        await interaction.reply({
          content: '❌ Ce giveaway n’est pas encore terminé. Utilise `/giveaway terminer` d’abord.',
          flags: EPHEMERAL,
        });
        return;
      }

      await interaction.deferReply({ flags: EPHEMERAL });
      try {
        const updated = await client.giveaways.reroll(record.id, count);
        await interaction.editReply({
          content: `🎲 Reroll effectué pour **${updated.prize}** !\n🏆 Nouveau${updated.winners.length > 1 ? 'x gagnants' : ' gagnant'} : ${updated.winners.map((id) => `<@${id}>`).join(', ')}`,
          allowedMentions: { parse: [] },
        });
      } catch (error) {
        await interaction.editReply({ content: `❌ ${error.message}` });
      }
      return;
    }

    if (subcommand === 'liste') {
      const active = client.giveaways.listActive(guild.id);
      if (active.length === 0) {
        await interaction.reply({
          content: 'ℹ️ Aucun giveaway en cours sur ce serveur.',
          flags: EPHEMERAL,
        });
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle('🎁 Giveaways en cours')
        .setDescription(`${active.length} giveaway(s) actif(s) sur le serveur.`);

      for (const record of active.slice(0, 25)) {
        embed.addFields({
          name: truncate(`🎁 ${record.prize}`, 256),
          value: [
            `⏳ Fin ${discordTime(record.endsAt, 'R')} • 👥 ${record.participants.length} participant${record.participants.length > 1 ? 's' : ''} • 🏆 ${record.winnersCount} gagnant${record.winnersCount > 1 ? 's' : ''}`,
            `🔗 [Voir le giveaway](${messageLink(record.guildId, record.channelId, record.messageId)})`,
          ].join('\n'),
        });
      }

      if (active.length > 25) {
        embed.setFooter({ text: `Seuls les 25 premiers giveaways sont affichés (${active.length} au total).` });
      }

      await interaction.reply({ embeds: [embed], flags: EPHEMERAL });
    }
  },
};

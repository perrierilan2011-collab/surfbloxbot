'use strict';

const { EmbedBuilder, MessageFlags, SlashCommandBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('aide')
    .setDescription('📖 Afficher la liste des commandes du bot')
    .setDMPermission(false),

  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('📖 Aide • Commandes du bot')
      .setDescription(
        'Voici tout ce que je sais faire. Les commandes entre parenthèses sont réservées aux membres avec les permissions indiquées.',
      )
      .addFields(
        {
          name: '📢 Annonces — `/annonce`',
          value: [
            '`/annonce salon titre message [couleur] [ping] [image]`',
            'Envoie une annonce en embed avec couleur, rôle à mentionner et image optionnels. *(Gérer les messages)*',
          ].join('\n'),
        },
        {
          name: '🎁 Giveaways — `/giveaway`',
          value: [
            '`/giveaway creer prix duree [gagnants] [salon] [description] [image]`',
            '`/giveaway terminer giveaway` • `/giveaway reroll giveaway [gagnants]` • `/giveaway liste`',
            'Les membres cliquent sur **Participer** (re-cliquer retire la participation). Tirage automatique à la fin. *(Gérer le serveur)*',
          ].join('\n'),
        },
        {
          name: '🎫 Tickets — `/ticket`',
          value: [
            '`/ticket setup salon categorie [role_support] [description]`',
            '`/ticket ajouter membre` • `/ticket retirer membre`',
            'Panneau avec bouton **Ouvrir un ticket** → salon privé avec l’équipe. Bouton **Fermer le ticket** avec confirmation. *(Gérer le serveur pour setup ; équipe support / créateur dans un ticket)*',
          ].join('\n'),
        },
        {
          name: '👋 Bienvenue — `/bienvenue`',
          value: [
            '`/bienvenue configurer salon [message] [couleur]`',
            '`/bienvenue test` • `/bienvenue desactiver` • `/bienvenue statut`',
            'Variables : `{mention}`, `{user}`, `{username}`, `{displayname}`, `{servername}`, `{membercount}`. *(Gérer le serveur)*',
          ].join('\n'),
        },
        {
          name: '🔊 Vocaux temporaires — `/voc`',
          value: [
            '`/voc setup salon [categorie] [nom] [limite]`',
            '`/voc statut` • `/voc desactiver`',
            'Rejoins le salon créateur : un salon vocal temporaire est créé à ton nom avec un panneau pour **verrouiller**, **autoriser** des membres, **expulser**, **renommer** et **limiter** le nombre de places. *(Gérer le serveur)*',
          ].join('\n'),
        },
      )
      .setFooter({ text: 'Astuce : tape « / » puis le nom d’une commande pour la voir apparaître.' });

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};

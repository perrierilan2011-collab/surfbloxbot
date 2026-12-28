# 🤖 Bot Discord — Annonces, Giveaways, Tickets, Bienvenue & Vocaux temporaires

Un bot Discord clé en main (Node.js + discord.js v14) avec des commandes slash en français :

| Fonctionnalité | Commande | Ce que ça fait |
| --- | --- | --- |
| 📢 **Annonces** | `/annonce` | Publie une annonce en embed (titre, message, couleur, rôle à mentionner, image). |
| 🎁 **Giveaways** | `/giveaway` | Crée un giveaway avec bouton **Participer**, tirage automatique, fin anticipée et reroll. |
| 🎫 **Tickets** | `/ticket` | Publie un panneau **Ouvrir un ticket** qui crée un salon privé avec l'équipe support. |
| 👋 **Bienvenue** | `/bienvenue` | Envoie un message d'arrivée personnalisé quand un membre rejoint le serveur. |
| 🔊 **Vocaux temporaires** | `/voc` | Rejoins le salon créateur → un salon vocal à ton nom est créé, avec panneau pour verrouiller, autoriser des membres, expulser, renommer et limiter les places. |
| 📖 **Aide** | `/aide` | Affiche toutes les commandes directement dans Discord. |

Toutes les données (configuration par serveur, giveaways en cours, tickets ouverts, vocaux temporaires) sont sauvegardées dans `data/*.json` : le bot reprend correctement après un redémarrage.

---

## 🚀 Installation pas à pas

### 1. Prérequis

- **Node.js 20 ou plus récent** (recommandé : Node.js 22 LTS ou 24).
- Un compte Discord et un serveur où tu as les permissions **Administrateur** pour inviter le bot.

### 2. Installer le projet

Dans le dossier du projet :

```bash
npm install
```

### 3. Créer l'application sur le Discord Developer Portal

1. Va sur <https://discord.com/developers/applications> puis clique sur **New Application**.
2. Donne-lui un nom (ex. « Bot du serveur »).
3. Onglet **General Information** : copie l'**Application ID** (ce sera `CLIENT_ID`).
4. Onglet **Bot** :
   - Clique sur **Reset Token** puis copie le token (ce sera `DISCORD_TOKEN`). ⚠️ Ne partage jamais ce token.
   - Dans **Privileged Gateway Intents**, active **SERVER MEMBERS INTENT** (obligatoire pour les messages d'arrivée et le compteur de membres). Tu peux laisser les autres intents désactivés.

### 4. Inviter le bot sur ton serveur

Dans **OAuth2 > URL Generator** :

- Coche les scopes **bot** et **applications.commands**.
- Coche les permissions suivantes :
  - Voir les salons (`View Channels`)
  - Envoyer des messages (`Send Messages`)
  - Intégrer des liens (`Embed Links`)
  - Joindre des fichiers (`Attach Files`)
  - Voir l'historique des messages (`Read Message History`)
  - Gérer les messages (`Manage Messages`)
  - Gérer les salons (`Manage Channels`)
  - Gérer les rôles (`Manage Roles`)
  - Déplacer des membres (`Move Members`)
  - Se connecter (`Connect`)
  - Parler (`Speak`)

Ou utilise directement cette URL en remplaçant `TON_CLIENT_ID` par ton Application ID (elle contient les permissions ci-dessus, valeur `288484368`) :

```text
https://discord.com/oauth2/authorize?client_id=TON_CLIENT_ID&permissions=288484368&scope=bot%20applications.commands
```

> 💡 Tu peux aussi cocher **Administrator** pour un test rapide, mais les permissions ci-dessus sont le minimum recommandé.
> Le rôle du bot doit être **placé plus haut** que le rôle support (et des rôles qu'il doit gérer) dans la hiérarchie des rôles du serveur.

### 5. Configurer le fichier `.env`

Copie `.env.example` en `.env` :

```bash
# Windows (PowerShell)
Copy-Item .env.example .env
# macOS / Linux
cp .env.example .env
```

Puis remplis `.env` :

```env
DISCORD_TOKEN=ton_token_secret
CLIENT_ID=ton_application_id
GUILD_ID=id_de_ton_serveur
```

- `GUILD_ID` est **optionnel** mais fortement recommandé : quand il est renseigné, les commandes sont déployées **instantanément** sur ton serveur. Sinon, elles sont déployées globalement (propagation jusqu'à 1 heure).
- Pour trouver l'ID de ton serveur : Discord > Paramètres > Avancés > **Mode développeur**, puis clic droit sur le serveur > **Copier l'identifiant du serveur**.

### 6. Déployer les commandes

```bash
npm run deploy
```

Tu dois voir : `✅ 6 commande(s) déployée(s) instantanément sur le serveur ...`.

### 7. Démarrer le bot

```bash
npm start
```

Pour le développement, `npm run dev` redémarre automatiquement le bot à chaque modification.

Une fois connecté, tape `/aide` dans Discord pour voir toutes les commandes.

---

## 📚 Utilisation des commandes

### 📢 `/annonce` — Annonces

```
/annonce salon:#annonces titre:"Maintenance ce soir" message:"Le serveur sera indisponible de 22h à 23h." couleur:#FF5733 ping:@Membres image:[fichier]
```

- `salon` : salon texte ou salon d'annonces où publier.
- `titre` : titre de l'embed (250 caractères max).
- `message` : contenu Markdown (4000 caractères max).
- `couleur` (optionnel) : code hexadécimal `#RRGGBB`.
- `ping` (optionnel) : rôle à mentionner.
- `image` (optionnel) : image jointe à afficher dans l'embed.

Permission requise : **Gérer les messages**. Le bot doit pouvoir voir le salon, envoyer des messages et intégrer des liens.

---

### 🎁 `/giveaway` — Giveaways

| Commande | Description |
| --- | --- |
| `/giveaway creer prix duree [gagnants] [salon] [description] [image]` | Crée et publie un giveaway avec un bouton **Participer**. |
| `/giveaway terminer giveaway` | Termine immédiatement le giveaway choisi et tire les gagnants. |
| `/giveaway reroll giveaway [gagnants]` | Retire au sort de nouveaux gagnants parmi les participants n'ayant **jamais gagné** à ce giveaway. |
| `/giveaway liste` | Affiche les giveaways en cours sur le serveur. |

**Exemples :**

```
/giveaway creer prix:"Nitro Classique 1 mois" duree:2j gagnants:2 salon:#giveaways
/giveaway creer prix:"10 000 Robux" duree:1h30m description:"Tirage dans 1h30, bonne chance !"
```

**Durées acceptées :** `30s`, `10m`, `2h`, `1j` (ou `1d`), et les combinaisons comme `1h30m` ou `2j12h`. Minimum **10 secondes**, maximum **60 jours**.

**Fonctionnement :**

- Les membres cliquent sur **Participer** pour s'inscrire ; recliquer retire leur participation.
- Le compteur de participants se met à jour en direct.
- À la fin, le bot tire au sort avec un générateur aléatoire cryptographique, désactive le bouton, affiche les gagnants dans l'embed et les mentionne dans le salon.
- Les participants ayant quitté le serveur sont automatiquement exclus du tirage.
- Un redémarrage du bot ne fait pas perdre les giveaways en cours : ils sont repris au démarrage.
- Le reroll exclut tous les gagnants précédents (y compris ceux des rerolls antérieurs).

Permission requise : **Gérer le serveur**. Le bot doit pouvoir voir le salon, envoyer des messages et intégrer des liens.

---

### 🎫 `/ticket` — Tickets de support

**Mise en place (une seule fois) :**

```
/ticket setup salon:#🎫-tickets categorie:📁-Tickets role_support:@Support description:"Besoin d'aide ? Ouvre un ticket !"
```

- `salon` : salon où publier le panneau avec le bouton **Ouvrir un ticket**.
- `categorie` : catégorie où seront créés les salons de tickets.
- `role_support` (optionnel) : rôle de l'équipe support qui voit et gère tous les tickets.
- `description` (optionnel) : texte personnalisé du panneau.

**Fonctionnement :**

1. Un membre clique sur **Ouvrir un ticket**.
2. Le bot crée un salon `ticket-pseudo` dans la catégorie choisie, **privé** : seul le membre, l'équipe support (rôle configuré), les admins et le bot y ont accès.
3. Un message d'accueil est envoyé avec un bouton **Fermer le ticket**.
4. Chaque membre ne peut avoir qu'**un seul ticket ouvert** à la fois.
5. Le bouton **Fermer le ticket** demande une confirmation, puis supprime définitivement le salon (et libère le membre pour rouvrir un ticket plus tard).

**Gérer les participants à un ticket :**

```
/ticket ajouter membre:@ami      # ajoute un membre au ticket courant
/ticket retirer membre:@ami      # retire un membre du ticket courant
```

Ces deux commandes fonctionnent uniquement dans un salon de ticket, et sont réservées au créateur du ticket, à l'équipe support et aux modérateurs (`Gérer les salons`).

> ⚠️ **Important :** place le rôle du bot **au-dessus du rôle support** dans la hiérarchie des rôles, et donne-lui les permissions **Gérer les salons** et **Gérer les rôles**. Sans cela, il ne pourra pas créer les tickets privés ni gérer leurs accès.

Les tickets ouverts sont enregistrés dans `data/tickets.json` : les boutons continuent de fonctionner après un redémarrage.

---

### 👋 `/bienvenue` — Message d'arrivée

| Commande | Description |
| --- | --- |
| `/bienvenue configurer salon [message] [couleur]` | Définit le salon, le message et la couleur de l'embed de bienvenue. |
| `/bienvenue test` | Envoie un aperçu réel dans le salon configuré. |
| `/bienvenue desactiver` | Désactive les messages d'arrivée (le message et la couleur sont conservés). |
| `/bienvenue statut` | Affiche la configuration actuelle. |

**Exemple :**

```
/bienvenue configurer salon:#👋-bienvenue couleur:#57F287 message:"Bienvenue {mention} sur **{servername}** ! Tu es notre {membercount}ᵉ membre. 🎉"
```

**Variables disponibles dans le message :**

| Variable | Remplacée par |
| --- | --- |
| `{mention}` | Mention du nouveau membre (`@Pseudo`) |
| `{user}` / `{username}` | Nom d'utilisateur Discord |
| `{displayname}` | Pseudo affiché sur le serveur |
| `{servername}` | Nom du serveur |
| `{membercount}` | Nombre de membres du serveur |

Le message est envoyé dans un embed avec l'avatar du membre, son nom de serveur et le compteur de membres. Permission requise : **Gérer le serveur**. L'intent privilégié **Server Members Intent** doit être activé dans le Developer Portal (étape 3).

---

### 🔊 `/voc` — Salons vocaux temporaires

**Mise en place :**

Crée d'abord un salon vocal qui servira de « bouton » (ex. `➕・Créer un vocal`), puis configure-le :

```
/voc setup salon:#➕・Créer-un-vocal categorie:🔊・Vocaux-temporaires nom:"🔊・{username}" limite:0
```

- `salon` : le salon vocal d'origine. Quand un membre le rejoint, le bot crée automatiquement un salon temporaire et l'y déplace.
- `categorie` (optionnel) : catégorie où placer les salons temporaires (par défaut : celle du salon d'origine).
- `nom` (optionnel) : modèle du nom. Variables : `{username}`, `{displayname}`, `{voc}` (pseudo affiché), `{tag}`. Défaut : `🔊・{username}`.
- `limite` (optionnel) : limite de places par défaut (0 à 99, 0 = illimitée).

Autres commandes : `/voc statut` et `/voc desactiver` (les salons déjà ouverts restent actifs et se suppriment quand ils se vident).

**Panneau de contrôle :**

Quand un membre rejoint le salon créateur, le bot crée un salon vocal à son nom et poste dans le **chat du salon vocal** un panneau épinglé avec :

| Contrôle | Effet |
| --- | --- |
| 🔒 **Verrouiller / Déverrouiller** | Verrouiller rend le salon **privé** : personne ne peut le rejoindre, sauf le propriétaire et les membres autorisés. Déverrouiller le rend public. |
| ✅ **Autoriser un membre** | Choisis un membre dans la liste : il pourra rejoindre le salon **même s'il est verrouillé**. |
| 🚪 **Retirer / expulser un membre** | Retire l'accès d'un membre autorisé et/ou l'expulse du salon s'il s'y trouve. |
| ✏️ **Renommer** | Ouvre une fenêtre pour changer le nom du salon. |
| 👥 **Limite** | Ouvre une fenêtre pour fixer le nombre maximum de membres (0 = illimitée, 99 max). |

**Bon à savoir :**

- Seul le **propriétaire** du salon (ou un membre avec la permission **Gérer le serveur**) peut utiliser le panneau.
- Le propriétaire reçoit aussi la permission **Gérer le salon** sur son salon temporaire : il peut donc le gérer directement depuis Discord s'il le souhaite.
- Si le propriétaire retourne dans le salon créateur alors que son salon existe encore, il est simplement replacé dedans (pas de doublon).
- Le salon temporaire est **supprimé automatiquement** dès qu'il ne reste plus aucun membre dedans (vérifié ~0,7 s après le départ du dernier membre).
- Au redémarrage, les salons temporaires vides sont nettoyés et les salons encore occupés sont conservés.
- Permissions du bot nécessaires : **Gérer les salons**, **Gérer les rôles**, **Déplacer des membres**, **Voir les salons**, **Envoyer des messages**, **Intégrer des liens**, **Gérer les messages** (pour épingler le panneau), **Voir l'historique**.
- Le panneau est envoyé dans le chat du salon vocal (fonctionnalité « texte dans les salons vocaux » de Discord).

---

## 🛠️ Dépannage

| Problème | Solution |
| --- | --- |
| Les commandes `/...` n'apparaissent pas | Lance `npm run deploy`. Si `GUILD_ID` est vide, attends jusqu'à 1 h ou renseigne-le pour un déploiement instantané. Vérifie que le bot a bien été invité avec le scope `applications.commands`. |
| `Configuration incomplète` au lancement | Vérifie que `.env` existe (copié depuis `.env.example`) et contient `DISCORD_TOKEN` et `CLIENT_ID`. |
| `Connexion à Discord impossible` | Le token est incorrect ou a été réinitialisé : recopie-le depuis Developer Portal > Bot > Reset Token. |
| Le message de bienvenue ne s'envoie pas | Active **SERVER MEMBERS INTENT** dans Developer Portal > Bot, puis redémarre le bot. Vérifie aussi les permissions du bot dans le salon. |
| Les tickets ne se créent pas | Donne au bot **Gérer les salons** et **Gérer les rôles**, place son rôle au-dessus du rôle support, et vérifie que la catégorie configurée existe toujours (`/ticket setup`). |
| Le salon vocal temporaire ne se crée pas | Vérifie `/voc statut`, que le salon créateur existe toujours, et que le bot a **Gérer les salons**, **Gérer les rôles** et **Déplacer des membres**. |
| Le panneau vocal n'apparaît pas dans le salon | Le bot doit pouvoir **Voir le salon**, **Envoyer des messages** et **Intégrer des liens** dans la catégorie des vocaux (ou globalement). |
| « Impossible de renommer » le vocal | Discord limite fortement le nombre de renommages de salons (2 par 10 minutes). Réessaie plus tard. |
| Erreur de permission en ajoutant/retirant un membre à un ticket ou un vocal | Le bot a besoin de **Gérer les rôles** et son rôle doit être au-dessus des rôles concernés. |

---

## 🔐 Permissions du bot (résumé)

| Permission | Utilité |
| --- | --- |
| Voir les salons | Lire les salons configurés |
| Envoyer des messages | Annonces, giveaways, panneaux, tickets, bienvenue |
| Intégrer des liens | Embeds |
| Joindre des fichiers | Messages avec pièces jointes / images |
| Voir l'historique | Modifier / retrouver les messages et panneaux |
| Gérer les messages | Épingler le panneau de contrôle vocal |
| Gérer les salons | Créer et supprimer les salons de tickets et vocaux temporaires |
| Gérer les rôles | Configurer les accès privés (tickets, vocaux verrouillés, membres autorisés) |
| Déplacer des membres | Déplacer un membre du salon créateur vers son vocal temporaire et l'expulser |
| Se connecter / Parler | Nécessaires pour appliquer les permissions vocales |

Valeur entière des permissions : **`288484368`**.

---

## 🗂️ Structure du projet

```text
.
├── .env.example              # Modèle de configuration (à copier en .env)
├── .gitignore
├── package.json
├── README.md
├── data/                     # Créé/rempli automatiquement (config, giveaways, tickets, vocaux)
│   ├── config.json
│   ├── giveaways.json
│   ├── tickets.json
│   └── temp-voice.json
├── src/
│   ├── index.js              # Point d'entrée du bot (client, stockages, chargement)
│   ├── config.js             # Lecture et validation du .env
│   ├── deploy-commands.js    # Déploiement des commandes slash
│   ├── commands/
│   │   ├── aide.js
│   │   ├── annonce.js
│   │   ├── bienvenue.js
│   │   ├── giveaway.js
│   │   ├── ticket.js
│   │   └── voc.js
│   ├── events/
│   │   ├── channelDelete.js
│   │   ├── guildMemberAdd.js
│   │   ├── interactionCreate.js
│   │   ├── ready.js
│   │   └── voiceStateUpdate.js
│   └── lib/
│       ├── giveaways.js      # Moteur des giveaways (timers, tirages, reroll)
│       ├── store.js          # Stockage JSON persistant
│       ├── tempVoice.js      # Moteur des vocaux temporaires
│       ├── tickets.js        # Moteur des tickets
│       ├── utils.js          # Fonctions utilitaires (durées, couleurs, tirage…)
│       └── welcome.js        # Construction du message de bienvenue
└── test/                     # Tests automatisés (npm test)
```

Les fichiers de `data/` sont créés automatiquement au premier lancement et sont ignorés par Git. Fais-en une sauvegarde si tu veux conserver la configuration.

---

## 🧪 Tests

```bash
npm test
```

Les tests couvrent les utilitaires, le stockage JSON, les commandes, la validité des embeds/composants Discord et les moteurs (giveaways, tickets, vocaux temporaires) sans nécessiter de connexion à Discord.

---

## 🔒 Sécurité

- Ne partage **jamais** ton token ni ton fichier `.env`. Le `.gitignore` l'exclut de Git.
- Si ton token fuit, réinitialise-le immédiatement dans le Developer Portal (**Bot > Reset Token**) puis mets à jour `.env`.
- Le bot n'a pas besoin du **Message Content Intent** ni du **Presence Intent**.

'use strict';

const path = require('node:path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const PLACEHOLDER_TOKEN = 'colle_ton_token_ici';
const PLACEHOLDER_CLIENT_ID = 'colle_ton_application_id_ici';

/**
 * Lit les variables d'environnement utiles au bot.
 */
function getEnv() {
  return {
    token: (process.env.DISCORD_TOKEN ?? '').trim(),
    clientId: (process.env.CLIENT_ID ?? '').trim(),
    guildId: (process.env.GUILD_ID ?? '').trim() || null,
  };
}

/**
 * Vérifie que les variables obligatoires sont renseignées, sinon affiche une aide et quitte.
 *
 * @param {{ requireClientId?: boolean }} [options]
 */
function requireEnv({ requireClientId = true } = {}) {
  const env = getEnv();
  const missing = [];

  if (!env.token || env.token === PLACEHOLDER_TOKEN) missing.push('DISCORD_TOKEN');
  if (requireClientId && (!env.clientId || env.clientId === PLACEHOLDER_CLIENT_ID)) {
    missing.push('CLIENT_ID');
  }

  if (missing.length > 0) {
    console.error(
      [
        '',
        '❌ Configuration incomplète.',
        `   Variable(s) manquante(s) dans .env : ${missing.join(', ')}`,
        '   Copie le fichier .env.example en .env puis remplis les valeurs.',
        '   Consulte le README.md pour la marche à suivre pas à pas.',
        '',
      ].join('\n'),
    );
    process.exit(1);
  }

  return env;
}

module.exports = { getEnv, requireEnv };

'use strict';

const { randomInt } = require('node:crypto');

/** Limite maximale d'un setTimeout Node.js (environ 24,8 jours). */
const MAX_TIMEOUT = 2_147_483_647;

/** Couleur par défaut : blurple Discord. */
const DEFAULT_COLOR = 0x5865f2;

/**
 * Convertit une couleur hexadécimale (#RRGGBB ou RRGGBB) en entier.
 * Retourne `fallback` si la valeur est vide, `null` si elle est invalide.
 *
 * @param {string|null|undefined} input
 * @param {number} fallback
 * @returns {number|null}
 */
function parseColor(input, fallback = DEFAULT_COLOR) {
  if (input === undefined || input === null || String(input).trim() === '') return fallback;
  const value = String(input).trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return null;
  return parseInt(value, 16);
}

/**
 * Convertit un entier couleur en chaîne hexadécimale (#RRGGBB).
 *
 * @param {number} color
 * @returns {string}
 */
function colorToHex(color) {
  return `#${(Number(color) >>> 0).toString(16).padStart(6, '0').toUpperCase()}`;
}

/**
 * Tronque proprement une chaîne sans couper un emoji / caractère surrogate.
 *
 * @param {string} value
 * @param {number} maxLength
 * @returns {string}
 */
function truncate(value, maxLength) {
  const chars = Array.from(String(value ?? ''));
  if (chars.length <= maxLength) return chars.join('');
  if (maxLength <= 1) return chars.slice(0, Math.max(0, maxLength)).join('');
  return `${chars.slice(0, maxLength - 1).join('')}…`;
}

/**
 * Nettoie un nom de salon textuel (minuscules, sans accents ni caractères spéciaux).
 *
 * @param {string} value
 * @param {string} fallback
 * @returns {string}
 */
function sanitizeChannelName(value, fallback = 'ticket') {
  const cleaned = String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

/**
 * Nettoie un nom de salon vocal en conservant les majuscules, emojis et accents.
 *
 * @param {string} value
 * @param {string} fallback
 * @returns {string}
 */
function cleanVoiceChannelName(value, fallback = 'Salon vocal') {
  const cleaned = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return truncate(cleaned, 100).trim() || fallback;
}

/**
 * Applique les variables disponibles dans un modèle de nom de salon vocal.
 *
 * @param {string} template
 * @param {import('discord.js').GuildMember} member
 * @returns {string}
 */
function formatVoiceTemplate(template, member) {
  const username = member.user?.username ?? member.displayName ?? 'membre';
  const displayName = member.displayName ?? username;
  const values = {
    '{username}': username,
    '{displayname}': displayName,
    '{voc}': displayName,
    '{tag}': member.user?.tag ?? username,
  };
  let result = String(template ?? '');
  for (const [token, value] of Object.entries(values)) {
    result = result.replaceAll(token, () => value);
  }
  const fallbackName = cleanVoiceChannelName(`🔊・${displayName}`, 'Salon vocal');
  return cleanVoiceChannelName(result, fallbackName);
}

/**
 * Analyse une durée du type « 30s », « 10m », « 1h30m », « 2j ».
 * Unités acceptées : s (secondes), m (minutes), h (heures), j/d (jours).
 *
 * @param {string} input
 * @returns {number|null} durée en millisecondes, ou null si invalide
 */
function parseDuration(input) {
  const raw = String(input ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (!raw) return null;

  const unitMs = {
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    j: 86_400_000,
    d: 86_400_000,
  };

  const regex = /(\d+)(s|m|h|j|d)/g;
  let total = 0;
  let cursor = 0;
  let match;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index !== cursor) return null;
    total += Number(match[1]) * unitMs[match[2]];
    cursor = regex.lastIndex;
  }

  if (cursor !== raw.length || total <= 0 || !Number.isFinite(total)) return null;
  return total;
}

/**
 * Formate une durée en millisecondes en texte court (ex. « 1 j 2 h 30 min »).
 *
 * @param {number} ms
 * @returns {string}
 */
function formatDuration(ms) {
  let seconds = Math.max(0, Math.round(Number(ms) / 1000));
  const units = [
    ['j', 86_400],
    ['h', 3_600],
    ['min', 60],
    ['s', 1],
  ];
  const parts = [];
  for (const [label, size] of units) {
    const amount = Math.floor(seconds / size);
    if (amount > 0) {
      parts.push(`${amount} ${label}`);
      seconds -= amount * size;
    }
  }
  return parts.join(' ') || '0 s';
}

/**
 * Tire au sort `count` gagnants uniques et équitables (Fisher-Yates + crypto.randomInt).
 *
 * @param {string[]} ids
 * @param {number} count
 * @returns {string[]}
 */
function pickWinners(ids, count) {
  const pool = [...new Set(ids)];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(0, Math.min(count, pool.length)));
}

/**
 * Retourne un timestamp Discord.
 *
 * @param {number} ms
 * @param {string} style
 * @returns {string}
 */
function discordTime(ms, style = 'R') {
  return `<t:${Math.floor(ms / 1000)}:${style}>`;
}

/**
 * Construit le lien vers un message Discord.
 *
 * @param {string} guildId
 * @param {string} channelId
 * @param {string} messageId
 * @returns {string}
 */
function messageLink(guildId, channelId, messageId) {
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
}

module.exports = {
  MAX_TIMEOUT,
  DEFAULT_COLOR,
  parseColor,
  colorToHex,
  truncate,
  sanitizeChannelName,
  cleanVoiceChannelName,
  formatVoiceTemplate,
  parseDuration,
  formatDuration,
  pickWinners,
  discordTime,
  messageLink,
};

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
} = require('../src/lib/utils');

test('parseColor accepte les formats valides et rejette les invalides', () => {
  assert.equal(parseColor('#FF5733'), 0xff5733);
  assert.equal(parseColor('ff5733'), 0xff5733);
  assert.equal(parseColor('  #00ff00  '), 0x00ff00);
  assert.equal(parseColor(null, 0x123456), 0x123456);
  assert.equal(parseColor('', 0x123456), 0x123456);
  assert.equal(parseColor('rouge'), null);
  assert.equal(parseColor('#FFF'), null);
  assert.equal(parseColor('#GGGGGG'), null);
});

test('colorToHex convertit un entier en hexadécimal', () => {
  assert.equal(colorToHex(0xff5733), '#FF5733');
  assert.equal(colorToHex(0x0000ff), '#0000FF');
});

test('truncate ne coupe pas les emojis et ajoute une ellipse', () => {
  assert.equal(truncate('bonjour', 10), 'bonjour');
  assert.equal(truncate('bonjour', 5), 'bonj…');
  assert.equal(Array.from(truncate('🎉🎉🎉🎉', 3)).length, 3);
  assert.equal(truncate('🎉🎉🎉🎉', 3).endsWith('…'), true);
  assert.equal(truncate('', 5), '');
});

test('sanitizeChannelName nettoie les noms de tickets', () => {
  assert.equal(sanitizeChannelName('Élève #1 / Test'), 'eleve-1-test');
  assert.equal(sanitizeChannelName('   '), 'ticket');
  assert.equal(sanitizeChannelName('Éléonore', 'membre'), 'eleonore');
  assert.equal(sanitizeChannelName('😀😀', 'membre'), 'membre');
});

test('cleanVoiceChannelName conserve emojis et majuscules', () => {
  assert.equal(cleanVoiceChannelName('  🔊・Salon   de Léa  '), '🔊・Salon de Léa');
  assert.equal(cleanVoiceChannelName('   ', 'Fallback'), 'Fallback');
  assert.equal(cleanVoiceChannelName('a'.repeat(150)).length, 100);
});

test('formatVoiceTemplate remplace les variables disponibles', () => {
  const member = {
    displayName: 'Léa',
    user: { username: 'lea_75', tag: 'lea_75' },
  };
  assert.equal(formatVoiceTemplate('🔊・{username}', member), '🔊・lea_75');
  assert.equal(formatVoiceTemplate('{displayname} ({voc})', member), 'Léa (Léa)');
  assert.equal(formatVoiceTemplate('{tag} - {username}', member), 'lea_75 - lea_75');
  assert.equal(formatVoiceTemplate('', member), '🔊・Léa');
});

test('parseDuration analyse les durées simples et composées', () => {
  assert.equal(parseDuration('30s'), 30_000);
  assert.equal(parseDuration('10m'), 600_000);
  assert.equal(parseDuration('2h'), 7_200_000);
  assert.equal(parseDuration('1j'), 86_400_000);
  assert.equal(parseDuration('1d'), 86_400_000);
  assert.equal(parseDuration('1h30m'), 5_400_000);
  assert.equal(parseDuration('1 j 2 h 3 min'.replace('min', 'm')), (86_400 + 7_200 + 180) * 1_000);
  assert.equal(parseDuration(' 2H 15M '), (2 * 3_600 + 15 * 60) * 1_000);
});

test('parseDuration rejette les entrées invalides', () => {
  for (const value of ['', '0s', 'abc', '10', '10x', '-5m', '1h30', '1h-2m', null, undefined]) {
    assert.equal(parseDuration(value), null, `valeur : ${value}`);
  }
});

test('formatDuration formate lisiblement', () => {
  assert.equal(formatDuration(0), '0 s');
  assert.equal(formatDuration(45_000), '45 s');
  assert.equal(formatDuration(90_000), '1 min 30 s');
  assert.equal(formatDuration(3_661_000), '1 h 1 min 1 s');
  assert.equal(formatDuration(90_000_000), '1 j 1 h');
});

test('pickWinners retourne des gagnants uniques et respecte le nombre demandé', () => {
  const ids = ['a', 'b', 'c', 'a'];
  const winners = pickWinners(ids, 2);
  assert.equal(winners.length, 2);
  assert.equal(new Set(winners).size, 2);
  for (const id of winners) assert.ok(['a', 'b', 'c'].includes(id));

  assert.equal(pickWinners(['a'], 5).length, 1);
  assert.deepEqual(pickWinners([], 3), []);
  assert.deepEqual(pickWinners(['a', 'b'], 0), []);
});

test('discordTime et messageLink construisent les chaînes attendues', () => {
  assert.equal(discordTime(1_700_000_000_000), '<t:1700000000:R>');
  assert.equal(discordTime(1_700_000_000_000, 'f'), '<t:1700000000:f>');
  assert.equal(
    messageLink('1', '2', '3'),
    'https://discord.com/channels/1/2/3',
  );
});

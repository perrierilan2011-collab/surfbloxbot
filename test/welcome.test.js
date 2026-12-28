'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  formatWelcomeMessage,
  buildWelcomeEmbed,
  WELCOME_PLACEHOLDERS,
} = require('../src/lib/welcome');

function fakeMember() {
  return {
    id: '424242',
    displayName: 'Léa $&',
    user: {
      username: 'lea$&',
      displayAvatarURL: () => 'https://cdn.example/avatar.png',
    },
    guild: {
      name: 'Serveur $&',
      memberCount: 42,
    },
  };
}

test('formatWelcomeMessage remplace toutes les variables sans interpréter $&', () => {
  const template =
    '{mention}|{user}|{username}|{displayname}|{servername}|{membercount}|{inconnue}';
  const result = formatWelcomeMessage(template, fakeMember());
  assert.equal(
    result,
    '<@424242>|lea$&|lea$&|Léa $&|Serveur $&|42|{inconnue}',
  );
});

test('formatWelcomeMessage utilise le message par défaut si vide', () => {
  const result = formatWelcomeMessage('', fakeMember());
  assert.match(result, /<@424242>/);
  assert.match(result, /Serveur \$&/);
  assert.match(result, /42/);
});

test('buildWelcomeEmbed construit un embed valide et respecte la couleur', () => {
  const embed = buildWelcomeEmbed(fakeMember(), {
    message: 'Coucou {mention} sur {servername} !',
    color: '#FF5733',
  }).toJSON();

  assert.equal(embed.color, 0xff5733);
  assert.equal(embed.title, '👋 Bienvenue !');
  assert.equal(embed.description, 'Coucou <@424242> sur Serveur $& !');
  assert.equal(embed.thumbnail.url, 'https://cdn.example/avatar.png');
  assert.match(embed.footer.text, /Membre n°42/);
  assert.ok(embed.timestamp);
});

test('buildWelcomeEmbed retombe sur la couleur par défaut si elle est invalide', () => {
  const embed = buildWelcomeEmbed(fakeMember(), { message: 'Salut', color: 'nope' }).toJSON();
  assert.equal(embed.color, 0x5865f2);
});

test('les variables documentées couvrent le message par défaut', () => {
  const tokens = WELCOME_PLACEHOLDERS.map((placeholder) => placeholder.token);
  assert.ok(tokens.includes('{mention}'));
  assert.ok(tokens.includes('{servername}'));
  assert.ok(tokens.includes('{membercount}'));
});

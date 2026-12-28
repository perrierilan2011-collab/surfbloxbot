'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { GiveawayManager } = require('../src/lib/giveaways');
const { TicketManager } = require('../src/lib/tickets');
const { TempVoiceManager } = require('../src/lib/tempVoice');

function assertValidMessagePayload(payload) {
  const serialized = JSON.parse(JSON.stringify(payload));
  assert.ok(Array.isArray(serialized.embeds) && serialized.embeds.length <= 10);
  for (const embed of serialized.embeds) {
    if (embed.title) assert.ok(embed.title.length <= 256, `titre trop long : ${embed.title.length}`);
    if (embed.description) {
      assert.ok(embed.description.length <= 4096, `description trop longue : ${embed.description.length}`);
    }
    if (embed.fields) {
      assert.ok(embed.fields.length <= 25);
      for (const field of embed.fields) {
        assert.ok(field.name.length <= 256);
        assert.ok(field.value.length <= 1024, `valeur de champ trop longue : ${field.value.length}`);
      }
    }
    if (embed.footer?.text) assert.ok(embed.footer.text.length <= 2048);
  }
  const components = serialized.components ?? [];
  assert.ok(components.length <= 5);
  for (const row of components) {
    assert.ok(row.components.length >= 1 && row.components.length <= 5);
    for (const component of row.components) {
      if (component.custom_id) assert.ok(component.custom_id.length <= 100);
      if (component.label) assert.ok(component.label.length <= 80);
      if (component.placeholder) assert.ok(component.placeholder.length <= 150);
    }
  }
  return serialized;
}

test('le message de giveaway actif est valide et contient un bouton actif', () => {
  const manager = new GiveawayManager(null, null);
  const now = Date.now();
  const payload = manager.buildMessage({
    id: 'abcd1234',
    guildId: 'g1',
    channelId: 'c1',
    messageId: 'm1',
    prize: 'Nitro Classique',
    description: 'Un joli cadeau',
    winnersCount: 2,
    hostId: 'h1',
    createdAt: now,
    endsAt: now + 3_600_000,
    ended: false,
    endedAt: null,
    winners: [],
    participants: ['u1', 'u2', 'u3'],
    imageUrl: 'https://cdn.example/image.png',
  });

  const serialized = assertValidMessagePayload(payload);
  const embed = serialized.embeds[0];
  assert.equal(embed.color, 0xf1c40f);
  assert.match(embed.title, /Nitro Classique/);
  assert.doesNotMatch(embed.title, /Terminé/);
  assert.equal(embed.fields.find((field) => field.name.includes('Participants')).value, '3');
  assert.equal(embed.fields.find((field) => field.name.includes('Gagnant')).value, '2');
  assert.equal(embed.image.url, 'https://cdn.example/image.png');

  const button = serialized.components[0].components[0];
  assert.equal(button.custom_id, 'giveaway:join:abcd1234');
  assert.equal(button.label, 'Participer');
  assert.equal(button.disabled, false);
});

test('le message de giveaway terminé est désactivé et affiche les gagnants', () => {
  const manager = new GiveawayManager(null, null);
  const payload = manager.buildMessage({
    id: 'abcd1234',
    guildId: 'g1',
    channelId: 'c1',
    messageId: 'm1',
    prize: 'Nitro',
    description: null,
    winnersCount: 1,
    hostId: 'h1',
    createdAt: Date.now() - 2000,
    endsAt: Date.now() - 1000,
    ended: true,
    endedAt: Date.now(),
    winners: ['u1'],
    participants: ['u1', 'u2'],
    imageUrl: null,
  });

  const serialized = assertValidMessagePayload(payload);
  const embed = serialized.embeds[0];
  assert.equal(embed.color, 0x95a5a6);
  assert.match(embed.title, /Terminé/);
  assert.match(embed.description, /<@u1>/);
  const button = serialized.components[0].components[0];
  assert.equal(button.disabled, true);
  assert.equal(button.label, 'Giveaway terminé');
});

test('le panneau de tickets est valide', () => {
  const manager = new TicketManager(null, null, null);
  const payload = manager.buildPanel(
    { name: 'Mon Serveur' },
    { description: 'Une description' },
  );
  const serialized = assertValidMessagePayload(payload);
  assert.equal(serialized.components[0].components[0].custom_id, 'ticket:open');
  assert.equal(serialized.components[0].components[0].label, 'Ouvrir un ticket');
});

test('le panneau de contrôle vocal est valide dans tous les états', () => {
  const manager = new TempVoiceManager({ user: { id: '999999999999999999' } }, null, null);

  for (const record of [
    {
      id: '111111111111111111',
      ownerId: '222222222222222222',
      locked: false,
      limit: 0,
      allowedUserIds: [],
    },
    {
      id: '111111111111111111',
      ownerId: '222222222222222222',
      locked: true,
      limit: 12,
      allowedUserIds: Array.from({ length: 80 }, (_, index) => `33333333333333${String(index).padStart(4, '0')}`),
    },
  ]) {
    const payload = manager.buildPanel(record);
    const serialized = assertValidMessagePayload(payload);
    assert.equal(serialized.components.length, 3);
    assert.equal(serialized.components[0].components.length, 3);
    assert.equal(serialized.components[1].components[0].custom_id, `voc:allow:${record.id}`);
    assert.equal(serialized.components[2].components[0].custom_id, `voc:remove:${record.id}`);
    assert.equal(serialized.components[0].components[0].label, record.locked ? 'Déverrouiller' : 'Verrouiller');
  }
});

test('les modales de limite et de renommage sont valides', () => {
  const manager = new TempVoiceManager({ user: { id: '999999999999999999' } }, null, null);
  const record = { id: '111111111111111111', limit: 8 };

  for (const modal of [
    manager._buildLimitModal(record),
    manager._buildRenameModal({ id: record.id, name: '🔊・Salon de Léa' }),
  ]) {
    const json = modal.toJSON();
    assert.ok(json.custom_id.length <= 100);
    assert.ok(json.title.length <= 45);
    for (const row of json.components) {
      for (const input of row.components) {
        assert.ok(input.label.length <= 45);
        assert.ok(input.custom_id.length <= 100);
      }
    }
  }
});

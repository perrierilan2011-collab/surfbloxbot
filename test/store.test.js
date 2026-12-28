'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  ConfigStore,
  GiveawayStore,
  TicketStore,
  TempVoiceStore,
  DEFAULT_VOICE,
  DEFAULT_WELCOME_MESSAGE,
} = require('../src/lib/store');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'botsurblox-test-'));
}

test('ConfigStore retourne les valeurs par défaut et persiste les mises à jour', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config.json');

  const store = new ConfigStore(file);
  const defaults = store.getGuild('guild-1');
  assert.equal(defaults.welcome.channelId, null);
  assert.equal(defaults.welcome.message, DEFAULT_WELCOME_MESSAGE);
  assert.equal(defaults.tickets.categoryId, null);
  assert.equal(defaults.voice.nameTemplate, DEFAULT_VOICE.nameTemplate);

  store.updateSection('guild-1', 'welcome', { channelId: 'chan-1' });
  store.updateSection('guild-1', 'voice', { hubChannelId: 'hub-1', defaultLimit: 5 });
  store.updateSection('guild-2', 'tickets', { categoryId: 'cat-2' });

  const reloaded = new ConfigStore(file);
  const guild1 = reloaded.getGuild('guild-1');
  assert.equal(guild1.welcome.channelId, 'chan-1');
  assert.equal(guild1.welcome.message, DEFAULT_WELCOME_MESSAGE);
  assert.equal(guild1.voice.hubChannelId, 'hub-1');
  assert.equal(guild1.voice.defaultLimit, 5);
  assert.equal(guild1.tickets.categoryId, null);
  assert.equal(reloaded.getGuild('guild-2').tickets.categoryId, 'cat-2');
  assert.equal(reloaded.getGuild('guild-inconnue').welcome.channelId, null);
});

test('ConfigStore isole les mises à jour partielles', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new ConfigStore(path.join(dir, 'config.json'));
  store.updateSection('g1', 'voice', { hubChannelId: 'hub', categoryId: 'cat' });
  store.updateSection('g1', 'voice', { defaultLimit: 3 });
  const voice = store.getSection('g1', 'voice');
  assert.equal(voice.hubChannelId, 'hub');
  assert.equal(voice.categoryId, 'cat');
  assert.equal(voice.defaultLimit, 3);
  assert.throws(() => store.updateSection('g1', 'inconnue', {}), /inconnue/);
});

test('GiveawayStore gère ajout, modification, suppression et rechargement', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'giveaways.json');

  const store = new GiveawayStore(file);
  assert.deepEqual(store.all(), []);

  store.add({ id: 'abc', prize: 'Nitro', participants: [] });
  store.add({ id: 'def', prize: 'Robux', participants: ['u1'] });
  store.update('abc', { participants: ['u2'] });

  assert.equal(store.get('abc').participants[0], 'u2');
  assert.equal(store.get('inconnu'), null);
  assert.equal(store.update('inconnu', { x: 1 }), null);
  assert.equal(store.remove('def'), true);
  assert.equal(store.remove('def'), false);

  const reloaded = new GiveawayStore(file);
  assert.equal(reloaded.all().length, 1);
  assert.equal(reloaded.get('abc').prize, 'Nitro');
});

test('TicketStore et TempVoiceStore persistent leurs enregistrements', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const ticketsFile = path.join(dir, 'tickets.json');
  const tickets = new TicketStore(ticketsFile);
  tickets.add({ id: 'chan-1', guildId: 'g1', ownerId: 'u1' });
  assert.equal(new TicketStore(ticketsFile).get('chan-1').ownerId, 'u1');
  new TicketStore(ticketsFile).remove('chan-1');
  assert.equal(new TicketStore(ticketsFile).get('chan-1'), null);

  const voiceFile = path.join(dir, 'temp-voice.json');
  const voice = new TempVoiceStore(voiceFile);
  voice.add({ id: 'voc-1', guildId: 'g2', ownerId: 'u2', allowedUserIds: [] });
  assert.equal(new TempVoiceStore(voiceFile).all().length, 1);
});

test('un fichier JSON corrompu est sauvegardé puis réinitialisé', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, '{ pas du json', 'utf8');

  const originalError = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const store = new ConfigStore(file);
    assert.deepEqual(store.getGuild('g1').voice, {
      hubChannelId: null,
      categoryId: null,
      nameTemplate: '🔊・{username}',
      defaultLimit: 0,
    });
  } finally {
    console.error = originalError;
  }

  const backups = fs.readdirSync(dir).filter((name) => name.includes('.corrupt-'));
  assert.equal(backups.length, 1);
  assert.match(logs.join('\n'), /corrompu/);
});

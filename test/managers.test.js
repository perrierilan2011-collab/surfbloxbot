'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { ChannelType, OverwriteType, PermissionFlagsBits, MessageFlags } = require('discord.js');

const { GiveawayManager } = require('../src/lib/giveaways');
const { TicketManager } = require('../src/lib/tickets');
const { TempVoiceManager } = require('../src/lib/tempVoice');

class MemoryStore {
  constructor() {
    this.map = new Map();
  }
  all() {
    return [...this.map.values()];
  }
  get(id) {
    return this.map.get(id) ?? null;
  }
  add(record) {
    this.map.set(record.id, record);
    return record;
  }
  update(id, patch) {
    const record = this.get(id);
    if (!record) return null;
    Object.assign(record, patch);
    return record;
  }
  remove(id) {
    return this.map.delete(id);
  }
}

function makeMember(id, { bot = false, tag = `${id}#0001` } = {}) {
  return {
    id,
    user: { bot, tag, username: id },
    displayName: id,
    roles: { cache: new Map(), has: () => false },
    permissions: { has: () => false },
  };
}

function makeBaseInteraction(overrides = {}) {
  const state = {
    deferred: false,
    replied: false,
    replies: [],
    followUps: [],
    edits: [],
    updates: [],
  };
  const interaction = {
    id: 'interaction-1',
    guildId: 'guild-1',
    channelId: 'chan-1',
    user: { id: 'user-1', username: 'user', tag: 'user#0001' },
    isButton: () => false,
    isUserSelectMenu: () => false,
    isModalSubmit: () => false,
    isRepliable: () => true,
    deferUpdate: async () => {
      state.deferred = true;
    },
    deferReply: async () => {
      state.deferred = true;
    },
    reply: async (payload) => {
      state.replied = true;
      state.replies.push(payload);
      return payload;
    },
    editReply: async (payload) => {
      state.replied = true;
      state.edits.push(payload);
      return payload;
    },
    followUp: async (payload) => {
      state.followUps.push(payload);
      return payload;
    },
    update: async (payload) => {
      state.replied = true;
      state.updates.push(payload);
      return payload;
    },
    ...overrides,
  };
  return { interaction, state };
}

// ---------------------------------------------------------------------------
// Giveaways
// ---------------------------------------------------------------------------

function makeGiveawayHarness() {
  // u2 est volontairement absent : il a quitté le serveur.
  const members = new Map([
    ['u1', makeMember('u1')],
    ['u3', makeMember('u3')],
    ['u4', makeMember('u4')],
  ]);
  const guild = {
    id: 'guild-1',
    members: {
      cache: members,
      fetch: async (id) => {
        const member = members.get(id);
        if (!member) throw new Error('Unknown Member');
        return member;
      },
    },
  };

  const messages = new Map();
  let messageCounter = 0;
  const announcements = [];

  async function send(payload) {
    messageCounter += 1;
    const message = {
      id: `msg-${messageCounter}`,
      payload,
      edits: [],
      edit: async (next) => {
        message.payload = next;
        message.edits.push(next);
        return message;
      },
    };
    messages.set(message.id, message);
    return message;
  }

  const channel = {
    id: 'chan-1',
    isTextBased: () => true,
    messages: {
      fetch: async (id) => {
        const message = messages.get(id);
        if (!message) throw new Error('Unknown Message');
        return message;
      },
    },
    send: async (payload) => {
      announcements.push(payload);
      return send(payload);
    },
  };

  const client = {
    guilds: { fetch: async (id) => (id === 'guild-1' ? guild : null) },
    channels: { fetch: async (id) => (id === 'chan-1' ? channel : null) },
  };

  const store = new MemoryStore();
  const manager = new GiveawayManager(client, store);
  return { manager, store, guild, channel, messages, announcements, members };
}

test('giveaway : création, fin, annonce des gagnants et exclusion des membres partis', async () => {
  const { manager, store, guild, channel, messages, announcements } = makeGiveawayHarness();

  const record = await manager.create({
    guild,
    channel,
    hostId: 'host',
    prize: 'Nitro',
    description: 'Bonne chance',
    winnersCount: 2,
    durationMs: 60_000,
    imageUrl: null,
  });

  assert.equal(store.all().length, 1);
  assert.ok(record.messageId);
  assert.ok(manager.timers.has(record.id));

  // u2 a quitté le serveur, u5 n'existe pas.
  store.update(record.id, { participants: ['u1', 'u2', 'u3', 'u4', 'u5'] });

  const finished = await manager.end(record.id);
  assert.equal(finished.ended, true);
  assert.equal(finished.winners.length, 2);
  assert.equal(new Set(finished.winners).size, 2);
  for (const winner of finished.winners) {
    assert.ok(['u1', 'u3', 'u4'].includes(winner), `gagnant inattendu : ${winner}`);
  }

  const edited = messages.get(record.messageId).payload;
  assert.equal(edited.components[0].components[0].data.disabled, true);

  const last = announcements.at(-1);
  assert.match(last.content, /Félicitations/);
  for (const winner of finished.winners) assert.match(last.content, new RegExp(winner));
  assert.deepEqual(last.allowedMentions.users, finished.winners);

  // Il ne reste qu'un seul candidat n'ayant jamais gagné : le reroll le tire puis échoue ensuite.
  const initialWinners = [...finished.winners];
  const rerolled = await manager.reroll(record.id, 5);
  assert.equal(rerolled.winners.length, 1);
  assert.ok(!initialWinners.includes(rerolled.winners[0]));
  await assert.rejects(() => manager.reroll(record.id, 5), /Aucun participant éligible/);

  manager.shutdown();
});

test('giveaway : reroll exclut les gagnants précédents', async () => {
  const { manager, store, guild, channel, announcements } = makeGiveawayHarness();
  const record = await manager.create({
    guild,
    channel,
    hostId: 'host',
    prize: 'Robux',
    description: null,
    winnersCount: 1,
    durationMs: 60_000,
    imageUrl: null,
  });

  store.update(record.id, { participants: ['u1', 'u3'] });
  const finished = await manager.end(record.id);
  const firstWinner = finished.winners[0];
  const expectedReroll = firstWinner === 'u1' ? 'u3' : 'u1';

  const rerolled = await manager.reroll(record.id, 1);
  assert.deepEqual(rerolled.winners, [expectedReroll]);
  assert.equal(rerolled.rerollCount, 1);
  assert.match(announcements.at(-1).content, /Reroll/);

  await assert.rejects(() => manager.reroll(record.id, 1), /Aucun participant éligible/);
  manager.shutdown();
});

test('giveaway : le bouton Participer ajoute puis retire un participant', async () => {
  const { manager, store, guild, channel } = makeGiveawayHarness();
  const record = await manager.create({
    guild,
    channel,
    hostId: 'host',
    prize: 'Nitro',
    description: null,
    winnersCount: 1,
    durationMs: 60_000,
    imageUrl: null,
  });

  let payloadCount = 0;
  const message = {
    edit: async (payload) => {
      payloadCount += 1;
      message.payload = payload;
      return message;
    },
  };

  const { interaction: first, state: firstState } = makeBaseInteraction({
    isButton: () => true,
    customId: `giveaway:join:${record.id}`,
    guildId: 'guild-1',
    user: { id: 'u4' },
    message,
  });
  await manager.handleInteraction(first);
  assert.equal(firstState.deferred, true);
  assert.deepEqual(store.get(record.id).participants, ['u4']);
  assert.match(firstState.edits[0].content, /Tu participes/);
  assert.equal(payloadCount, 1);

  const { interaction: second, state: secondState } = makeBaseInteraction({
    isButton: () => true,
    customId: `giveaway:join:${record.id}`,
    guildId: 'guild-1',
    user: { id: 'u4' },
    message,
  });
  await manager.handleInteraction(second);
  assert.deepEqual(store.get(record.id).participants, []);
  assert.match(secondState.edits[0].content, /ne participes plus/);
  assert.equal(payloadCount, 2);

  manager.shutdown();
});

test('giveaway : le bouton refuse un giveaway terminé', async () => {
  const { manager, store, guild, channel } = makeGiveawayHarness();
  const record = await manager.create({
    guild,
    channel,
    hostId: 'host',
    prize: 'Nitro',
    description: null,
    winnersCount: 1,
    durationMs: 60_000,
    imageUrl: null,
  });
  await manager.end(record.id);

  const { interaction, state } = makeBaseInteraction({
    isButton: () => true,
    customId: `giveaway:join:${record.id}`,
    guildId: 'guild-1',
    user: { id: 'u4' },
  });
  await manager.handleInteraction(interaction);
  assert.equal(state.deferred, false);
  assert.match(state.replies[0].content, /terminé/);
  assert.equal(state.replies[0].flags, MessageFlags.Ephemeral);
  assert.deepEqual(store.get(record.id).participants, []);
  manager.shutdown();
});

test('giveaway : autocomplétion et recherche par id ou id de message', async () => {
  const { manager, guild, channel } = makeGiveawayHarness();
  const active = await manager.create({
    guild,
    channel,
    hostId: 'host',
    prize: 'Nitro',
    description: null,
    winnersCount: 1,
    durationMs: 60_000,
    imageUrl: null,
  });
  const active2 = await manager.create({
    guild,
    channel,
    hostId: 'host',
    prize: 'Robux',
    description: null,
    winnersCount: 1,
    durationMs: 60_000,
    imageUrl: null,
  });
  await manager.end(active2.id);

  assert.equal(manager.findInGuild('guild-1', active.id).id, active.id);
  assert.equal(manager.findInGuild('guild-1', active.messageId).id, active.id);
  assert.equal(manager.findInGuild('guild-1', 'inconnu'), null);
  assert.equal(manager.findInGuild('autre-serveur', active.id), null);

  const responses = [];
  const { interaction } = makeBaseInteraction({
    options: {
      getSubcommand: () => 'terminer',
      getFocused: () => ({ value: 'nit' }),
    },
    respond: async (choices) => {
      responses.push(choices);
    },
  });
  await manager.handleAutocomplete(interaction);
  assert.deepEqual(
    responses[0].map((choice) => choice.value),
    [active.id],
  );
  manager.shutdown();
});

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

test('tickets : ouverture d’un salon privé, refus de doublon, fermeture', async () => {
  const store = new MemoryStore();
  const config = {
    getGuild: () => ({
      tickets: {
        panelChannelId: 'panel',
        panelMessageId: 'panel-msg',
        categoryId: 'cat-1',
        supportRoleId: 'role-support',
        description: null,
      },
    }),
  };

  const supportRole = { id: 'role-support', name: 'Support', position: 1 };
  let createdOptions = null;
  let deletedReason = null;
  let welcomePayload = null;

  const ticketChannel = {
    id: 'ticket-1',
    type: ChannelType.GuildText,
    parentId: 'cat-1',
    send: async (payload) => {
      welcomePayload = payload;
      return { id: 'welcome-msg' };
    },
    delete: async (reason) => {
      deletedReason = reason;
    },
    permissionOverwrites: {
      edit: async () => {},
      delete: async () => {},
    },
  };

  const category = {
    id: 'cat-1',
    type: ChannelType.GuildCategory,
    permissionsFor: () => ({ has: () => true }),
  };

  const membersMap = new Map([
    ['user-1', makeMember('user-1')],
    ['helper', makeMember('helper')],
  ]);
  const botMember = {
    id: 'bot-1',
    permissions: { has: () => true },
    roles: { highest: { position: 5 } },
  };

  const guild = {
    id: 'guild-1',
    name: 'Serveur Test',
    roles: {
      everyone: { id: 'everyone' },
      cache: new Map([['role-support', supportRole]]),
    },
    members: {
      me: botMember,
      cache: membersMap,
      fetch: async (id) => {
        const member = membersMap.get(id);
        if (!member) throw new Error('Unknown Member');
        return member;
      },
      fetchMe: async () => botMember,
    },
    channels: {
      cache: new Map([
        ['cat-1', category],
        ['ticket-1', ticketChannel],
      ]),
      fetch: async (id) => guild.channels.cache.get(id) ?? null,
      create: async (options) => {
        createdOptions = options;
        return ticketChannel;
      },
    },
  };

  const client = { user: { id: 'bot-1' } };
  const manager = new TicketManager(client, store, config);

  const { interaction, state } = makeBaseInteraction({
    guild,
    guildId: 'guild-1',
    user: { id: 'user-1', username: 'Alice', tag: 'alice' },
    async deferReply() {
      state.deferred = true;
    },
  });
  // Le deferReply du harness ne met pas à jour la closure : on le remplace explicitement.
  interaction.deferReply = async () => {
    state.deferred = true;
  };

  await manager.openTicket(interaction);

  assert.equal(createdOptions.name, 'ticket-alice');
  assert.equal(createdOptions.type, ChannelType.GuildText);
  assert.equal(createdOptions.parent, 'cat-1');

  const everyoneOverwrite = createdOptions.permissionOverwrites.find((entry) => entry.id === 'everyone');
  assert.deepEqual(everyoneOverwrite.deny, [PermissionFlagsBits.ViewChannel]);
  const ownerOverwrite = createdOptions.permissionOverwrites.find((entry) => entry.id === 'user-1');
  assert.ok(ownerOverwrite.allow.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(ownerOverwrite.allow.includes(PermissionFlagsBits.SendMessages));
  const supportOverwrite = createdOptions.permissionOverwrites.find(
    (entry) => entry.id === 'role-support',
  );
  assert.ok(supportOverwrite.allow.includes(PermissionFlagsBits.ViewChannel));

  const ticket = store.get('ticket-1');
  assert.equal(ticket.ownerId, 'user-1');
  assert.equal(ticket.supportRoleId, 'role-support');

  const closeButton = welcomePayload.components[0].components[0].data;
  assert.equal(closeButton.custom_id, 'ticket:close:ticket-1');
  assert.match(welcomePayload.content, /<@user-1>/);
  assert.match(welcomePayload.content, /<@&role-support>/);
  assert.match(state.edits.at(-1).content, /<#ticket-1>/);

  // Deuxième clic : le ticket existant est détecté avant tout defer.
  const { interaction: duplicate, state: duplicateState } = makeBaseInteraction({
    guild,
    guildId: 'guild-1',
    user: { id: 'user-1', username: 'Alice', tag: 'alice' },
  });
  await manager.openTicket(duplicate);
  assert.equal(duplicateState.deferred, false);
  assert.match(duplicateState.replies[0].content, /déjà un ticket ouvert/);

  // Un simple membre ne peut pas demander la fermeture.
  const { interaction: denied, state: deniedState } = makeBaseInteraction({
    isButton: () => true,
    customId: 'ticket:close:ticket-1',
    guild,
    guildId: 'guild-1',
    channelId: 'ticket-1',
    user: { id: 'helper', username: 'helper', tag: 'helper' },
  });
  ticketChannel.permissionOverwrites.edit = async () => {};
  await manager.handleInteraction(denied);
  assert.match(deniedState.replies[0].content, /Seul le propriétaire/);

  // Le propriétaire demande la fermeture puis confirme.
  const { interaction: ask, state: askState } = makeBaseInteraction({
    isButton: () => true,
    customId: 'ticket:close:ticket-1',
    guild,
    guildId: 'guild-1',
    channelId: 'ticket-1',
    user: { id: 'user-1', username: 'Alice', tag: 'alice' },
  });
  await manager.handleInteraction(ask);
  assert.equal(askState.replies[0].components[0].components[0].data.custom_id, 'ticket:close_confirm:ticket-1');
  assert.equal(askState.replies[0].components[0].components[1].data.custom_id, 'ticket:close_cancel');

  const { interaction: confirm, state: confirmState } = makeBaseInteraction({
    isButton: () => true,
    customId: 'ticket:close_confirm:ticket-1',
    guild,
    guildId: 'guild-1',
    channelId: 'ticket-1',
    user: { id: 'user-1', username: 'Alice', tag: 'alice' },
    channel: ticketChannel,
  });
  await manager.handleInteraction(confirm);
  assert.equal(confirmState.deferred, true);
  assert.match(deletedReason, /Ticket fermé par/);
  assert.equal(store.get('ticket-1'), null);
});

// ---------------------------------------------------------------------------
// Salons vocaux temporaires
// ---------------------------------------------------------------------------

function makeVoiceHarness() {
  const config = {
    voice: {
      hubChannelId: 'hub-1',
      categoryId: null,
      nameTemplate: '🔊・{username}',
      defaultLimit: 5,
    },
    getSection() {
      return this.voice;
    },
  };

  const created = [];
  let panelPayload = null;

  const voiceChannel = {
    id: 'voc-1',
    type: ChannelType.GuildVoice,
    name: '🔊・alice',
    members: new Map(),
    permissionOverwrites: {
      edits: [],
      deleted: [],
      edit: async (id, options, overwriteOptions) => {
        voiceChannel.permissionOverwrites.edits.push({ id, options, overwriteOptions });
      },
      delete: async (id) => {
        voiceChannel.permissionOverwrites.deleted.push(id);
      },
    },
    messages: {
      fetch: async () => ({
        edit: async (payload) => {
          panelPayload = payload;
        },
      }),
    },
    send: async (payload) => {
      panelPayload = payload;
      return {
        id: 'panel-msg',
        pin: async () => {},
      };
    },
    delete: async () => {
      voiceChannel.deleted = true;
    },
  };

  const guild = {
    id: 'guild-1',
    name: 'Serveur Test',
    roles: { everyone: { id: 'everyone' } },
    members: {
      me: { id: 'bot-1', permissions: { has: () => true } },
      fetch: async () => null,
    },
    channels: {
      cache: new Map([['voc-1', voiceChannel]]),
      fetch: async (id) => guild.channels.cache.get(id) ?? null,
      create: async (options) => {
        created.push(options);
        return voiceChannel;
      },
    },
  };

  voiceChannel.guild = guild;

  const store = new MemoryStore();
  const manager = new TempVoiceManager({ user: { id: 'bot-1' } }, store, config);
  return { manager, store, guild, voiceChannel, created, config, getPanel: () => panelPayload };
}

test('voc : verrouiller puis déverrouiller met à jour les permissions et le panneau', async () => {
  const { manager, store, guild, voiceChannel } = makeVoiceHarness();
  const record = {
    id: 'voc-1',
    channelId: 'voc-1',
    guildId: 'guild-1',
    ownerId: 'owner-1',
    panelMessageId: 'panel-msg',
    locked: false,
    allowedUserIds: ['friend-1'],
    limit: 0,
  };
  store.add(record);
  guild.channels.cache.set('voc-1', voiceChannel);

  const { interaction, state } = makeBaseInteraction({
    isButton: () => true,
    customId: 'voc:lock:voc-1',
    guild,
    guildId: 'guild-1',
    user: { id: 'owner-1' },
  });
  await manager.handleInteraction(interaction);

  assert.equal(store.get('voc-1').locked, true);
  assert.equal(state.deferred, true);
  assert.match(JSON.stringify(state.edits[0]), /Déverrouiller/);
  const everyoneEdit = voiceChannel.permissionOverwrites.edits.find((entry) => entry.id === 'everyone');
  assert.equal(everyoneEdit.options.Connect, false);
  assert.equal(everyoneEdit.overwriteOptions.type, OverwriteType.Role);
  const friendEdit = voiceChannel.permissionOverwrites.edits.find((entry) => entry.id === 'friend-1');
  assert.equal(friendEdit.options.Connect, true);
  assert.equal(friendEdit.overwriteOptions.type, OverwriteType.Member);

  const { interaction: unlock, state: unlockState } = makeBaseInteraction({
    isButton: () => true,
    customId: 'voc:lock:voc-1',
    guild,
    guildId: 'guild-1',
    user: { id: 'owner-1' },
  });
  voiceChannel.permissionOverwrites.edits.length = 0;
  await manager.handleInteraction(unlock);
  assert.equal(store.get('voc-1').locked, false);
  assert.match(JSON.stringify(unlockState.edits[0]), /Verrouiller/);
  const everyoneEditAfter = voiceChannel.permissionOverwrites.edits.find((entry) => entry.id === 'everyone');
  assert.equal(everyoneEditAfter.options.Connect, true);
  assert.equal(unlockState.edits[0].components.length, 3);
});

test('voc : un membre non propriétaire ne peut pas contrôler le salon', async () => {
  const { manager, store, guild, voiceChannel } = makeVoiceHarness();
  store.add({
    id: 'voc-1',
    channelId: 'voc-1',
    guildId: 'guild-1',
    ownerId: 'owner-1',
    locked: false,
    allowedUserIds: [],
    limit: 0,
  });
  guild.channels.cache.set('voc-1', voiceChannel);

  const { interaction, state } = makeBaseInteraction({
    isButton: () => true,
    customId: 'voc:lock:voc-1',
    guild,
    guildId: 'guild-1',
    user: { id: 'intrus' },
    memberPermissions: { has: () => false },
  });
  await manager.handleInteraction(interaction);

  assert.equal(state.deferred, false);
  assert.match(state.replies[0].content, /Seul le propriétaire/);
  assert.equal(store.get('voc-1').locked, false);
  assert.equal(voiceChannel.permissionOverwrites.edits.length, 0);
});

test('voc : autoriser puis retirer/expulser un membre', async () => {
  const { manager, store, guild, voiceChannel } = makeVoiceHarness();
  store.add({
    id: 'voc-1',
    channelId: 'voc-1',
    guildId: 'guild-1',
    ownerId: 'owner-1',
    panelMessageId: 'panel-msg',
    locked: true,
    allowedUserIds: [],
    limit: 0,
  });
  guild.channels.cache.set('voc-1', voiceChannel);

  let disconnected = false;
  const friend = {
    id: 'friend-1',
    voice: {
      channelId: 'voc-1',
      disconnect: async () => {
        disconnected = true;
      },
    },
  };
  voiceChannel.members.set('friend-1', friend);
  guild.members.fetch = async (id) => (id === 'friend-1' ? friend : null);

  const { interaction: allow, state: allowState } = makeBaseInteraction({
    isUserSelectMenu: () => true,
    customId: 'voc:allow:voc-1',
    values: ['friend-1'],
    guild,
    guildId: 'guild-1',
    user: { id: 'owner-1' },
  });
  await manager.handleInteraction(allow);

  assert.deepEqual(store.get('voc-1').allowedUserIds, ['friend-1']);
  assert.equal(allowState.deferred, true);
  assert.match(allowState.followUps[0].content, /peut maintenant rejoindre/);
  assert.ok(allowState.edits[0].embeds[0].data.fields.some((field) => field.name.includes('autorisés') && field.value.includes('<@friend-1>')));

  const { interaction: remove, state: removeState } = makeBaseInteraction({
    isUserSelectMenu: () => true,
    customId: 'voc:remove:voc-1',
    values: ['friend-1'],
    guild,
    guildId: 'guild-1',
    user: { id: 'owner-1' },
  });
  await manager.handleInteraction(remove);

  assert.deepEqual(store.get('voc-1').allowedUserIds, []);
  assert.deepEqual(voiceChannel.permissionOverwrites.deleted, ['friend-1']);
  assert.equal(disconnected, true);
  assert.match(removeState.followUps[0].content, /expulsé du salon et retiré/);
  assert.ok(!removeState.edits[0].embeds[0].data.fields.some((field) => field.name.includes('autorisés') && field.value.includes('<@friend-1>')));
});

test('voc : la modale de limite valide la saisie et met à jour le salon', async () => {
  const { manager, store, guild, voiceChannel } = makeVoiceHarness();
  store.add({
    id: 'voc-1',
    channelId: 'voc-1',
    guildId: 'guild-1',
    ownerId: 'owner-1',
    panelMessageId: 'panel-msg',
    locked: false,
    allowedUserIds: [],
    limit: 0,
  });
  guild.channels.cache.set('voc-1', voiceChannel);

  let appliedLimit = null;
  voiceChannel.setUserLimit = async (limit) => {
    appliedLimit = limit;
  };

  const makeModal = (value) =>
    makeBaseInteraction({
      isModalSubmit: () => true,
      customId: 'voc:limit_modal:voc-1',
      guild,
      guildId: 'guild-1',
      user: { id: 'owner-1' },
      fields: { getTextInputValue: () => value },
    });

  const invalid = makeModal('150');
  await manager.handleInteraction(invalid.interaction);
  assert.equal(appliedLimit, null);
  assert.match(invalid.state.edits[0].content, /entre \*\*0\*\* et \*\*99\*\*/);

  const valid = makeModal('12');
  await manager.handleInteraction(valid.interaction);
  assert.equal(appliedLimit, 12);
  assert.equal(store.get('voc-1').limit, 12);
  assert.match(valid.state.edits[0].content, /12 membres/);
});

test('voc : rejoindre le salon créateur crée le salon, déplace le membre et envoie le panneau', async () => {
  const { manager, store, guild, voiceChannel, created, getPanel } = makeVoiceHarness();

  const hub = {
    id: 'hub-1',
    type: ChannelType.GuildVoice,
    parentId: null,
    guild,
  };
  guild.channels.cache.set('hub-1', hub);

  const member = {
    id: 'owner-1',
    user: { bot: false, username: 'alice', tag: 'alice' },
    displayName: 'Alice',
    guild,
    voice: {
      channelId: 'hub-1',
      setChannel: async (channel) => {
        member.voice.channelId = channel.id;
      },
    },
  };

  await manager.handleVoiceStateUpdate(
    { member, guild, channelId: null },
    { member, guild, channelId: 'hub-1' },
  );

  assert.equal(created.length, 1);
  assert.equal(created[0].name, '🔊・alice');
  assert.equal(created[0].type, ChannelType.GuildVoice);
  assert.equal(created[0].userLimit, 5);
  assert.equal(member.voice.channelId, 'voc-1');

  const record = store.get('voc-1');
  assert.ok(record);
  assert.equal(record.ownerId, 'owner-1');
  assert.equal(record.panelMessageId, 'panel-msg');
  assert.equal(record.locked, false);
  assert.equal(record.limit, 5);
  assert.ok(getPanel());

  // Le salon vide est supprimé et l'enregistrement nettoyé.
  voiceChannel.members.clear();
  await manager._deleteIfEmpty(guild, 'voc-1');
  assert.equal(voiceChannel.deleted, true);
  assert.equal(store.get('voc-1'), null);
  manager.shutdown();
});

test('voc : quitter un salon temporaire pour le hub nettoie l’ancien salon vide', async () => {
  const { manager, store, guild, voiceChannel } = makeVoiceHarness();
  const hub = {
    id: 'hub-1',
    type: ChannelType.GuildVoice,
    parentId: null,
    guild,
  };
  const oldChannel = {
    id: 'voc-old',
    type: ChannelType.GuildVoice,
    name: 'ancien salon',
    members: new Map(),
    guild,
    deleted: false,
    delete: async () => {
      oldChannel.deleted = true;
    },
  };
  guild.channels.cache.set('hub-1', hub);
  guild.channels.cache.set('voc-old', oldChannel);
  store.add({
    id: 'voc-old',
    channelId: 'voc-old',
    guildId: 'guild-1',
    ownerId: 'ancien-proprietaire',
    panelMessageId: null,
    locked: false,
    allowedUserIds: [],
    limit: 0,
  });

  const guest = {
    id: 'guest-1',
    user: { bot: false, username: 'guest', tag: 'guest' },
    displayName: 'Guest',
    guild,
    voice: {
      channelId: 'voc-old',
      setChannel: async (channel) => {
        guest.voice.channelId = channel.id;
      },
    },
  };

  // Au moment de l'événement, l'état vocal en direct du membre est déjà le hub.
  guest.voice.channelId = 'hub-1';
  await manager.handleVoiceStateUpdate(
    { member: guest, guild, channelId: 'voc-old' },
    { member: guest, guild, channelId: 'hub-1' },
  );

  // Un nouveau salon a été créé pour l'invité…
  assert.equal(store.get('voc-1').ownerId, 'guest-1');
  assert.equal(guest.voice.channelId, voiceChannel.id);
  // …et l'ancien salon, désormais vide, est bien programmé pour suppression.
  assert.equal(manager.emptyTimers.has('voc-old'), true);

  await delay(850);
  assert.equal(oldChannel.deleted, true);
  assert.equal(store.get('voc-old'), null);
  manager.shutdown();
});

test('voc : un salon encore occupé n’est pas supprimé', async () => {
  const { manager, store, guild, voiceChannel } = makeVoiceHarness();
  store.add({
    id: 'voc-1',
    channelId: 'voc-1',
    guildId: 'guild-1',
    ownerId: 'owner-1',
    panelMessageId: 'panel-msg',
    locked: false,
    allowedUserIds: [],
    limit: 0,
  });
  voiceChannel.members.set('owner-1', makeMember('owner-1'));

  await manager._deleteIfEmpty(guild, 'voc-1');
  assert.ok(store.get('voc-1'));
  assert.notEqual(voiceChannel.deleted, true);
});

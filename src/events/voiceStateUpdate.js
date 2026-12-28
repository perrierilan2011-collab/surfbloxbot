'use strict';

const { Events } = require('discord.js');

module.exports = {
  name: Events.VoiceStateUpdate,
  async execute(oldState, newState) {
    const client = newState.client ?? oldState.client;
    await client.tempVoice.handleVoiceStateUpdate(oldState, newState);
  },
};

'use strict';

const { Events } = require('discord.js');

module.exports = {
  name: Events.ChannelDelete,
  async execute(channel) {
    const client = channel.client;
    client.tickets.handleChannelDelete(channel);
    client.tempVoice.handleChannelDelete(channel);
  },
};

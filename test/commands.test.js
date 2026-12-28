'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const commandsDir = path.join(__dirname, '..', 'src', 'commands');
const commands = fs
  .readdirSync(commandsDir)
  .filter((file) => file.endsWith('.js'))
  .map((file) => require(path.join(commandsDir, file)));

test('toutes les commandes sont valides et uniques', () => {
  const names = new Set();
  for (const command of commands) {
    assert.equal(typeof command.execute, 'function');
    const json = command.data.toJSON();
    assert.equal(typeof json.name, 'string');
    assert.ok(json.name.length >= 1 && json.name.length <= 32);
    assert.ok(json.description.length >= 1 && json.description.length <= 100);
    assert.equal(names.has(json.name), false, `commande dupliquée : ${json.name}`);
    names.add(json.name);
  }

  assert.deepEqual([...names].sort(), ['aide', 'annonce', 'bienvenue', 'giveaway', 'ticket', 'voc']);
});

test('les sous-commandes du giveaway exposent bien l’autocomplétion', () => {
  const giveaway = commands.find((command) => command.data.name === 'giveaway');
  const json = giveaway.data.toJSON();
  const terminer = json.options.find((option) => option.name === 'terminer');
  const option = terminer.options.find((entry) => entry.name === 'giveaway');
  assert.equal(option.autocomplete, true);
  assert.equal(option.required, true);
  assert.equal(typeof giveaway.autocomplete, 'function');
});

test('les options requises précèdent les options optionnelles', () => {
  function checkOptions(options = [], pathLabel = '') {
    let sawOptional = false;
    for (const option of options) {
      if (option.required) {
        assert.equal(sawOptional, false, `option requise après une option optionnelle dans ${pathLabel}`);
      } else {
        sawOptional = true;
      }
      if (option.options) checkOptions(option.options, `${pathLabel}/${option.name}`);
    }
  }
  for (const command of commands) {
    const json = command.data.toJSON();
    checkOptions(json.options, json.name);
  }
});

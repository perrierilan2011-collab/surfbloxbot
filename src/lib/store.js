'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_WELCOME_MESSAGE =
  'Bienvenue {mention} sur **{servername}** ! Nous sommes maintenant **{membercount}** membres. 🎉';

const DEFAULT_WELCOME = Object.freeze({
  channelId: null,
  message: DEFAULT_WELCOME_MESSAGE,
  color: '#5865F2',
});

const DEFAULT_TICKETS = Object.freeze({
  panelChannelId: null,
  panelMessageId: null,
  categoryId: null,
  supportRoleId: null,
  description: null,
});

const DEFAULT_VOICE = Object.freeze({
  hubChannelId: null,
  categoryId: null,
  nameTemplate: '🔊・{username}',
  defaultLimit: 0,
});

/**
 * Petit stockage JSON persistant et tolérant aux erreurs.
 */
class JsonFile {
  /**
   * @param {string} filePath
   * @param {object} defaults
   */
  constructor(filePath, defaults) {
    this.filePath = filePath;
    this.defaults = defaults;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.data = this._load();
  }

  _load() {
    let raw;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error(`[store] Lecture impossible de ${this.filePath} :`, error.message);
      }
      const initial = structuredClone(this.defaults);
      this.data = initial;
      this.save();
      return initial;
    }

    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('objet JSON attendu');
      }
      return parsed;
    } catch (error) {
      const backupPath = `${this.filePath}.corrupt-${Date.now()}.bak`;
      try {
        fs.copyFileSync(this.filePath, backupPath);
      } catch {
        // On ignore : le fichier principal sera simplement recréé.
      }
      console.error(
        `[store] Fichier corrompu (${this.filePath}) : ${error.message}. Sauvegarde : ${backupPath}`,
      );
      const initial = structuredClone(this.defaults);
      this.data = initial;
      this.save();
      return initial;
    }
  }

  save() {
    const json = JSON.stringify(this.data, null, 2);
    const tempPath = `${this.filePath}.tmp`;
    try {
      fs.writeFileSync(tempPath, json, 'utf8');
      fs.renameSync(tempPath, this.filePath);
    } catch (error) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // Rien à nettoyer.
      }
      // Certains antivirus / systèmes de fichiers bloquent le rename : écriture directe en secours.
      fs.writeFileSync(this.filePath, json, 'utf8');
    }
  }
}

/**
 * Configuration par serveur : bienvenue, tickets, vocaux temporaires.
 */
class ConfigStore extends JsonFile {
  constructor(filePath) {
    super(filePath, { guilds: {} });
    if (!this.data.guilds || typeof this.data.guilds !== 'object' || Array.isArray(this.data.guilds)) {
      this.data.guilds = {};
      this.save();
    }
  }

  /**
   * @param {string} guildId
   */
  getGuild(guildId) {
    const stored = this.data.guilds[guildId] ?? {};
    return {
      welcome: { ...DEFAULT_WELCOME, ...(stored.welcome ?? {}) },
      tickets: { ...DEFAULT_TICKETS, ...(stored.tickets ?? {}) },
      voice: { ...DEFAULT_VOICE, ...(stored.voice ?? {}) },
    };
  }

  /**
   * @param {string} guildId
   * @param {'welcome'|'tickets'|'voice'} section
   */
  getSection(guildId, section) {
    return this.getGuild(guildId)[section];
  }

  /**
   * Fusionne partiellement une section de configuration.
   *
   * @param {string} guildId
   * @param {'welcome'|'tickets'|'voice'} section
   * @param {object} patch
   */
  updateSection(guildId, section, patch) {
    const current = this.getGuild(guildId);
    if (!(section in current)) throw new Error(`Section de configuration inconnue : ${section}`);
    const updated = { ...current[section], ...patch };
    this.data.guilds[guildId] = { ...current, [section]: updated };
    this.save();
    return updated;
  }
}

/**
 * Stockage d'une collection d'enregistrements identifiés par `id`.
 */
class RecordStore extends JsonFile {
  /**
   * @param {string} filePath
   * @param {string} key
   */
  constructor(filePath, key) {
    super(filePath, { [key]: [] });
    this.key = key;
    if (!Array.isArray(this.data[key])) {
      this.data[key] = [];
      this.save();
    }
  }

  all() {
    return this.data[this.key];
  }

  get(id) {
    return this.all().find((record) => record.id === id) ?? null;
  }

  add(record) {
    this.all().push(record);
    this.save();
    return record;
  }

  update(id, patch) {
    const record = this.get(id);
    if (!record) return null;
    Object.assign(record, patch);
    this.save();
    return record;
  }

  remove(id) {
    const records = this.all();
    const index = records.findIndex((record) => record.id === id);
    if (index === -1) return false;
    records.splice(index, 1);
    this.save();
    return true;
  }
}

class GiveawayStore extends RecordStore {
  constructor(filePath) {
    super(filePath, 'giveaways');
  }
}

class TicketStore extends RecordStore {
  constructor(filePath) {
    super(filePath, 'tickets');
  }
}

class TempVoiceStore extends RecordStore {
  constructor(filePath) {
    super(filePath, 'channels');
  }
}

module.exports = {
  DEFAULT_WELCOME_MESSAGE,
  DEFAULT_WELCOME,
  DEFAULT_TICKETS,
  DEFAULT_VOICE,
  JsonFile,
  ConfigStore,
  RecordStore,
  GiveawayStore,
  TicketStore,
  TempVoiceStore,
};

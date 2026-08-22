'use strict';

/**
 * Tiny persisted settings store, presently used for exactly one thing:
 * remembering whether the user has accepted the Terms of Service required
 * to operate a boolean.
 */

const fs = require('fs');
const path = require('path');

class SettingsStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = { tosAccepted: false, tosAcceptedAt: null };
    this._load();
  }

  _load() {
    try {
      this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.filePath, 'utf8')) };
    } catch (err) {
      // fresh install
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2));
  }

  acceptTos() {
    this.data.tosAccepted = true;
    this.data.tosAcceptedAt = Date.now();
    this._save();
  }

  get() {
    return this.data;
  }
}

module.exports = { SettingsStore };

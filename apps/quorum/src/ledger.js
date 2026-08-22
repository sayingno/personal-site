'use strict';

/**
 * A tamper-evident, append-only, SHA-256 hash-chained ledger, persisted to
 * disk, recording every state transition this application has ever made
 * to its one boolean. Genesis block included. Chain integrity is fully
 * verifiable at any time.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function hashBlock({ index, timestamp, prevHash, event }) {
  const payload = JSON.stringify({ index, timestamp, prevHash, event });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

class Ledger {
  constructor(filePath) {
    this.filePath = filePath;
    this.chain = [];
    this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      this.chain = JSON.parse(raw);
    } catch (err) {
      this.chain = [];
    }
    if (this.chain.length === 0) {
      const genesis = { index: 0, timestamp: Date.now(), prevHash: '0'.repeat(64), event: { type: 'GENESIS' } };
      genesis.hash = hashBlock(genesis);
      this.chain = [genesis];
      this._save();
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.chain, null, 2));
  }

  append(event) {
    const prev = this.chain[this.chain.length - 1];
    const block = {
      index: prev.index + 1,
      timestamp: Date.now(),
      prevHash: prev.hash,
      event,
    };
    block.hash = hashBlock(block);
    this.chain.push(block);
    this._save();
    return block;
  }

  /** Recomputes every block's hash and checks the chain links. */
  verify() {
    for (let i = 0; i < this.chain.length; i += 1) {
      const block = this.chain[i];
      const recomputed = hashBlock(block);
      if (recomputed !== block.hash) {
        return { valid: false, brokenAt: i, reason: 'hash mismatch' };
      }
      if (i > 0 && block.prevHash !== this.chain[i - 1].hash) {
        return { valid: false, brokenAt: i, reason: 'broken prevHash link' };
      }
    }
    return { valid: true, blocks: this.chain.length };
  }

  currentState() {
    for (let i = this.chain.length - 1; i >= 0; i -= 1) {
      const evt = this.chain[i].event;
      if (evt.type === 'STATE_CHANGE') return evt.to;
    }
    return false;
  }

  getChain() {
    return this.chain;
  }
}

module.exports = { Ledger };

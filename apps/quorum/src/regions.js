'use strict';

/**
 * Simulates multi-region replication of a committed ledger block. Once the
 * Raft cluster, compiler, and committee have all agreed, and the block has
 * been written to the ledger, the resulting boolean is still not
 * considered "globally consistent" until it has been independently
 * propagated to and acknowledged by three simulated regions.
 */

const { EventEmitter } = require('events');

const REGIONS = ['us-east-1', 'eu-west-1', 'ap-southeast-2'];

class ReplicationMesh extends EventEmitter {
  constructor({ latencyRangeMs = [300, 1800], laggingChance = 0.15 } = {}) {
    super();
    this.latencyRangeMs = latencyRangeMs;
    this.laggingChance = laggingChance;
  }

  async replicate(block) {
    this.emit('log', `[replication] propagating block #${block.index} to ${REGIONS.length} regions...`);
    const results = await Promise.all(REGIONS.map((region) => this._replicateToRegion(region, block)));
    this.emit('log', `[replication] block #${block.index} is now globally consistent`);
    return results;
  }

  async _replicateToRegion(region, block) {
    const [min, max] = this.latencyRangeMs;
    let latencyMs = Math.round(min + Math.random() * (max - min));
    let lagged = false;
    if (Math.random() < this.laggingChance) {
      const extra = Math.round(min + Math.random() * (max - min));
      this.emit('log', `[replication] ${region} lagging on block #${block.index}, retrying (+${extra}ms)`);
      latencyMs += extra;
      lagged = true;
    }
    await new Promise((r) => setTimeout(r, latencyMs));
    this.emit('log', `[replication] ${region} acknowledged block #${block.index} (${latencyMs}ms)`);
    return { region, latencyMs, lagged };
  }
}

module.exports = { ReplicationMesh, REGIONS };

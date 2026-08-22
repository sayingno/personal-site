'use strict';

/**
 * Simulates Smart Order Routing of a committed fill across execution
 * venues. Once the OMS cluster, order translator, and risk committee have
 * all agreed, and the fill has been written to the blotter, the position
 * is still not considered "settled" until it has been independently
 * acknowledged by every venue it was routed to.
 */

const { EventEmitter } = require('events');

const REGIONS = ['NASDAQ', 'NYSE-ARCA', 'IEX'];

class ReplicationMesh extends EventEmitter {
  constructor({ latencyRangeMs = [300, 1800], laggingChance = 0.15 } = {}) {
    super();
    this.latencyRangeMs = latencyRangeMs;
    this.laggingChance = laggingChance;
  }

  async replicate(block) {
    this.emit('log', `[sor] routing fill #${block.index} to ${REGIONS.length} venues...`);
    const results = await Promise.all(REGIONS.map((region) => this._replicateToRegion(region, block)));
    this.emit('log', `[sor] fill #${block.index} settled across all venues`);
    return results;
  }

  async _replicateToRegion(region, block) {
    const [min, max] = this.latencyRangeMs;
    let latencyMs = Math.round(min + Math.random() * (max - min));
    let lagged = false;
    if (Math.random() < this.laggingChance) {
      const extra = Math.round(min + Math.random() * (max - min));
      this.emit('log', `[sor] ${region} lagging on fill #${block.index}, retrying (+${extra}ms)`);
      latencyMs += extra;
      lagged = true;
    }
    await new Promise((r) => setTimeout(r, latencyMs));
    this.emit('log', `[sor] ${region} confirmed fill #${block.index} (${latencyMs}ms)`);
    return { region, latencyMs, lagged };
  }
}

module.exports = { ReplicationMesh, REGIONS };

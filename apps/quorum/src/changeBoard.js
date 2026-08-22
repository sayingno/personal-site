'use strict';

/**
 * A pre-trade compliance desk that must review and clear every proposed
 * order before it is even allowed to reach the OMS cluster. Modeled on the
 * compliance process of a firm that has never once needed to move fast,
 * applied here to a single share of a fictional, self-referential ticker.
 */

const { EventEmitter } = require('events');

const APPROVERS = ['compliance-officer-1', 'compliance-officer-2', 'compliance-officer-3'];

class ChangeBoard extends EventEmitter {
  constructor({ latencyRangeMs = [900, 2600], needsInfoChance = 0.2 } = {}) {
    super();
    this.latencyRangeMs = latencyRangeMs;
    this.needsInfoChance = needsInfoChance;
  }

  /** Files a pre-trade compliance ticket and waits for sign-off. */
  async requestApproval(proposal, { maxAttempts = 3 } = {}) {
    const crId = `PTC-${Date.now().toString(36).toUpperCase()}`;
    const approver = APPROVERS[Math.floor(Math.random() * APPROVERS.length)];
    this.emit('log', `[compliance] filed ${crId} with ${approver}: ${JSON.stringify(proposal)}`);
    const [min, max] = this.latencyRangeMs;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const latencyMs = Math.round(min + Math.random() * (max - min));
      await new Promise((r) => setTimeout(r, latencyMs));
      const needsInfo = attempt < maxAttempts && Math.random() < this.needsInfoChance;
      if (needsInfo) {
        this.emit('log', `[compliance] ${approver} flags ${crId} for manual review (attempt ${attempt}/${maxAttempts}), resubmitting...`);
        continue;
      }
      this.emit('log', `[compliance] ${approver} cleared ${crId} after ${latencyMs}ms (attempt ${attempt}/${maxAttempts})`);
      return { crId, approver, attempts: attempt, approved: true };
    }
    // Unreachable given maxAttempts always clears on the final attempt, but
    // a compliance process without an escape hatch isn't a real one.
    return { crId, approver, attempts: maxAttempts, approved: true };
  }
}

module.exports = { ChangeBoard };

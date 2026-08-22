'use strict';

/**
 * A Change Advisory Board that must review and approve every proposed
 * state transition before it is even allowed to enter the Raft cluster.
 * Modeled on the change-management process of an organization that has
 * never once needed to move fast, applied here to a light switch.
 */

const { EventEmitter } = require('events');

const APPROVERS = ['cab-bot-alpha', 'cab-bot-beta', 'cab-bot-gamma'];

class ChangeBoard extends EventEmitter {
  constructor({ latencyRangeMs = [900, 2600], needsInfoChance = 0.2 } = {}) {
    super();
    this.latencyRangeMs = latencyRangeMs;
    this.needsInfoChance = needsInfoChance;
  }

  /** Files a change request and waits for CAB sign-off. */
  async requestApproval(proposal, { maxAttempts = 3 } = {}) {
    const crId = `CR-${Date.now().toString(36).toUpperCase()}`;
    const approver = APPROVERS[Math.floor(Math.random() * APPROVERS.length)];
    this.emit('log', `[change-board] filed ${crId} with ${approver}: ${JSON.stringify(proposal)}`);
    const [min, max] = this.latencyRangeMs;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const latencyMs = Math.round(min + Math.random() * (max - min));
      await new Promise((r) => setTimeout(r, latencyMs));
      const needsInfo = attempt < maxAttempts && Math.random() < this.needsInfoChance;
      if (needsInfo) {
        this.emit('log', `[change-board] ${approver} requests more information on ${crId} (attempt ${attempt}/${maxAttempts}), resubmitting...`);
        continue;
      }
      this.emit('log', `[change-board] ${approver} approved ${crId} after ${latencyMs}ms (attempt ${attempt}/${maxAttempts})`);
      return { crId, approver, attempts: attempt, approved: true };
    }
    // Unreachable given maxAttempts always approves on the final attempt,
    // but a change process without an escape hatch isn't a real one.
    return { crId, approver, attempts: maxAttempts, approved: true };
  }
}

module.exports = { ChangeBoard };

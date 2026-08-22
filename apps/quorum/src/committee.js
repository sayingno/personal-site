'use strict';

/**
 * A Byzantine fault-tolerant risk committee. Even after the OMS cluster
 * has reached consensus and the order translator has produced a fill
 * instruction, that fill still isn't trusted enough to reach the position
 * on your screen -- it must first be ratified by a committee of risk
 * officers tolerant of up to `faultTolerance` faulty/dishonest members,
 * requiring at least 2f + 1 YES votes (standard BFT quorum) before it may
 * be booked.
 */

const { EventEmitter } = require('events');

class Committee extends EventEmitter {
  constructor({ agentCount = 5, faultTolerance = 1, latencyRangeMs = [120, 450], byzantineMisbehaveChance = 0.18 } = {}) {
    super();
    this.agentCount = agentCount;
    this.faultTolerance = faultTolerance;
    this.latencyRangeMs = latencyRangeMs;
    this.byzantineMisbehaveChance = byzantineMisbehaveChance;
  }

  get requiredYesVotes() {
    return 2 * this.faultTolerance + 1;
  }

  /** Convenes the risk committee to vote on ratifying `proposal`. */
  async convene(proposal) {
    this.emit('log', `[risk-committee] convening ${this.agentCount} risk officers (f=${this.faultTolerance}, need ${this.requiredYesVotes} YES) to ratify: ${JSON.stringify(proposal)}`);
    const [min, max] = this.latencyRangeMs;
    const votes = await Promise.all(
      Array.from({ length: this.agentCount }, (_, i) => {
        const isDesignatedUnreliable = i === 0 && this.agentCount > this.faultTolerance;
        const latencyMs = Math.round(min + Math.random() * (max - min));
        return new Promise((resolve) => {
          setTimeout(() => {
            let vote = 'YES';
            if (isDesignatedUnreliable && Math.random() < this.byzantineMisbehaveChance) {
              vote = Math.random() < 0.5 ? 'NO' : 'ABSTAIN';
            }
            this.emit('log', `[risk-committee] risk-officer-${i} votes ${vote} (${latencyMs}ms)`);
            resolve({ agent: `risk-officer-${i}`, vote, latencyMs });
          }, latencyMs);
        });
      })
    );
    const yesCount = votes.filter((v) => v.vote === 'YES').length;
    const passed = yesCount >= this.requiredYesVotes;
    this.emit('log', `[risk-committee] tally: ${yesCount}/${this.agentCount} YES (required ${this.requiredYesVotes}) -> ${passed ? 'RATIFIED' : 'REJECTED'}`);
    return { votes, yesCount, required: this.requiredYesVotes, passed };
  }
}

module.exports = { Committee };

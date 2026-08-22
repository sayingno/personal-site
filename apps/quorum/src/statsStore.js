'use strict';

/**
 * Persisted operational telemetry for the switch: a running (fake) cloud
 * cost ledger, a toggle-latency history used to compute real p50/p99
 * numbers, and an incident log seeded by real anomalies (a dissenting
 * committee vote, a change request that needed resubmission, a lagging
 * region) that occurred during otherwise-successful operations.
 *
 * The unit prices are invented. The arithmetic and the percentiles are not.
 */

const fs = require('fs');
const path = require('path');

const COST_MODEL = {
  changeBoardPerReview: 0.0000058,
  consensusPerMessage: 0.0000041,
  compilerPerInstruction: 0.0000009,
  committeePerVote: 0.0000023,
  ledgerPerByte: 0.0000002,
  replicationPerRegionMs: 0.0000006,
};

function estimateCostUsd({ reviewAttempts, clusterSize, bytecodeLength, voteCount, blockByteLength, replicationMsTotal }) {
  return (
    COST_MODEL.changeBoardPerReview * reviewAttempts +
    COST_MODEL.consensusPerMessage * clusterSize * 12 +
    COST_MODEL.compilerPerInstruction * bytecodeLength +
    COST_MODEL.committeePerVote * voteCount +
    COST_MODEL.ledgerPerByte * blockByteLength +
    COST_MODEL.replicationPerRegionMs * replicationMsTotal
  );
}

class StatsStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = { totalCostUsd: 0, toggles: [], incidents: [] };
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

  recordToggle({ durationMs, costUsd }) {
    this.data.toggles.push({ timestamp: Date.now(), durationMs, costUsd });
    this.data.totalCostUsd += costUsd;
    this._save();
  }

  recordIncident(text, severity = 'SEV-4') {
    this.data.incidents.unshift({ timestamp: Date.now(), text, severity });
    this.data.incidents = this.data.incidents.slice(0, 50);
    this._save();
  }

  getStatus() {
    const durations = [...this.data.toggles.map((t) => t.durationMs)].sort((a, b) => a - b);
    const percentile = (p) => {
      if (!durations.length) return 0;
      const idx = Math.min(durations.length - 1, Math.ceil((p / 100) * durations.length) - 1);
      return durations[Math.max(0, idx)];
    };
    return {
      totalToggles: this.data.toggles.length,
      totalCostUsd: this.data.totalCostUsd,
      p50Ms: percentile(50),
      p99Ms: percentile(99),
      incidents: this.data.incidents.slice(0, 12),
    };
  }
}

module.exports = { StatsStore, COST_MODEL, estimateCostUsd };

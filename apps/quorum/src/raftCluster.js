'use strict';

/**
 * Orchestrates the Raft cluster: spawns one real worker_thread per node,
 * and plays the role of "the network" between them -- relaying inter-node
 * RPCs with randomized latency and a small simulated packet-loss chance,
 * because a consensus cluster whose network never drops a packet would be
 * unrealistic, and this project has standards.
 */

const path = require('path');
const { Worker } = require('worker_threads');
const { EventEmitter } = require('events');

class RaftCluster extends EventEmitter {
  constructor({ size = 5, electionTimeoutMin = 800, electionTimeoutMax = 1500, heartbeatInterval = 150, networkJitterMs = [15, 90], packetLossChance = 0.03 } = {}) {
    super();
    this.size = size;
    this.networkJitterMs = networkJitterMs;
    this.packetLossChance = packetLossChance;
    this.workers = new Map(); // id -> Worker
    this.nodeState = new Map(); // id -> { role, leaderId, term }
    this.pending = new Map(); // requestId -> { resolve, reject, timer, leaderId }
    this._requestSeq = 0;

    const ids = Array.from({ length: size }, (_, i) => i);
    for (const id of ids) {
      const peers = ids.filter((p) => p !== id);
      const worker = new Worker(path.join(__dirname, 'raftNode.js'), {
        workerData: { id, peers, electionTimeoutMin, electionTimeoutMax, heartbeatInterval },
      });
      worker.on('message', (msg) => this._handleMessage(id, msg));
      worker.on('error', (err) => this.emit('log', `[node ${id}] worker error: ${err.message}`));
      this.workers.set(id, worker);
      this.nodeState.set(id, { role: 'follower', leaderId: null, term: 0 });
    }
  }

  _handleMessage(fromId, msg) {
    if (msg.to === 'main') {
      this._handleLocalEvent(fromId, msg);
      return;
    }
    // Inter-node RPC: relay it as "the network" would, with jitter and
    // occasional loss.
    const targets = msg.to === '*' ? [...this.workers.keys()].filter((id) => id !== fromId) : [msg.to];
    for (const target of targets) {
      if (Math.random() < this.packetLossChance) {
        this.emit('log', `[network] dropped ${msg.type} from ${fromId} -> ${target}`);
        continue;
      }
      const [min, max] = this.networkJitterMs;
      const delay = min + Math.random() * (max - min);
      setTimeout(() => {
        const w = this.workers.get(target);
        if (w) w.postMessage(msg);
      }, delay);
    }
  }

  _handleLocalEvent(id, msg) {
    const state = this.nodeState.get(id);
    if (msg.type === 'role-change') {
      state.role = msg.role;
      state.leaderId = msg.leaderId;
      state.term = msg.term;
      this.emit('log', `[node ${id}] term ${msg.term} -> ${msg.role}${msg.leaderId !== null ? ` (leader: ${msg.leaderId})` : ''}`);
      this.emit('state', this.getStatus());
    } else if (msg.type === 'election-started') {
      this.emit('log', `[node ${id}] starts election for term ${msg.term}`);
    } else if (msg.type === 'became-leader') {
      this.emit('log', `[node ${id}] elected LEADER for term ${msg.term}`);
      this.emit('state', this.getStatus());
    } else if (msg.type === 'propose-accepted') {
      const p = this.pending.get(msg.requestId);
      if (p) {
        p.acceptedIndex = msg.index;
        p.acceptedTerm = msg.term;
        this.emit('log', `[node ${id}] appended proposal to log at index ${msg.index} (term ${msg.term}), replicating to followers...`);
      }
    } else if (msg.type === 'propose-rejected') {
      const p = this.pending.get(msg.requestId);
      if (p) {
        this.pending.delete(msg.requestId);
        clearTimeout(p.timer);
        p.reject(new Error(`node ${id} is not the leader (known leader: ${msg.leaderId})`));
      }
    } else if (msg.type === 'committed') {
      this.emit('log', `[node ${id}] committed index ${msg.index} (term ${msg.term}): ${JSON.stringify(msg.command)}`);
      for (const [reqId, p] of this.pending) {
        if (p.leaderId === id && p.acceptedIndex === msg.index && p.acceptedTerm === msg.term) {
          this.pending.delete(reqId);
          clearTimeout(p.timer);
          p.resolve({ index: msg.index, term: msg.term, leaderId: id });
        }
      }
    }
  }

  getLeader() {
    let best = null;
    for (const [id, s] of this.nodeState) {
      if (s.role === 'leader' && (!best || s.term > best.term)) best = { id, term: s.term };
    }
    return best;
  }

  getStatus() {
    return [...this.nodeState.entries()].map(([id, s]) => ({ id, ...s }));
  }

  /**
   * Proposes a command to the cluster and resolves once it has been
   * replicated to a majority of nodes and committed. Retries against
   * whichever node looks like the leader if the first attempt hits a node
   * mid-election.
   */
  async proposeCommand(command, { attempts = 8, attemptTimeoutMs = 2000 } = {}) {
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const leader = this.getLeader();
      if (!leader) {
        this.emit('log', `[client] no leader yet, waiting for election (attempt ${attempt}/${attempts})...`);
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      const requestId = `req-${++this._requestSeq}`;
      this.emit('log', `[client] proposing to leader ${leader.id}: ${JSON.stringify(command)}`);
      try {
        const result = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            this.pending.delete(requestId);
            reject(new Error('proposal timed out'));
          }, attemptTimeoutMs);
          this.pending.set(requestId, { resolve, reject, timer, leaderId: leader.id });
          this.workers.get(leader.id).postMessage({ type: 'propose', command, requestId });
        });
        return result;
      } catch (err) {
        this.emit('log', `[client] attempt ${attempt} failed: ${err.message}, retrying...`);
      }
    }
    throw new Error('failed to reach consensus after maximum attempts');
  }

  async shutdown() {
    await Promise.all([...this.workers.values()].map((w) => w.terminate()));
  }
}

module.exports = { RaftCluster };

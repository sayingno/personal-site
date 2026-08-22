'use strict';

/**
 * A single node in the Raft consensus cluster, run inside its own worker
 * thread. Implements leader election (randomized timeouts, RequestVote RPC)
 * and log replication (AppendEntries RPC) closely enough to real Raft to
 * actually elect a leader and actually replicate a committed log entry,
 * in order to flip a single in-memory boolean.
 *
 * Message envelope shape used on the wire (relayed by raftCluster.js, which
 * plays the role of "the network"):
 *   { to: nodeId | '*', from: nodeId, type: string, ...payload }
 */

const { parentPort, workerData } = require('worker_threads');

const { id, peers, electionTimeoutMin, electionTimeoutMax, heartbeatInterval } = workerData;

let term = 0;
let votedFor = null;
let role = 'follower'; // follower | candidate | leader
let leaderId = null;
let log = []; // [{ term, command }]
let commitIndex = -1;
let lastApplied = -1;

let votesReceived = new Set();
let nextIndex = new Map(); // peerId -> index of next log entry to send
let matchIndex = new Map(); // peerId -> highest log index known replicated

let electionTimer = null;
let heartbeatTimer = null;

function send(to, type, payload = {}) {
  parentPort.postMessage({ to, from: id, type, term, ...payload });
}

function emitLocal(type, payload = {}) {
  // Not a network message -- an internal event for the main process/UI.
  parentPort.postMessage({ to: 'main', from: id, type, term, ...payload });
}

function lastLogIndex() {
  return log.length - 1;
}

function lastLogTerm() {
  return log.length ? log[log.length - 1].term : -1;
}

function randomTimeout() {
  return electionTimeoutMin + Math.random() * (electionTimeoutMax - electionTimeoutMin);
}

function resetElectionTimer() {
  clearTimeout(electionTimer);
  electionTimer = setTimeout(startElection, randomTimeout());
}

function becomeFollower(newTerm, newLeaderId = null) {
  const wasLeader = role === 'leader';
  role = 'follower';
  term = newTerm;
  votedFor = newTerm > term ? null : votedFor;
  leaderId = newLeaderId;
  votesReceived.clear();
  if (wasLeader) clearInterval(heartbeatTimer);
  resetElectionTimer();
  emitLocal('role-change', { role, leaderId });
}

function startElection() {
  if (role === 'leader') return;
  role = 'candidate';
  term += 1;
  votedFor = id;
  leaderId = null;
  votesReceived = new Set([id]);
  emitLocal('role-change', { role, leaderId: null });
  emitLocal('election-started', { term });
  for (const peer of peers) {
    send(peer, 'RequestVote', {
      candidateId: id,
      lastLogIndex: lastLogIndex(),
      lastLogTerm: lastLogTerm(),
    });
  }
  resetElectionTimer();
}

function becomeLeader() {
  role = 'leader';
  leaderId = id;
  clearTimeout(electionTimer);
  nextIndex = new Map(peers.map((p) => [p, log.length]));
  matchIndex = new Map(peers.map((p) => [p, -1]));
  emitLocal('role-change', { role, leaderId: id });
  emitLocal('became-leader', { term });
  sendHeartbeats();
  heartbeatTimer = setInterval(sendHeartbeats, heartbeatInterval);
}

function sendHeartbeats() {
  for (const peer of peers) {
    const ni = nextIndex.get(peer) ?? log.length;
    const prevLogIndex = ni - 1;
    const prevLogTerm = prevLogIndex >= 0 ? log[prevLogIndex].term : -1;
    send(peer, 'AppendEntries', {
      leaderId: id,
      prevLogIndex,
      prevLogTerm,
      entries: log.slice(ni),
      leaderCommit: commitIndex,
    });
  }
}

function maybeAdvanceCommitIndex() {
  // Standard Raft rule: commit index N is majority-replicated AND from the
  // current term.
  const indices = [...matchIndex.values(), log.length - 1]; // include self
  const total = indices.length;
  for (let n = log.length - 1; n > commitIndex; n -= 1) {
    const replicatedCount = indices.filter((idx) => idx >= n).length;
    if (replicatedCount > total / 2 && log[n] && log[n].term === term) {
      const prevCommit = commitIndex;
      commitIndex = n;
      applyCommitted(prevCommit);
      break;
    }
  }
}

function applyCommitted(fromExclusive) {
  for (let i = fromExclusive + 1; i <= commitIndex; i += 1) {
    lastApplied = i;
    emitLocal('committed', { index: i, term: log[i].term, command: log[i].command });
  }
}

function handleRequestVote(from, msg) {
  if (msg.term > term) becomeFollower(msg.term);
  let granted = false;
  const logOk =
    msg.lastLogTerm > lastLogTerm() ||
    (msg.lastLogTerm === lastLogTerm() && msg.lastLogIndex >= lastLogIndex());
  if (msg.term >= term && (votedFor === null || votedFor === msg.candidateId) && logOk) {
    votedFor = msg.candidateId;
    granted = true;
    resetElectionTimer();
  }
  send(from, 'RequestVoteResponse', { granted, voter: id });
}

function handleRequestVoteResponse(from, msg) {
  if (role !== 'candidate' || msg.term !== term) return;
  if (msg.granted) {
    votesReceived.add(from);
    if (votesReceived.size > (peers.length + 1) / 2) becomeLeader();
  }
}

function handleAppendEntries(from, msg) {
  if (msg.term < term) {
    send(from, 'AppendEntriesResponse', { success: false, matchIndex: -1 });
    return;
  }
  becomeFollower(msg.term, from);
  resetElectionTimer();

  const { prevLogIndex, prevLogTerm, entries, leaderCommit } = msg;
  const prevOk = prevLogIndex === -1 || (log[prevLogIndex] && log[prevLogIndex].term === prevLogTerm);
  if (!prevOk) {
    send(from, 'AppendEntriesResponse', { success: false, matchIndex: -1 });
    return;
  }
  let idx = prevLogIndex + 1;
  for (const entry of entries) {
    if (log[idx] && log[idx].term !== entry.term) log = log.slice(0, idx);
    if (!log[idx]) log[idx] = entry;
    idx += 1;
  }
  const newMatch = prevLogIndex + entries.length;
  if (leaderCommit > commitIndex) {
    const prevCommit = commitIndex;
    commitIndex = Math.min(leaderCommit, newMatch);
    applyCommitted(prevCommit);
  }
  send(from, 'AppendEntriesResponse', { success: true, matchIndex: newMatch });
}

function handleAppendEntriesResponse(from, msg) {
  if (role !== 'leader') return;
  if (msg.success) {
    matchIndex.set(from, msg.matchIndex);
    nextIndex.set(from, msg.matchIndex + 1);
    maybeAdvanceCommitIndex();
  } else {
    nextIndex.set(from, Math.max(0, (nextIndex.get(from) ?? 0) - 1));
  }
}

function handlePropose(command, requestId) {
  if (role !== 'leader') {
    emitLocal('propose-rejected', { requestId, leaderId });
    return;
  }
  log.push({ term, command });
  emitLocal('propose-accepted', { requestId, index: log.length - 1, term });
  sendHeartbeats();
}

parentPort.on('message', (msg) => {
  if (msg.type === 'propose') {
    handlePropose(msg.command, msg.requestId);
    return;
  }
  if (msg.term > term) becomeFollower(msg.term, role === 'leader' ? null : leaderId);
  switch (msg.type) {
    case 'RequestVote':
      handleRequestVote(msg.from, msg);
      break;
    case 'RequestVoteResponse':
      handleRequestVoteResponse(msg.from, msg);
      break;
    case 'AppendEntries':
      handleAppendEntries(msg.from, msg);
      break;
    case 'AppendEntriesResponse':
      handleAppendEntriesResponse(msg.from, msg);
      break;
    default:
      break;
  }
});

emitLocal('role-change', { role, leaderId });
resetElectionTimer();

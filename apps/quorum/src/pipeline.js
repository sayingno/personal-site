'use strict';

/**
 * Orchestrates a single toggle request through all six subsystems, in
 * order: Change Advisory Board review -> Raft consensus -> compiler/VM ->
 * BFT committee ratification -> ledger commit -> multi-region replication.
 * `emit(payload)` is called at each transition so the UI can stream the
 * whole distributed transaction live. Real anomalies encountered along the
 * way (a resubmitted change request, a dissenting vote, a lagging region)
 * are written to the incident log; real duration and a modeled cost are
 * recorded to the stats store on every completed toggle.
 */

const { compileToggle } = require('./compiler');
const vm = require('./vm');
const { estimateCostUsd } = require('./statsStore');

async function runToggle({ cluster, committee, changeBoard, replicationMesh, statsStore, ledger, currentValue, emit }) {
  const startedAt = Date.now();

  emit({ stage: 'review', status: 'started' });
  const review = await changeBoard.requestApproval({ type: 'TOGGLE', from: currentValue });
  emit({ stage: 'review', status: 'done', detail: review });
  if (review.attempts > 1) {
    statsStore.recordIncident(`${review.crId} needed ${review.attempts} submissions before ${review.approver} approved it`, 'SEV-4');
  }

  emit({ stage: 'consensus', status: 'started' });
  const consensusResult = await cluster.proposeCommand({ type: 'TOGGLE', from: currentValue });
  emit({ stage: 'consensus', status: 'done', detail: consensusResult });

  emit({ stage: 'compiler', status: 'started' });
  const compiled = compileToggle(currentValue);
  const vmResult = vm.run(compiled.bytecode);
  emit({ stage: 'compiler', status: 'done', detail: { ...compiled, vmResult } });

  if (vmResult.value === currentValue) {
    // Should be structurally impossible given the compiler always folds
    // TOGGLE() to a NOT -- but a distributed system that doesn't check its
    // own invariants isn't a serious distributed system.
    throw new Error('compiler invariant violated: toggle did not toggle');
  }

  emit({ stage: 'committee', status: 'started' });
  const vote = await committee.convene({ term: consensusResult.term, proposedValue: vmResult.value });
  emit({ stage: 'committee', status: 'done', detail: vote });
  const dissenters = vote.votes.filter((v) => v.vote !== 'YES');
  if (dissenters.length) {
    statsStore.recordIncident(
      `Committee vote drew ${dissenters.length} dissenting vote(s): ${dissenters.map((d) => `${d.agent}=${d.vote}`).join(', ')}`,
      'SEV-3'
    );
  }

  if (!vote.passed) {
    const block = ledger.append({
      type: 'CHANGE_REJECTED',
      attempted: vmResult.value,
      reason: `committee did not reach quorum (${vote.yesCount}/${vote.required})`,
    });
    emit({ stage: 'ledger', status: 'done', detail: block });
    statsStore.recordIncident(`Committee rejected proposed change to ${vmResult.value} (${vote.yesCount}/${vote.required} YES)`, 'SEV-1');
    const err = new Error('committee rejected the state change; no change was committed');
    err.aborted = true;
    err.block = block;
    throw err;
  }

  emit({ stage: 'ledger', status: 'started' });
  const block = ledger.append({
    type: 'STATE_CHANGE',
    from: currentValue,
    to: vmResult.value,
    consensus: consensusResult,
    committee: { yesCount: vote.yesCount, required: vote.required },
  });
  emit({ stage: 'ledger', status: 'done', detail: block });

  emit({ stage: 'replication', status: 'started' });
  const replication = await replicationMesh.replicate(block);
  emit({ stage: 'replication', status: 'done', detail: replication });
  const laggers = replication.filter((r) => r.lagged);
  if (laggers.length) {
    statsStore.recordIncident(`${laggers.map((r) => r.region).join(', ')} lagged replicating block #${block.index}`, 'SEV-4');
  }

  const durationMs = Date.now() - startedAt;
  const replicationMsTotal = replication.reduce((sum, r) => sum + r.latencyMs, 0);
  const costUsd = estimateCostUsd({
    reviewAttempts: review.attempts,
    clusterSize: cluster.size,
    bytecodeLength: compiled.bytecode.length,
    voteCount: vote.votes.length,
    blockByteLength: JSON.stringify(block).length,
    replicationMsTotal,
  });
  statsStore.recordToggle({ durationMs, costUsd });

  return { newValue: vmResult.value, block, review, replication, durationMs, costUsd };
}

module.exports = { runToggle };

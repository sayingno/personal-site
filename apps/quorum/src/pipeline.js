'use strict';

/**
 * Orchestrates a single toggle request through all four subsystems, in
 * order: Raft consensus -> compiler/VM -> BFT committee ratification ->
 * ledger commit. `emit(payload)` is called at each transition so the UI
 * can stream the whole distributed transaction live.
 */

const { compileToggle } = require('./compiler');
const vm = require('./vm');

async function runToggle({ cluster, committee, ledger, currentValue, emit }) {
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

  if (!vote.passed) {
    const block = ledger.append({
      type: 'CHANGE_REJECTED',
      attempted: vmResult.value,
      reason: `committee did not reach quorum (${vote.yesCount}/${vote.required})`,
    });
    emit({ stage: 'ledger', status: 'done', detail: block });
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

  return { newValue: vmResult.value, block };
}

module.exports = { runToggle };

'use strict';

const switchBtn = document.getElementById('switch-btn');
const switchValue = document.getElementById('switch-value');
const switchStatus = document.getElementById('switch-status');
const leaderPill = document.getElementById('leader-pill');
const auditLog = document.getElementById('audit-log');
const clusterRows = document.getElementById('cluster-rows');

function appendLog(text, cls = '') {
  const line = document.createElement('div');
  line.className = `line ${cls}`.trim();
  const ts = new Date().toLocaleTimeString();
  line.textContent = `[${ts}] ${text}`;
  auditLog.appendChild(line);
  auditLog.scrollTop = auditLog.scrollHeight;
}

function setStage(stage, status) {
  const el = document.querySelector(`.stage[data-stage="${stage}"]`);
  if (!el) return;
  el.classList.remove('active', 'done', 'failed');
  if (status) el.classList.add(status);
}

function resetStages() {
  document.querySelectorAll('.stage').forEach((el) => el.classList.remove('active', 'done', 'failed'));
}

function renderClusterRows(status) {
  clusterRows.innerHTML = '';
  const leader = status.find((s) => s.role === 'leader');
  leaderPill.textContent = leader ? `leader: node ${leader.id} (term ${leader.term})` : 'leader: electing…';
  for (const node of status) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>node-${node.id}</td><td>${node.role}</td><td>${node.term}</td><td>${node.leaderId ?? '—'}</td>`;
    clusterRows.appendChild(tr);
  }
}

function renderCompiler(detail) {
  document.getElementById('c-source').textContent = detail.source;
  document.getElementById('c-tokens').textContent = JSON.stringify(detail.tokens, null, 2);
  document.getElementById('c-ast').textContent = JSON.stringify(detail.ast, null, 2);
  document.getElementById('c-optast').textContent = JSON.stringify(detail.optimizedAst, null, 2);
  document.getElementById('c-bytecode').textContent = JSON.stringify(detail.bytecode, null, 2);
  document.getElementById('c-vm').textContent = JSON.stringify(detail.vmResult, null, 2);
}

function renderCommittee(detail) {
  document.getElementById('committee-summary').textContent =
    `${detail.yesCount}/${detail.votes.length} YES (required ${detail.required}) — ${detail.passed ? 'RATIFIED' : 'REJECTED'}`;
  const rows = document.getElementById('committee-rows');
  rows.innerHTML = '';
  for (const v of detail.votes) {
    const tr = document.createElement('tr');
    const cls = v.vote === 'YES' ? 'good' : v.vote === 'NO' ? 'bad' : 'warn';
    tr.innerHTML = `<td>${v.agent}</td><td class="${cls}">${v.vote}</td><td>${v.latencyMs}ms</td>`;
    rows.appendChild(tr);
  }
}

function blockElement(block) {
  const div = document.createElement('div');
  div.className = 'ledger-block';
  div.innerHTML = `<div><strong>#${block.index}</strong> — ${block.event.type} ${new Date(block.timestamp).toLocaleString()}</div>
    <div>${JSON.stringify(block.event)}</div>
    <div class="hash">hash: ${block.hash}</div>`;
  return div;
}

// Prepends a single newly-committed block above the existing (already
// newest-first) list.
function renderLedgerBlock(block) {
  document.getElementById('ledger-chain').prepend(blockElement(block));
}

// Renders the whole chain, newest first, replacing any existing content.
async function renderFullChain() {
  const chain = await window.quorum.getChain();
  const chainEl = document.getElementById('ledger-chain');
  chainEl.innerHTML = '';
  for (const block of [...chain].reverse()) chainEl.appendChild(blockElement(block));
}

async function refreshState() {
  const state = await window.quorum.getState();
  switchBtn.setAttribute('aria-pressed', String(state.value));
  switchValue.textContent = state.value ? 'ON' : 'OFF';
  renderClusterRows(state.clusterStatus);
  document.getElementById('cfg-agent-count').value = String(state.committeeConfig.agentCount);
  document.getElementById('cfg-fault-tolerance').value = String(state.committeeConfig.faultTolerance);
  return state;
}

switchBtn.addEventListener('click', async () => {
  switchBtn.disabled = true;
  resetStages();
  switchStatus.textContent = 'Initiating distributed state transition…';
  const result = await window.quorum.toggle();
  switchBtn.disabled = false;
  if (result.ok) {
    switchValue.textContent = result.value ? 'ON' : 'OFF';
    switchBtn.setAttribute('aria-pressed', String(result.value));
    switchStatus.textContent = `Committed to ledger block #${result.block.index}.`;
    renderLedgerBlock(result.block);
  } else {
    switchStatus.textContent = result.aborted
      ? 'Committee did not reach quorum. State unchanged.'
      : `Transition failed: ${result.error}`;
  }
  refreshState();
});

window.quorum.onProgress(({ stage, status, detail }) => {
  if (status === 'started') setStage(stage, 'active');
  if (status === 'done') {
    setStage(stage, 'done');
    if (stage === 'consensus') refreshState();
    if (stage === 'compiler') renderCompiler(detail);
    if (stage === 'committee') {
      renderCommittee(detail);
      if (!detail.passed) setStage('committee', 'failed');
    }
  }
});

window.quorum.onLog((line) => {
  const cls = /LEADER|RATIFIED|committed/i.test(line) ? 'good' : /dropped|REJECTED|not the leader/i.test(line) ? 'warn' : '';
  appendLog(line, cls);
});

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-body').forEach((b) => b.classList.add('hidden'));
    tab.classList.add('active');
    document.getElementById(`tab-${tab.dataset.tab}`).classList.remove('hidden');
  });
});

document.getElementById('settings-btn').addEventListener('click', () => {
  document.getElementById('settings-modal').classList.remove('hidden');
});
document.getElementById('cfg-cancel').addEventListener('click', () => {
  document.getElementById('settings-modal').classList.add('hidden');
});
document.getElementById('cfg-apply').addEventListener('click', async () => {
  const agentCount = Number(document.getElementById('cfg-agent-count').value);
  const faultTolerance = Number(document.getElementById('cfg-fault-tolerance').value);
  await window.quorum.reconfigureCommittee({ agentCount, faultTolerance });
  appendLog(`[client] committee reconfigured: ${agentCount} agents, f=${faultTolerance}`);
  document.getElementById('settings-modal').classList.add('hidden');
});

document.getElementById('verify-btn').addEventListener('click', async () => {
  const result = await window.quorum.verifyLedger();
  const el = document.getElementById('verify-result');
  el.textContent = result.valid ? `✓ chain valid (${result.blocks} blocks)` : `✗ broken at block ${result.brokenAt}: ${result.reason}`;
  el.style.color = result.valid ? 'var(--good)' : 'var(--bad)';
});

(async () => {
  appendLog('[client] Quorum initializing…');
  await refreshState();
  await renderFullChain();
  appendLog('[client] ready.');
})();

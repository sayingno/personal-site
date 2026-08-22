'use strict';

const switchBtn = document.getElementById('switch-btn');
const switchValue = document.getElementById('switch-value');
const switchStatus = document.getElementById('switch-status');
const leaderPill = document.getElementById('leader-pill');
const auditLog = document.getElementById('audit-log');
const clusterRows = document.getElementById('cluster-rows');
const tickerEl = document.getElementById('ticker');
const pnlRealizedEl = document.getElementById('pnl-realized');
const pnlUnrealizedEl = document.getElementById('pnl-unrealized');

let cooldownTimer = null;
let tosAccepted = false;
let lastPrice = null;
let latestPrice = null;
let currentPosition = { side: 'FLAT', entryPrice: null, realizedPnl: 0, qty: 1 };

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

function formatUsd(n) {
  return `$${n.toFixed(8)}`;
}

function formatPnl(n) {
  const sign = n > 0 ? '+' : '';
  return `${sign}$${n.toFixed(2)}`;
}

function pnlClass(n) {
  return n > 0 ? 'positive' : n < 0 ? 'negative' : '';
}

function renderUnrealized() {
  const unrealized =
    currentPosition.side === 'LONG' && latestPrice != null
      ? Math.round((latestPrice - currentPosition.entryPrice) * currentPosition.qty * 100) / 100
      : 0;
  pnlUnrealizedEl.textContent = formatPnl(unrealized);
  pnlUnrealizedEl.className = `pnl-value ${pnlClass(unrealized)}`;
}

function renderPosition(position) {
  currentPosition = position;
  const label = position.side === 'LONG' ? `LONG 1 ${position.symbol}` : 'FLAT';
  switchValue.textContent = label;
  switchBtn.setAttribute('aria-pressed', String(position.side === 'LONG'));
  pnlRealizedEl.textContent = formatPnl(position.realizedPnl);
  pnlRealizedEl.className = `pnl-value ${pnlClass(position.realizedPnl)}`;
  renderUnrealized();
}

function renderTicker(symbol, price) {
  latestPrice = price;
  const arrowCls = lastPrice == null ? '' : price > lastPrice ? 'up' : price < lastPrice ? 'down' : '';
  const arrow = arrowCls === 'up' ? '▲' : arrowCls === 'down' ? '▼' : '·';
  tickerEl.innerHTML = `${symbol} $${price.toFixed(2)} <span class="${arrowCls}">${arrow}</span>`;
  lastPrice = price;
  renderUnrealized();
}

function updateSwitchInteractivity() {
  const cooldownActive = !!cooldownTimer;
  switchBtn.disabled = !tosAccepted || cooldownActive;
}

function startCooldown(remainingMs) {
  clearInterval(cooldownTimer);
  let remaining = remainingMs;
  const tick = () => {
    if (remaining <= 0) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
      switchStatus.textContent = 'Ready.';
      updateSwitchInteractivity();
      return;
    }
    switchStatus.textContent = `Wash-trade cooldown: ${Math.ceil(remaining / 1000)}s remaining (ref INC-2024-0417)`;
    remaining -= 1000;
  };
  cooldownTimer = setInterval(tick, 1000);
  tick();
  updateSwitchInteractivity();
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

function renderReview(detail) {
  document.getElementById('review-summary').textContent =
    `${detail.crId} — approved by ${detail.approver} after ${detail.attempts} submission${detail.attempts === 1 ? '' : 's'}`;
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

function renderRegions(results) {
  document.getElementById('regions-summary').textContent = `Settled across ${results.length} venues.`;
  const rows = document.getElementById('regions-rows');
  rows.innerHTML = '';
  for (const r of results) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.region}</td><td>${r.latencyMs}ms</td><td class="${r.lagged ? 'warn' : 'good'}">${r.lagged ? 'LAGGED, then CONFIRMED' : 'CONFIRMED'}</td>`;
    rows.appendChild(tr);
  }
}

function renderFixMessage(line) {
  const outbound = line.includes('] -> ');
  const inbound = line.includes('] <- ');
  if (!outbound && !inbound) return;
  const raw = line.split(outbound ? '] -> ' : '] <- ')[1];
  const list = document.getElementById('fix-list');
  if (list.querySelector('.empty-note')) list.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'fix-msg';
  div.innerHTML = `<span class="fix-dir ${outbound ? 'out' : 'in'}">${outbound ? 'OUT' : 'IN'}</span><span class="fix-time">${new Date().toLocaleTimeString()}</span><span>${raw}</span>`;
  list.appendChild(div);
  list.scrollTop = list.scrollHeight;
}

async function renderStatus() {
  const status = await window.quorum.getStatus();
  const kpiRow = document.getElementById('kpi-row');
  kpiRow.innerHTML = '';
  const tiles = [
    ['Total toggles', String(status.totalToggles)],
    ['Total spend', formatUsd(status.totalCostUsd)],
    ['p50 latency', `${status.p50Ms}ms`],
    ['p99 latency', `${status.p99Ms}ms`],
  ];
  for (const [label, value] of tiles) {
    const div = document.createElement('div');
    div.className = 'kpi-tile';
    div.innerHTML = `<div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>`;
    kpiRow.appendChild(div);
  }
  const list = document.getElementById('incident-list');
  list.innerHTML = '';
  if (!status.incidents.length) {
    list.innerHTML = '<div class="empty-note">No incidents recorded. This is not necessarily good news.</div>';
    return;
  }
  for (const inc of status.incidents) {
    const div = document.createElement('div');
    div.className = 'incident';
    div.innerHTML = `<span class="sev sev-${inc.severity}">${inc.severity}</span><span class="incident-time">${new Date(inc.timestamp).toLocaleTimeString()}</span><span>${inc.text}</span>`;
    list.appendChild(div);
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
  renderPosition(state.position);
  renderTicker(state.symbol, state.price);
  renderClusterRows(state.clusterStatus);
  document.getElementById('cfg-agent-count').value = String(state.committeeConfig.agentCount);
  document.getElementById('cfg-fault-tolerance').value = String(state.committeeConfig.faultTolerance);

  tosAccepted = state.settings.tosAccepted;
  document.getElementById('tos-modal').classList.toggle('hidden', tosAccepted);

  if (state.cooldownRemainingMs > 0 && !cooldownTimer) {
    startCooldown(state.cooldownRemainingMs);
  } else if (!cooldownTimer) {
    switchStatus.textContent = 'Ready.';
    updateSwitchInteractivity();
  }
  return state;
}

switchBtn.addEventListener('click', async () => {
  switchBtn.disabled = true;
  resetStages();
  switchStatus.textContent = 'Submitting order…';
  const result = await window.quorum.toggle();
  if (result.ok) {
    renderPosition(result.position);
    switchStatus.textContent = `Filled @ $${result.fillPrice.toFixed(2)}, blotter #${result.block.index}, ${result.durationMs}ms (${formatUsd(result.costUsd)} est. fees).`;
    renderLedgerBlock(result.block);
    startCooldown(result.cooldownMs);
    renderStatus();
  } else if (result.cooldown) {
    startCooldown(result.remainingMs);
  } else {
    switchStatus.textContent = result.aborted
      ? 'Risk committee did not reach quorum. Position unchanged.'
      : `Order failed: ${result.error}`;
    updateSwitchInteractivity();
    renderStatus();
  }
  refreshState();
});

window.quorum.onProgress(({ stage, status, detail }) => {
  if (status === 'started') setStage(stage, 'active');
  if (status === 'done') {
    setStage(stage, 'done');
    if (stage === 'review') renderReview(detail);
    if (stage === 'consensus') refreshState();
    if (stage === 'compiler') renderCompiler(detail);
    if (stage === 'committee') {
      renderCommittee(detail);
      if (!detail.passed) setStage('committee', 'failed');
    }
    if (stage === 'replication') renderRegions(detail);
  }
});

window.quorum.onLog((line) => {
  const cls = /LEADER|RATIFIED|committed|confirmed|cleared|opened LONG|closed position/i.test(line)
    ? 'good'
    : /dropped|REJECTED|not the leader|lagging|manual review/i.test(line)
      ? 'warn'
      : '';
  appendLog(line, cls);
  if (line.startsWith('[fix]')) renderFixMessage(line);
});

window.quorum.onTick(({ symbol, price }) => renderTicker(symbol, price));

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-body').forEach((b) => b.classList.add('hidden'));
    tab.classList.add('active');
    document.getElementById(`tab-${tab.dataset.tab}`).classList.remove('hidden');
    if (tab.dataset.tab === 'status') renderStatus();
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

// Terms of Service: the checkbox and accept button stay disabled until the
// agreement has actually been scrolled to its end.
const tosBody = document.getElementById('tos-body');
const tosCheckbox = document.getElementById('tos-checkbox');
const tosAccept = document.getElementById('tos-accept');
function checkTosScroll() {
  const scrolledToEnd = tosBody.scrollTop + tosBody.clientHeight >= tosBody.scrollHeight - 4;
  if (scrolledToEnd) tosCheckbox.disabled = false;
}
tosBody.addEventListener('scroll', checkTosScroll);
tosCheckbox.addEventListener('change', () => {
  tosAccept.disabled = !tosCheckbox.checked;
});
tosAccept.addEventListener('click', async () => {
  await window.quorum.acceptTos();
  tosAccepted = true;
  document.getElementById('tos-modal').classList.add('hidden');
  appendLog('[client] Terms of Service accepted.');
  updateSwitchInteractivity();
});

(async () => {
  appendLog('[client] Quorum initializing…');
  await refreshState();
  await renderFullChain();
  checkTosScroll();
  appendLog('[client] ready.');
})();

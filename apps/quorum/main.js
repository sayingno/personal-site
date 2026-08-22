'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const { RaftCluster } = require('./src/raftCluster');
const { Committee } = require('./src/committee');
const { ChangeBoard } = require('./src/changeBoard');
const { ReplicationMesh } = require('./src/regions');
const { StatsStore } = require('./src/statsStore');
const { SettingsStore } = require('./src/settingsStore');
const { Ledger } = require('./src/ledger');
const { runToggle } = require('./src/pipeline');

const COOLDOWN_MS = 8000;

let win = null;
let cluster = null;
let committee = null;
let changeBoard = null;
let replicationMesh = null;
let statsStore = null;
let settingsStore = null;
let ledger = null;
let currentValue = false;
let togglingInFlight = false;
let lastToggleAt = 0;

function broadcastLog(line) {
  if (win && !win.isDestroyed()) win.webContents.send('quorum:log', line);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1040,
    height: 760,
    minWidth: 860,
    minHeight: 620,
    backgroundColor: '#0b0e14',
    title: 'Quorum',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function initBackend() {
  const userDataDir = app.getPath('userData');
  ledger = new Ledger(path.join(userDataDir, 'ledger.json'));
  currentValue = ledger.currentState();

  statsStore = new StatsStore(path.join(userDataDir, 'stats.json'));
  settingsStore = new SettingsStore(path.join(userDataDir, 'settings.json'));

  cluster = new RaftCluster({ size: 5, faultTolerance: 1 });
  cluster.on('log', broadcastLog);

  committee = new Committee({ agentCount: 5, faultTolerance: 1 });
  committee.on('log', broadcastLog);

  changeBoard = new ChangeBoard();
  changeBoard.on('log', broadcastLog);

  replicationMesh = new ReplicationMesh();
  replicationMesh.on('log', broadcastLog);
}

app.whenReady().then(() => {
  initBackend();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  if (cluster) await cluster.shutdown();
  if (process.platform !== 'darwin') app.quit();
});

function cooldownRemainingMs() {
  return Math.max(0, COOLDOWN_MS - (Date.now() - lastToggleAt));
}

ipcMain.handle('quorum:get-state', () => ({
  value: currentValue,
  clusterStatus: cluster.getStatus(),
  committeeConfig: { agentCount: committee.agentCount, faultTolerance: committee.faultTolerance, requiredYesVotes: committee.requiredYesVotes },
  blockCount: ledger.getChain().length,
  cooldownRemainingMs: cooldownRemainingMs(),
  cooldownMs: COOLDOWN_MS,
  settings: settingsStore.get(),
}));

ipcMain.handle('quorum:get-chain', () => ledger.getChain());

ipcMain.handle('quorum:verify-ledger', () => ledger.verify());

ipcMain.handle('quorum:get-status', () => statsStore.getStatus());

ipcMain.handle('quorum:accept-tos', () => {
  settingsStore.acceptTos();
  return settingsStore.get();
});

ipcMain.handle('quorum:toggle', async () => {
  if (togglingInFlight) return { ok: false, error: 'a state transition is already in progress' };
  const remaining = cooldownRemainingMs();
  if (remaining > 0) {
    return { ok: false, cooldown: true, remainingMs: remaining, error: `cooldown active: state-oscillation prevention window (ref INC-2024-0417), ${Math.ceil(remaining / 1000)}s remaining` };
  }
  togglingInFlight = true;
  const emit = (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send('quorum:progress', payload);
  };
  try {
    const result = await runToggle({ cluster, committee, changeBoard, replicationMesh, statsStore, ledger, currentValue, emit });
    currentValue = result.newValue;
    lastToggleAt = Date.now();
    return { ok: true, value: currentValue, block: result.block, durationMs: result.durationMs, costUsd: result.costUsd, cooldownMs: COOLDOWN_MS };
  } catch (err) {
    if (err.aborted) lastToggleAt = Date.now();
    return { ok: false, error: err.message, aborted: !!err.aborted };
  } finally {
    togglingInFlight = false;
  }
});

ipcMain.handle('quorum:reconfigure-committee', (event, { agentCount, faultTolerance }) => {
  committee.off('log', broadcastLog);
  committee = new Committee({ agentCount, faultTolerance });
  committee.on('log', broadcastLog);
  return { agentCount: committee.agentCount, faultTolerance: committee.faultTolerance, requiredYesVotes: committee.requiredYesVotes };
});

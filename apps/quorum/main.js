'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const { RaftCluster } = require('./src/raftCluster');
const { Committee } = require('./src/committee');
const { Ledger } = require('./src/ledger');
const { runToggle } = require('./src/pipeline');

let win = null;
let cluster = null;
let committee = null;
let ledger = null;
let currentValue = false;
let togglingInFlight = false;

function broadcastLog(line) {
  if (win && !win.isDestroyed()) win.webContents.send('quorum:log', line);
}

function createWindow() {
  win = new BrowserWindow({
    width: 980,
    height: 720,
    minWidth: 820,
    minHeight: 600,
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
  const ledgerPath = path.join(app.getPath('userData'), 'ledger.json');
  ledger = new Ledger(ledgerPath);
  currentValue = ledger.currentState();

  cluster = new RaftCluster({ size: 5, faultTolerance: 1 });
  cluster.on('log', broadcastLog);

  committee = new Committee({ agentCount: 5, faultTolerance: 1 });
  committee.on('log', broadcastLog);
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

ipcMain.handle('quorum:get-state', () => ({
  value: currentValue,
  clusterStatus: cluster.getStatus(),
  ledgerPath: ledger.filePath,
  committeeConfig: { agentCount: committee.agentCount, faultTolerance: committee.faultTolerance, requiredYesVotes: committee.requiredYesVotes },
  blockCount: ledger.getChain().length,
}));

ipcMain.handle('quorum:get-chain', () => ledger.getChain());

ipcMain.handle('quorum:verify-ledger', () => ledger.verify());

ipcMain.handle('quorum:toggle', async (event) => {
  if (togglingInFlight) return { ok: false, error: 'a state transition is already in progress' };
  togglingInFlight = true;
  const emit = (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send('quorum:progress', payload);
  };
  try {
    const result = await runToggle({ cluster, committee, ledger, currentValue, emit });
    currentValue = result.newValue;
    return { ok: true, value: currentValue, block: result.block };
  } catch (err) {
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

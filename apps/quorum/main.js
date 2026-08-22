'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const { RaftCluster } = require('./src/raftCluster');
const { Committee } = require('./src/committee');
const { ChangeBoard } = require('./src/changeBoard');
const { ReplicationMesh } = require('./src/regions');
const { StatsStore } = require('./src/statsStore');
const { SettingsStore } = require('./src/settingsStore');
const { MarketDataFeed } = require('./src/marketData');
const { PositionBook } = require('./src/positionBook');
const fix = require('./src/fixMessages');
const { Ledger } = require('./src/ledger');
const { runToggle } = require('./src/pipeline');

const COOLDOWN_MS = 8000;
const SYMBOL = 'QRM';

let win = null;
let cluster = null;
let committee = null;
let changeBoard = null;
let replicationMesh = null;
let statsStore = null;
let settingsStore = null;
let marketData = null;
let positionBook = null;
let ledger = null;
let currentValue = false;
let togglingInFlight = false;
let lastToggleAt = 0;

function broadcastLog(line) {
  if (win && !win.isDestroyed()) win.webContents.send('quorum:log', line);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1080,
    height: 780,
    minWidth: 880,
    minHeight: 640,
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
  positionBook = new PositionBook(path.join(userDataDir, 'position.json'), { symbol: SYMBOL, qty: 1 });

  cluster = new RaftCluster({ size: 5, faultTolerance: 1 });
  cluster.on('log', broadcastLog);

  committee = new Committee({ agentCount: 5, faultTolerance: 1 });
  committee.on('log', broadcastLog);

  changeBoard = new ChangeBoard();
  changeBoard.on('log', broadcastLog);

  replicationMesh = new ReplicationMesh();
  replicationMesh.on('log', broadcastLog);

  marketData = new MarketDataFeed({ symbol: SYMBOL });
  marketData.on('tick', (tick) => {
    if (win && !win.isDestroyed()) win.webContents.send('quorum:tick', tick);
  });
  marketData.start();
}

app.whenReady().then(() => {
  initBackend();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  if (marketData) marketData.stop();
  if (cluster) await cluster.shutdown();
  if (process.platform !== 'darwin') app.quit();
});

function cooldownRemainingMs() {
  return Math.max(0, COOLDOWN_MS - (Date.now() - lastToggleAt));
}

ipcMain.handle('quorum:get-state', () => ({
  value: currentValue,
  symbol: SYMBOL,
  price: marketData.getPrice(),
  position: positionBook.getState(marketData.getPrice()),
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
  if (togglingInFlight) return { ok: false, error: 'an order is already working' };
  const remaining = cooldownRemainingMs();
  if (remaining > 0) {
    return { ok: false, cooldown: true, remainingMs: remaining, error: `wash-trade cooldown active (ref INC-2024-0417), ${Math.ceil(remaining / 1000)}s remaining` };
  }
  togglingInFlight = true;
  const targetSide = currentValue ? 'FLAT' : 'LONG';
  const orderId = fix.nextOrderId();
  broadcastLog(`[fix] -> ${fix.newOrderSingle({ side: targetSide, symbol: SYMBOL, qty: 1, orderId })}`);

  const emit = (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send('quorum:progress', payload);
  };
  try {
    const result = await runToggle({ cluster, committee, changeBoard, replicationMesh, statsStore, ledger, currentValue, emit });
    currentValue = result.newValue;
    lastToggleAt = Date.now();

    const fillPrice = marketData.getPrice();
    const fillResult = positionBook.applyFill(targetSide, fillPrice);
    broadcastLog(`[fix] <- ${fix.executionReport({ side: targetSide, symbol: SYMBOL, qty: 1, orderId, price: fillPrice })}`);
    if (fillResult.realized) {
      broadcastLog(`[book] closed position: entry ${fillResult.entryPrice.toFixed(2)}, exit ${fillResult.exitPrice.toFixed(2)}, realized P&L ${fillResult.pnl >= 0 ? '+' : ''}${fillResult.pnl.toFixed(2)}`);
    } else {
      broadcastLog(`[book] opened LONG 1 ${SYMBOL} @ ${fillPrice.toFixed(2)}`);
    }

    return {
      ok: true,
      value: currentValue,
      block: result.block,
      durationMs: result.durationMs,
      costUsd: result.costUsd,
      cooldownMs: COOLDOWN_MS,
      fillPrice,
      position: positionBook.getState(marketData.getPrice()),
    };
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

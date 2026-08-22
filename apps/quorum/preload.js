'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quorum', {
  getState: () => ipcRenderer.invoke('quorum:get-state'),
  getChain: () => ipcRenderer.invoke('quorum:get-chain'),
  verifyLedger: () => ipcRenderer.invoke('quorum:verify-ledger'),
  getStatus: () => ipcRenderer.invoke('quorum:get-status'),
  acceptTos: () => ipcRenderer.invoke('quorum:accept-tos'),
  toggle: () => ipcRenderer.invoke('quorum:toggle'),
  reconfigureCommittee: (config) => ipcRenderer.invoke('quorum:reconfigure-committee', config),
  onLog: (cb) => ipcRenderer.on('quorum:log', (_event, line) => cb(line)),
  onProgress: (cb) => ipcRenderer.on('quorum:progress', (_event, payload) => cb(payload)),
  onTick: (cb) => ipcRenderer.on('quorum:tick', (_event, tick) => cb(tick)),
});

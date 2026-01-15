import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  getSyncState: () => ipcRenderer.invoke('get-sync-state'),
  runSync: () => ipcRenderer.invoke('run-sync'),
  runFullSync: () => ipcRenderer.invoke('run-full-sync'),
  onSyncStatus: (callback: (data: { status: string; message: string }) => void) => {
    ipcRenderer.on('sync-status', (_, data) => callback(data));
  },
  onSyncProgress: (callback: (data: { progress: number; total: number }) => void) => {
    ipcRenderer.on('sync-progress', (_, data) => callback(data));
  },
});



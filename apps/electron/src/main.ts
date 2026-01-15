import { app, BrowserWindow, ipcMain, dialog, Tray, Menu, nativeImage } from 'electron';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { SyncManager } from './sync';

// Track app quitting state
let isQuitting = false;

// Load environment variables
dotenv.config({ path: path.join(__dirname, '..', '.env') });

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let syncManager: SyncManager | null = null;

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;
const OPENAI_KEY = process.env.OPENAI_API_KEY;

function validateEnv(): boolean {
  const missing: string[] = [];
  
  if (!SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!SUPABASE_KEY) missing.push('SUPABASE_SERVICE_KEY');
  if (!OPENAI_KEY) missing.push('OPENAI_API_KEY');

  if (missing.length > 0) {
    dialog.showErrorBox(
      'Missing Configuration',
      `Please create a .env file in the electron app directory with the following variables:\n\n${missing.join('\n')}`
    );
    return false;
  }

  return true;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 500,
    height: 400,
    resizable: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#1a1a2e',
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Minimize to tray instead of closing
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
}

function createTray(): void {
  // Create a simple tray icon
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAABHNCSVQICAgIfAhkiAAAAAlwSFlzAAAAbwAAAG8B8aLcQwAAABl0RVh0U29mdHdhcmUAd3d3Lmlua3NjYXBlLm9yZ5vuPBoAAADlSURBVDiNpZMxDoJAEEX/LAewsbCx9gSeAe5gYWFtYeERvIGNlRfwBpZewRNY2FBaGAsbC0IBC4xBNisQE/zJJLvz/38zswMo7Q4PAIiIb6W97wqAHoA+gB6ALoAWgBaAJoAGgDqAGoAqgAqAMoASgCKAAoA8gByADIAUgCSABIA4gBiAKIAIgBCAIIAAgAAAP4BVx7quq6oKgKq6rao2Iv8TkZxz7gHIA8gCyABIA0gBSAKIA4gBiAKIAAgDCAEIAggA8APwAfAC8ABwA3ABcAJwALADsAGwArAAsACwADAD+AdPFW1Zxo7kSAAAAABJRU5ErkJggg=='
  );

  tray = new Tray(icon);
  tray.setToolTip('iMessage Sync');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show Window',
      click: () => {
        mainWindow?.show();
      },
    },
    {
      label: 'Run Sync Now',
      click: async () => {
        if (syncManager) {
          await syncManager.runIncrementalSync();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  tray.on('click', () => {
    mainWindow?.show();
  });
}

async function initializeSyncManager(): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_KEY || !OPENAI_KEY) {
    return;
  }

  syncManager = new SyncManager(SUPABASE_URL, SUPABASE_KEY, OPENAI_KEY);

  try {
    await syncManager.initialize();

    // Notify renderer
    mainWindow?.webContents.send('sync-status', {
      status: 'initialized',
      message: 'Connected to databases',
    });

    // Run historical sync
    mainWindow?.webContents.send('sync-status', {
      status: 'syncing',
      message: 'Running historical sync...',
    });

    await syncManager.runHistoricalSync((progress, total) => {
      mainWindow?.webContents.send('sync-progress', { progress, total });
    });

    mainWindow?.webContents.send('sync-status', {
      status: 'running',
      message: 'Sync complete! Running periodic sync every 30 seconds.',
    });

    // Start periodic sync
    syncManager.startPeriodicSync(30000);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    mainWindow?.webContents.send('sync-status', {
      status: 'error',
      message: errorMessage,
    });
    
    dialog.showErrorBox('Sync Error', errorMessage);
  }
}

// IPC handlers
ipcMain.handle('get-sync-state', () => {
  return syncManager?.getSyncState() || null;
});

ipcMain.handle('run-sync', async () => {
  if (syncManager) {
    await syncManager.runIncrementalSync();
    return syncManager.getSyncState();
  }
  return null;
});

ipcMain.handle('run-full-sync', async () => {
  if (syncManager) {
    await syncManager.runHistoricalSync((progress, total) => {
      mainWindow?.webContents.send('sync-progress', { progress, total });
    });
    return syncManager.getSyncState();
  }
  return null;
});

// App lifecycle
app.whenReady().then(async () => {
  if (!validateEnv()) {
    app.quit();
    return;
  }

  createWindow();
  createTray();
  await initializeSyncManager();
});

app.on('window-all-closed', () => {
  // Don't quit on macOS
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  } else {
    mainWindow.show();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  syncManager?.cleanup();
});



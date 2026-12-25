
// Load .env before the server modules read process.env.
import 'dotenv/config';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import { spawnServer, getPort } from '../server/index.js';
import dotenv from 'dotenv';

dotenv.config();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
let mainWindow;

function createWindow(serverPort){
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    backgroundColor: '#0b0f1a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const url = `http://localhost:${serverPort}`;
  mainWindow.loadURL(url);
  mainWindow.on('closed', () => { mainWindow = null; });
}

// Once for the app, not per window: on a Mac the window can be opened again.
ipcMain.handle('open-external', (e, link) => shell.openExternal(link));

// In dev, wait for the nodemon-run server on the configured port.
async function waitForServer(port, timeoutMs = 20000){
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { await fetch(`http://127.0.0.1:${port}/`); return; } catch { await new Promise(r => setTimeout(r, 500)); }
  }
  throw new Error(`No server on port ${port} after ${timeoutMs / 1000}s. See the server message in the terminal; most often MongoDB is not running.`);
}

app.whenReady().then(async () => {
  try {
    // npm run dev runs the server separately (under nodemon) and sets EXTERNAL_SERVER=1.
    if (process.env.EXTERNAL_SERVER !== '1') await spawnServer();
    else await waitForServer(getPort());
  } catch (err) {
    // Say what is wrong instead of hanging with no window (most often: MongoDB is not running).
    dialog.showErrorBox('Comic Cataloguer could not start', String((err && err.message) || err));
    app.quit();
    return;
  }
  createWindow(getPort());

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(getPort());
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

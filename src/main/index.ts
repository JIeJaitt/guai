import { app, BrowserWindow, ipcMain, nativeImage, shell } from 'electron'
import { join } from 'path'
import { isWindowCommand, menuBarHeight } from '../shared/window'
import { registerKernel } from './ipc'

const iconPath = join(__dirname, '../../resources/icon.ico')
const icon = nativeImage.createFromPath(join(__dirname, '../../resources/icon.png'))

if (process.platform === 'win32') {
  app.setAppUserModelId('com.jiejeitt.guai.desktop')
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: false,
    title: 'Guai',
    icon,
    backgroundColor: '#ffffff',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#fafafa',
      symbolColor: '#505050',
      height: menuBarHeight
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  // The native menu stays installed so copy, paste, and zoom shortcuts keep working.
  // The bar stays hidden. Alt opens the menu drawn in the window.
  win.setMenuBarVisibility(false)

  win.on('ready-to-show', () => {
    win.show()
  })

  if (process.platform === 'win32') {
    win.setAppDetails({
      appId: 'com.jiejeitt.guai.desktop',
      appIconPath: iconPath,
      appIconIndex: 0
    })
  }

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerWindowCommands(): void {
  ipcMain.handle('window:command', (event, raw: unknown) => {
    if (!isWindowCommand(raw)) return
    if (raw === 'quit') {
      app.quit()
      return
    }
    const contents = event.sender
    if (contents.isDestroyed()) return
    switch (raw) {
      case 'fullscreen': {
        const win = BrowserWindow.fromWebContents(contents)
        if (win && !win.isDestroyed()) win.setFullScreen(!win.isFullScreen())
        return
      }
      case 'zoomReset':
        contents.setZoomLevel(0)
        return
      case 'zoomIn':
      case 'zoomOut':
        contents.setZoomLevel(Math.min(9, Math.max(-8, contents.getZoomLevel() + (raw === 'zoomIn' ? 1 : -1))))
        return
      case 'undo':
        contents.undo()
        return
      case 'redo':
        contents.redo()
        return
      case 'cut':
        contents.cut()
        return
      case 'copy':
        contents.copy()
        return
      case 'paste':
        contents.paste()
        return
      case 'selectAll':
        contents.selectAll()
        return
    }
  })
}

app.whenReady().then(() => {
  registerWindowCommands()
  registerKernel()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})


import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { PbApi } from '../shared/api'

const inv =
  (ch: string) =>
  (...args: unknown[]): Promise<any> =>
    ipcRenderer.invoke(ch, ...args)

function listen<A extends unknown[]>(ch: string, cb: (...args: A) => void): () => void {
  const fn = (_e: Electron.IpcRendererEvent, ...args: unknown[]): void => cb(...(args as A))
  ipcRenderer.on(ch, fn)
  return () => ipcRenderer.removeListener(ch, fn)
}

const api: PbApi = {
  platform: process.platform,
  app: {
    getSettings: inv('pb:app.getSettings'),
    setSettings: inv('pb:app.setSettings'),
    pickFolder: inv('pb:app.pickFolder'),
    dataFolder: inv('pb:app.dataFolder'),
    pickFiles: inv('pb:app.pickFiles'),
    saveDialog: inv('pb:app.saveDialog'),
    openExternal: inv('pb:app.openExternal'),
    showItemInFolder: inv('pb:app.showItemInFolder'),
    version: inv('pb:app.version'),
    whatsNew: inv('pb:app.whatsNew'),
    onCommand: (cb) => listen('pb:app.command', cb),
    onFlushRequest: (cb) =>
      listen('pb:app.flush', () => {
        cb()
          .then((r) => ipcRenderer.send('pb:app.flushDone', r ?? { ok: true, error: null, unsaved: [] }))
          .catch((e: Error) => ipcRenderer.send('pb:app.flushDone', { ok: false, error: e.message, unsaved: [] }))
      }),
    setTitle: (t) => ipcRenderer.send('pb:app.setTitle', t),
    toggleDevTools: () => ipcRenderer.send('pb:app.devtools'),
    notify: inv('pb:app.notify'),
    pathForFile: (f) => webUtils.getPathForFile(f),
    capturePage: inv('pb:app.capturePage')
  },
  works: {
    openApp: inv('works:open-app'),
    apps: inv('works:apps')
  },
  workspace: {
    create: inv('pb:workspace.create'),
    createInDataFolder: inv('pb:workspace.createInDataFolder'),
    open: inv('pb:workspace.open'),
    saveMeta: inv('pb:workspace.saveMeta'),
    reveal: inv('pb:workspace.reveal')
  },
  board: {
    save: inv('pb:board.save'),
    deleteFile: inv('pb:board.deleteFile')
  },
  snapshot: {
    list: inv('pb:snapshot.list'),
    read: inv('pb:snapshot.read'),
    take: inv('pb:snapshot.take')
  },
  asset: {
    importPaths: inv('pb:asset.importPaths'),
    importFiles: async (files: File[]) => {
      const paths = files.map((f) => {
        try {
          return webUtils.getPathForFile(f)
        } catch {
          return ''
        }
      })
      const real = paths.filter(Boolean)
      const assets: unknown[] = real.length ? await ipcRenderer.invoke('pb:asset.importDropped', real) : []
      // Same order as `files`; null where a file had no path on disk (pasted bytes).
      let i = 0
      return paths.map((p) => (p ? (assets[i++] as never) ?? null : null))
    },
    importBytes: inv('pb:asset.importBytes'),
    url: (id, ext) => `pb-asset://${id}${ext ? '.' + ext : ''}`,
    reveal: inv('pb:asset.reveal'),
    openWith: inv('pb:asset.openWith'),
    unused: inv('pb:asset.unused'),
    trash: inv('pb:asset.trash'),
    exportTo: inv('pb:asset.exportTo')
  },
  link: { preview: inv('pb:link.preview') },
  file: {
    writeBytes: inv('pb:file.writeBytes'),
    writeText: inv('pb:file.writeText'),
    readBytes: inv('pb:file.readBytes'),
    readText: inv('pb:file.readText')
  },
  pkg: {
    exportBoard: inv('pb:pkg.exportBoard'),
    import: inv('pb:pkg.import'),
    listTemplates: inv('pb:pkg.listTemplates'),
    saveTemplate: inv('pb:pkg.saveTemplate'),
    templateThumb: inv('pb:pkg.templateThumb'),
    boardThumb: inv('pb:pkg.boardThumb'),
    onOpenFile: (cb) => listen('pb:pkg.openFile', cb)
  },
  reminders: {
    schedule: inv('pb:reminders.schedule'),
    onFire: (cb) => listen('pb:reminders.fire', cb)
  },
  browser: {
    openPanel: inv('pb:browser.openPanel'),
    setPanelBounds: inv('pb:browser.setPanelBounds'),
    panelNavigate: inv('pb:browser.panelNavigate'),
    closePanel: inv('pb:browser.closePanel'),
    capturePanel: inv('pb:browser.capturePanel'),
    onPanelState: (cb) => listen('pb:browser.state', cb)
  },
  video: {
    meta: inv('pb:video.meta')
  },
  agent: {
    endpoint: inv('pb:agent.endpoint'),
    aiApps: inv('pb:agent.aiApps'),
    openSuite: inv('pb:agent.openSuite'),
    snippets: inv('pb:agent.snippets'),
    run: inv('pb:agent.run'),
    stop: inv('pb:agent.stop'),
    runners: inv('pb:agent.runners'),
    setEndpointKey: inv('pb:agent.setEndpointKey'),
    hasEndpointKey: inv('pb:agent.hasEndpointKey'),
    onRun: (cb) => listen('pb:agent.run', cb),
    onCall: (cb) => listen('pb:agent.call', cb),
    reply: (id, result) => ipcRenderer.send('pb:agent.result', id, result),
    ready: () => ipcRenderer.send('pb:agent.ready'),
    onActivity: (cb) => listen('pb:agent.activity', cb)
  },
  render: {
    onBoard: (cb) => listen('pb:render.board', cb),
    ready: () => ipcRenderer.send('pb:render.ready')
  },
  library: {
    sets: inv('pb:library.sets'),
    search: inv('pb:library.search'),
    iconSvg: inv('pb:library.iconSvg'),
    list: inv('pb:library.list'),
    importPaths: inv('pb:library.importPaths'),
    importBytes: inv('pb:library.importBytes'),
    update: inv('pb:library.update'),
    remove: inv('pb:library.remove'),
    bump: inv('pb:library.bump')
  },
  threads: {
    getRead: inv('pb:threads.getRead'),
    setRead: inv('pb:threads.setRead')
  },
  roadmap: {
    get: inv('pb:roadmap.get'),
    apply: inv('pb:roadmap.apply'),
    importFile: inv('pb:roadmap.import'),
    exportFile: inv('pb:roadmap.exportFile'),
    exportMarkdown: inv('pb:roadmap.exportMarkdown'),
    importExport: inv('pb:roadmap.importExport'),
    chooseFolder: inv('pb:roadmap.chooseFolder'),
    clearFolder: inv('pb:roadmap.clearFolder'),
    revealFolder: inv('pb:roadmap.revealFolder'),
    savePlanBoards: inv('pb:roadmap.savePlanBoards'),
    onChange: (cb) => listen('pb:roadmap.changed', cb)
  },
  dist: {
    get: inv('pb:dist.get'),
    change: inv('pb:dist.change'),
    hasWebhook: inv('pb:dist.hasWebhook'),
    setWebhook: inv('pb:dist.setWebhook'),
    postDiscord: inv('pb:dist.postDiscord'),
    onChanged: (cb) => listen('pb:dist.changed', cb)
  },
  github: {
    state: inv('pb:github.state'),
    signIn: inv('pb:github.signIn'),
    cancel: inv('pb:github.cancel'),
    signOut: inv('pb:github.signOut'),
    activity: inv('pb:github.activity'),
    onState: (cb) => listen('pb:github.state', cb)
  }
}

contextBridge.exposeInMainWorld('pb', api)

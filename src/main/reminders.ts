import { ipcMain, Notification } from 'electron'
import type { ReminderItem } from '../shared/api'
import { ReminderScheduler } from './reminderScheduler'
import { state } from './state'
import { appIconPath, sendCommand } from './window'

let scheduler: ReminderScheduler | null = null

function fire(item: ReminderItem): void {
  if (Notification.isSupported()) {
    const n = new Notification({ title: item.title, body: item.body, icon: appIconPath(), silent: false })
    n.on('click', () => {
      sendCommand('show')
      state.win?.webContents.send('pb:reminders.fire', item)
    })
    n.show()
  }
  state.win?.webContents.send('pb:reminders.fire', item)
}

export function registerReminders(): void {
  scheduler = new ReminderScheduler(fire)
  ipcMain.handle('pb:reminders.schedule', (_e, items: ReminderItem[]) => {
    scheduler?.schedule(Array.isArray(items) ? items : [])
  })
}

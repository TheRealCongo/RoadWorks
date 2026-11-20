import { create } from 'zustand'
import { AppSettings, DEFAULT_SETTINGS } from '@shared/api'
import { applyTheme, findTheme } from '../features/theme/themes'

interface SettingsState {
  settings: AppSettings
  loaded: boolean
  load(): Promise<void>
  set(patch: Partial<AppSettings>): Promise<void>
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  async load() {
    const s = await window.pb.app.getSettings()
    set({ settings: s, loaded: true })
    applyTheme(findTheme(s.themeId, s.customThemes))
  },
  async set(patch) {
    const optimistic = { ...get().settings, ...patch }
    set({ settings: optimistic })
    if (patch.themeId !== undefined || patch.customThemes !== undefined) applyTheme(findTheme(optimistic.themeId, optimistic.customThemes))
    const saved = await window.pb.app.setSettings(patch)
    set({ settings: saved })
  }
}))

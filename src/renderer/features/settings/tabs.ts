import type { FC } from 'react'

/** A Settings dialog tab added by a feature (Agents, Spaces, ...). Built-in tabs are General and Theme. */
export interface SettingsTab {
  id: string
  label: string
  /** Sort order after the built-in tabs; lower comes first. */
  order: number
  Component: FC
}

const tabs = new Map<string, SettingsTab>()

export function registerSettingsTab(t: SettingsTab): void {
  tabs.set(t.id, t)
}

export function settingsTabs(): SettingsTab[] {
  return [...tabs.values()].sort((a, b) => a.order - b.order)
}

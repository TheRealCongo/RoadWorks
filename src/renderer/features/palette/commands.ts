import type { ReactNode } from 'react'

export interface Command {
  id: string
  title: string
  section: string
  keys?: string
  icon?: ReactNode
  /** Extra words that should match this command. */
  keywords?: string
  run(): void
  when?(): boolean
}

const commands = new Map<string, Command>()

export function registerCommand(c: Command): void {
  commands.set(c.id, c)
}

export function registerCommands(cs: Command[]): void {
  for (const c of cs) registerCommand(c)
}

export function allCommands(): Command[] {
  return [...commands.values()].filter((c) => !c.when || c.when())
}

export function runCommand(id: string): void {
  commands.get(id)?.run()
}

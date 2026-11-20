import { describe, it, expect } from 'vitest'
import { mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { newWorkspaceFolder, safeFolderName } from '../../../src/main/workspace/paths'
import { WorkspaceStore } from '../../../src/main/workspace/workspaceStore'
import { tmpRoot } from './tmp'

describe('workspace folders in BaseWorks\'s DataFolder', () => {
  it('turns a workspace name into one Windows folder name', () => {
    expect(safeFolderName('25th ops')).toBe('25th ops')
    expect(safeFolderName('  Оперативные планы  ')).toBe('Оперативные планы')
    expect(safeFolderName('Ops: week 1/2 <draft> | "x"?*')).toBe('Ops week 1 2 draft x')
    expect(safeFolderName('Tabs\tand\nnewlines')).toBe('Tabs and newlines')
    expect(safeFolderName('Plans...  ')).toBe('Plans')
    expect(safeFolderName('..\\..\\Windows')).toBe('.. .. Windows')
    expect(safeFolderName('CON')).toBe('CON_')
    expect(safeFolderName('nul.txt')).toBe('nul_.txt')
    expect(safeFolderName('com1')).toBe('com1_')
    expect(safeFolderName('Console')).toBe('Console')
    for (const empty of ['', '   ', '.', '..', '???', '<>|']) expect(safeFolderName(empty)).toBe('Workspace')
    expect(safeFolderName('x'.repeat(200))).toHaveLength(80)
    expect(safeFolderName('a'.repeat(79) + ' .b')).toBe('a'.repeat(79))
  })

  it('picks <DataFolder>\\<name>, then " 2", " 3"… while the folder exists and is not empty', async () => {
    const data = tmpRoot()
    const first = await newWorkspaceFolder(data, 'Ops: week 1')
    expect(first).toBe(join(data, 'Ops week 1'))
    await WorkspaceStore.create(first, 'Ops: week 1')
    expect(await newWorkspaceFolder(data, 'Ops: week 1')).toBe(join(data, 'Ops week 1 2'))
    // an existing empty folder is used as it is
    mkdirSync(join(data, 'Ops week 1 2'))
    expect(await newWorkspaceFolder(data, 'Ops: week 1')).toBe(join(data, 'Ops week 1 2'))
    // a folder with anything in it, or a file of that name, is skipped
    writeFileSync(join(data, 'Ops week 1 2', 'notes.txt'), 'mine')
    writeFileSync(join(data, 'Ops week 1 3'), 'a file')
    expect(await newWorkspaceFolder(data, 'Ops: week 1')).toBe(join(data, 'Ops week 1 4'))
  })

  it('never leaves the DataFolder, whatever the name', async () => {
    const data = tmpRoot()
    for (const name of ['..', '..\\..\\Windows', '../../etc', 'C:\\Windows', '\\\\server\\share', '/root', 'a/../../b']) {
      const dir = await newWorkspaceFolder(data, name)
      expect(dirname(dir)).toBe(data)
    }
  })
})

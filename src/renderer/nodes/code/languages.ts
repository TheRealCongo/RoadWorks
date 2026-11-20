import { StreamLanguage, type LanguageSupport, type StreamParser } from '@codemirror/language'
import { clike, csharp, c as cMode } from '@codemirror/legacy-modes/mode/clike'
import { lua } from '@codemirror/legacy-modes/mode/lua'
import { cpp } from '@codemirror/lang-cpp'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { json } from '@codemirror/lang-json'
import { xml } from '@codemirror/lang-xml'
import type { Extension } from '@codemirror/state'

const words = (s: string): Record<string, boolean> => Object.fromEntries(s.split(/\s+/).filter(Boolean).map((w) => [w, true]))

/** Enforce Script (Arma Reforger / Enfusion). */
export const enforceParser: StreamParser<unknown> = clike({
  name: 'enforce',
  keywords: words(
    'class extends modded override proto native static const private protected sealed ref autoptr out inout notnull ' +
      'typedef enum event external volatile if else for foreach while do switch case default break continue return ' +
      'new delete this super thread local auto owned reference'
  ),
  types: words(
    'void bool int float string vector typename array set map func Class Managed IEntity GenericEntity ' +
      'ScriptComponent ScriptedGameComponent WorldTimestamp ResourceName BaseContainer IEntitySource ScriptInvoker'
  ),
  blockKeywords: words('class enum if else for foreach while do switch case'),
  defKeywords: words('class enum typedef'),
  atoms: words('true false null NULL'),
  typeFirstDefinitions: true,
  hooks: {
    '#': (stream: { skipToEnd(): void }) => {
      stream.skipToEnd()
      return 'meta'
    }
  }
} as never) as StreamParser<unknown>

/** Arma SQF (basic keyword highlighting). */
const sqfParser = clike({
  name: 'sqf',
  keywords: words('if then else exitWith for from to step do while switch case default forEach count private params call spawn execVM waitUntil sleep with true false nil'),
  types: words('_this _x _forEachIndex player objNull grpNull'),
  atoms: words('true false nil'),
  hooks: {}
} as never) as StreamParser<unknown>

export interface LangDef {
  id: string
  label: string
  ext: string
  load(): Extension | LanguageSupport
}

export const LANGUAGES: LangDef[] = [
  { id: 'enforce', label: 'Enforce Script', ext: 'c', load: () => StreamLanguage.define(enforceParser) },
  { id: 'c', label: 'C', ext: 'c', load: () => StreamLanguage.define(cMode) },
  { id: 'cpp', label: 'C++', ext: 'cpp', load: () => cpp() },
  { id: 'csharp', label: 'C#', ext: 'cs', load: () => StreamLanguage.define(csharp) },
  { id: 'javascript', label: 'JavaScript', ext: 'js', load: () => javascript() },
  { id: 'typescript', label: 'TypeScript', ext: 'ts', load: () => javascript({ typescript: true }) },
  { id: 'python', label: 'Python', ext: 'py', load: () => python() },
  { id: 'json', label: 'JSON', ext: 'json', load: () => json() },
  { id: 'xml', label: 'XML', ext: 'xml', load: () => xml() },
  { id: 'lua', label: 'Lua', ext: 'lua', load: () => StreamLanguage.define(lua) },
  { id: 'sqf', label: 'SQF', ext: 'sqf', load: () => StreamLanguage.define(sqfParser) },
  { id: 'plain', label: 'Plain text', ext: 'txt', load: () => [] }
]

export function langById(id: string): LangDef {
  return LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[LANGUAGES.length - 1]
}

const EXT_MAP: Record<string, string> = {
  c: 'enforce', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp', cs: 'csharp', js: 'javascript', mjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', py: 'python', json: 'json', xml: 'xml', layout: 'enforce', conf: 'enforce',
  lua: 'lua', sqf: 'sqf', txt: 'plain', md: 'plain'
}

export function langForExt(ext: string): string | null {
  return EXT_MAP[ext.toLowerCase()] ?? null
}

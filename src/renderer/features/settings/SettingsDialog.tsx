import { useMemo, useState } from 'react'
import { create } from 'zustand'
import { PROFILE_COLORS, type ThemeDef } from '@shared/api'
import { Modal, confirmDialog } from '../../ui/dialogs'
import { useSettings } from '../../store/settings'
import { APP_COLOUR, BUILTIN_THEMES, DEFAULT_THEME_ID, THEME_TOKENS, TOKEN_LABELS, applyTheme, findTheme, validateTheme, type ThemeToken } from '../theme/themes'
import { notify } from '../../store/notices'
import { Copy, Download, Upload, Trash2 } from 'lucide-react'
import { settingsTabs } from './tabs'

/** 'general', 'theme', or the id of a registered tab. */
export const useSettingsDialog = create<{ open: boolean; tab: string; show(tab?: string): void; hide(): void }>((set) => ({
  open: false,
  tab: 'general',
  show: (tab = 'general') => set({ open: true, tab }),
  hide: () => set({ open: false })
}))

const GROUPS: { title: string; tokens: ThemeToken[] }[] = [
  { title: 'App', tokens: ['bg', 'panel', 'panel2', 'border', 'text', 'textDim', 'accent', 'accentText'] },
  { title: 'Canvas', tokens: ['canvas', 'gridMinor', 'gridMajor', 'node', 'nodeBorder', 'nodeHeader', 'edge', 'selection'] },
  { title: 'Status', tokens: ['danger', 'ok', 'warn'] },
  { title: 'Sticky notes', tokens: ['sticky1', 'sticky2', 'sticky3', 'sticky4', 'sticky5', 'sticky6', 'stickyText'] },
  { title: 'Node categories', tokens: ['catText', 'catTasks', 'catMedia', 'catData', 'catGamedev', 'catLayout'] }
]

function ThemeSwatch({ t }: { t: ThemeDef }): JSX.Element {
  return (
    <span className="pb-theme-swatch" style={{ background: t.tokens.canvas, borderColor: t.tokens.border }}>
      <span style={{ background: t.tokens.node }} />
      <span style={{ background: t.tokens.accent }} />
      <span style={{ background: t.tokens.sticky1 }} />
    </span>
  )
}

function ThemeTab(): JSX.Element {
  const settings = useSettings((s) => s.settings)
  const set = useSettings((s) => s.set)
  const all = [...BUILTIN_THEMES, ...settings.customThemes]
  const active = findTheme(settings.themeId, settings.customThemes)
  const editable = settings.customThemes.some((t) => t.id === active.id)
  const [draft, setDraft] = useState<ThemeDef | null>(null)
  const editing = draft && draft.id === active.id ? draft : active

  const saveCustom = (t: ThemeDef): void => {
    void set({ customThemes: settings.customThemes.map((c) => (c.id === t.id ? t : c)) })
  }
  const duplicate = (): void => {
    const t: ThemeDef = { ...active, id: 'custom-' + Date.now().toString(36), name: active.name + ' (copy)', tokens: { ...active.tokens } }
    void set({ customThemes: [...settings.customThemes, t], themeId: t.id })
  }
  /** The App colour back to RoadWorks' own (and its text to the colour that reads on it). */
  const resetAppColour = (): void => {
    const t = { ...editing, tokens: { ...editing.tokens, accent: APP_COLOUR, accentText: BUILTIN_THEMES[0].tokens.accentText } }
    setDraft(t)
    applyTheme(t)
  }
  const setToken = (k: ThemeToken, v: string): void => {
    const t = { ...editing, tokens: { ...editing.tokens, [k]: v } }
    setDraft(t)
    applyTheme(t)
  }
  return (
    <div className="pb-theme-tab">
      <div className="pb-theme-list">
        {all.map((t) => (
          <button key={t.id} className={t.id === active.id ? 'on' : ''} onClick={() => { setDraft(null); void set({ themeId: t.id }) }}>
            <ThemeSwatch t={t} />
            <span>{t.name}</span>
          </button>
        ))}
        <div className="pb-theme-actions">
          <button className="pb-btn small" onClick={duplicate}>
            <Copy size={13} /> Duplicate
          </button>
          <button
            className="pb-btn small"
            onClick={async () => {
              const [p] = await window.pb.app.pickFiles([{ name: 'RoadWorks theme', extensions: ['json'] }], false)
              if (!p) return
              try {
                const t = validateTheme(JSON.parse(await window.pb.file.readText(p)))
                t.id = 'custom-' + Date.now().toString(36)
                await set({ customThemes: [...settings.customThemes, t], themeId: t.id })
                notify('ok', `Imported the “${t.name}” theme.`)
              } catch (e) {
                notify('error', `That file is not a theme: ${(e as Error).message}`)
              }
            }}
          >
            <Upload size={13} /> Import
          </button>
          <button
            className="pb-btn small"
            onClick={async () => {
              const p = await window.pb.app.saveDialog(active.name.replace(/[^\w -]/g, '') + '.pbtheme.json', [{ name: 'RoadWorks theme', extensions: ['json'] }])
              if (p) await window.pb.file.writeText(p, JSON.stringify(editing, null, 2))
            }}
          >
            <Download size={13} /> Export
          </button>
        </div>
      </div>
      <div className="pb-theme-editor">
        {!editable && <p className="pb-modal-hint">Built-in themes can’t be changed. Duplicate one to make your own.</p>}
        {editable && (
          <div className="pb-theme-name">
            <input value={editing.name} onChange={(e) => setDraft({ ...editing, name: e.target.value })} />
            <label>
              <input type="checkbox" checked={editing.dark} onChange={(e) => setDraft({ ...editing, dark: e.target.checked })} /> Dark
            </label>
            <button className="pb-btn small primary" disabled={!draft} onClick={() => { if (draft) saveCustom(draft); setDraft(null) }}>
              Save theme
            </button>
            <button
              className="pb-icon-btn"
              title="Delete theme"
              onClick={async () => {
                if (!(await confirmDialog(`Delete the “${editing.name}” theme?`, { okLabel: 'Delete', danger: true }))) return
                await set({ customThemes: settings.customThemes.filter((t) => t.id !== editing.id), themeId: DEFAULT_THEME_ID })
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
        {GROUPS.map((g) => (
          <div key={g.title} className="pb-theme-group">
            <h4>{g.title}</h4>
            <div className="pb-theme-tokens">
              {g.tokens.map((k) => (
                <label key={k} className={editable ? '' : 'readonly'}>
                  <input type="color" value={editing.tokens[k] ?? '#000000'} disabled={!editable} onChange={(e) => setToken(k, e.target.value)} />
                  <span>{TOKEN_LABELS[k]}</span>
                </label>
              ))}
            </div>
            {g.title === 'App' && editable && (
              <button className="pb-btn small" title="Set the App colour back to the RoadWorks colour" disabled={editing.tokens.accent.toLowerCase() === APP_COLOUR.toLowerCase()} onClick={resetAppColour}>
                RoadWorks colour
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function ProfileFields(): JSX.Element {
  const profile = useSettings((s) => s.settings.profile)
  const set = useSettings((s) => s.set)
  const [name, setName] = useState(profile.name)
  return (
    <div className="pb-profile">
      <label className="pb-field">
        <span>Your name</span>
        <input
          value={name}
          maxLength={40}
          placeholder="Shown on comments and shared boards"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            const v = name.trim()
            if (v && v !== profile.name) void set({ profile: { ...profile, name: v } })
            else setName(profile.name)
          }}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      </label>
      <div className="pb-field">
        <span>Your color</span>
        <div className="pb-profile-colors" role="radiogroup" aria-label="Your color">
          {PROFILE_COLORS.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={profile.color === c}
              className={profile.color === c ? 'on' : ''}
              style={{ background: c }}
              title={c}
              onClick={() => void set({ profile: { ...profile, color: c } })}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function GeneralTab(): JSX.Element {
  const settings = useSettings((s) => s.settings)
  const set = useSettings((s) => s.set)
  const isWin = useMemo(() => window.pb.platform === 'win32', [])
  return (
    <div className="pb-settings-general">
      <ProfileFields />
      <label className="pb-check-row">
        <input type="checkbox" checked={settings.closeToTray} onChange={(e) => void set({ closeToTray: e.target.checked })} />
        <span>
          <strong>Keep running in the tray when the window is closed</strong>
          <small>Reminders still pop up. Quit from the tray icon.</small>
        </span>
      </label>
      <label className="pb-check-row">
        <input type="checkbox" disabled={!isWin} checked={settings.startWithWindows} onChange={(e) => void set({ startWithWindows: e.target.checked })} />
        <span>
          <strong>Start with Windows</strong>
          <small>Starts hidden in the tray so reminders work after a restart.</small>
        </span>
      </label>
      <label className="pb-field">
        <span>Default image export scale</span>
        <select value={settings.exportScale} onChange={(e) => void set({ exportScale: Number(e.target.value) })}>
          {[1, 2, 3, 4].map((s) => (
            <option key={s} value={s}>
              {s}x
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function SettingsDialog(): JSX.Element | null {
  const { open, tab, hide, show } = useSettingsDialog()
  if (!open) return null
  const extra = settingsTabs()
  const Extra = extra.find((t) => t.id === tab)?.Component
  return (
    <Modal title="Settings" onClose={hide} wide className="pb-settings">
      <div className="pb-tabs">
        <button className={tab === 'general' ? 'on' : ''} onClick={() => show('general')}>
          General
        </button>
        <button className={tab === 'theme' ? 'on' : ''} onClick={() => show('theme')}>
          Theme
        </button>
        {extra.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => show(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'theme' ? <ThemeTab /> : Extra ? <Extra /> : <GeneralTab />}
    </Modal>
  )
}

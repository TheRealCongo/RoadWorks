import { createRoot } from 'react-dom/client'
import '@xyflow/react/dist/base.css'
import '@fontsource/schibsted-grotesk/400.css'
import '@fontsource/schibsted-grotesk/500.css'
import '@fontsource/schibsted-grotesk/600.css'
import '@fontsource/schibsted-grotesk/700.css'
import '@fontsource/schibsted-grotesk/800.css'
import '@fontsource/spline-sans-mono/400.css'
import '@fontsource/spline-sans-mono/500.css'
// Barlow stays for text drawn into exported images and SVG; Barlow Semi Condensed 700 draws the icon code.
import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow/700.css'
import '@fontsource/barlow-semi-condensed/500.css'
import '@fontsource/barlow-semi-condensed/600.css'
import '@fontsource/barlow-semi-condensed/700.css'
import './styles/app.css'
import './styles/console.css'
import './nodes/all'
import { registerAppCommands } from './appCommands'
import { App } from './App'
import { useWorkspace, history } from './store/workspace'
import { useSettings } from './store/settings'
import { allNodeDefs } from './nodes/registry'
import { addNodeOfType } from './canvas/actions'
import { runCommand } from './features/palette/commands'
import { registerAgentBridge } from './features/agent'
import { registerRoadmap } from './features/roadmap'
import { RenderApp } from './features/agent/RenderApp'

registerAppCommands()
const renderMode = location.hash === '#render'
if (!renderMode) {
  registerAgentBridge()
  registerRoadmap()
}

// Automation hook for end-to-end tests and power users' devtools.
;(window as unknown as { __planboard: unknown }).__planboard = {
  workspace: useWorkspace,
  history,
  settings: useSettings,
  nodeTypes: () => allNodeDefs().map((d) => d.type),
  runCommand: (id: string) => runCommand(id),
  addNode: (type: string, x = 0, y = 0) => addNodeOfType(type, { x, y }),
  async open(dir: string, name?: string) {
    await useWorkspace.getState().openWorkspace(dir, name ? { name } : undefined)
    await useSettings.getState().load()
  }
}
createRoot(document.getElementById('root')!).render(renderMode ? <RenderApp /> : <App />)

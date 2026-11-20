import { registerSettingsTab } from '../settings/tabs'
import { startPlanBoardSync } from './planBoards'
import { startRoadmapSync, useRoadmap } from './store'
import { GithubTab, startGithubSync } from './github'
import { startCardBoardMirror } from './cardBoards'
import { registerCommands } from '../palette/commands'
import { exportRoadmapFile, exportRoadmapMarkdown, importRoadmapFile } from './exchange'

export { RoadmapView } from './RoadmapView'

/** Roadmap view data, plan-board copies, Settings > GitHub and the roadmap export and import commands. Not used by render windows. */
export function registerRoadmap(): void {
  startRoadmapSync()
  startPlanBoardSync()
  startGithubSync()
  startCardBoardMirror()
  registerSettingsTab({ id: 'github', label: 'GitHub', order: 21, Component: GithubTab })
  const hasRoadmap = (): boolean => !!useRoadmap.getState().roadmap
  registerCommands([
    { id: 'roadmap.export', title: 'Export roadmap…', section: 'Roadmap', keywords: 'share save file roadmap.json', when: hasRoadmap, run: () => void exportRoadmapFile() },
    { id: 'roadmap.exportMarkdown', title: 'Export roadmap as Markdown…', section: 'Roadmap', keywords: 'share save md', when: hasRoadmap, run: () => void exportRoadmapMarkdown() },
    { id: 'roadmap.import', title: 'Import roadmap…', section: 'Roadmap', keywords: 'roadmap.json merge add', when: hasRoadmap, run: () => void importRoadmapFile() }
  ])
}

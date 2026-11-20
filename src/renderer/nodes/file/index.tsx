import { File as FileIcon, ExternalLink, FolderOpen, Download } from 'lucide-react'
import type { AssetInfo } from '@shared/api'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { formatBytes, MissingAsset } from '../media/assets'
import { notify } from '../../store/notices'
import '../media/style.css'

interface FileData {
  asset: AssetInfo | null
}

function FileView({ node }: NodeViewProps<FileData>): JSX.Element {
  const a = node.data.asset
  if (!a) return <MissingAsset name="file" />
  const open = (): void => void window.pb.asset.openWith(a.id).catch((e: Error) => notify('error', `Could not open the file: ${e.message.replace(/^.*Error: /, '')}`))
  return (
    <div className="pb-file" onDoubleClick={open}>
      <div className="pb-file-icon">{(a.ext || 'file').slice(0, 4).toUpperCase()}</div>
      <div className="pb-file-main">
        <div className="pb-file-name" title={a.name}>{a.name}</div>
        <div className="pb-file-size">{formatBytes(a.size)}</div>
      </div>
      <div className="pb-file-actions nodrag">
        <button className="pb-icon-btn" title="Open with its program" onClick={open}><ExternalLink size={15} /></button>
        <button className="pb-icon-btn" title="Show in folder" onClick={() => void window.pb.asset.reveal(a.id)}><FolderOpen size={15} /></button>
        <button className="pb-icon-btn" title="Save a copy" onClick={() => void window.pb.asset.exportTo(a.id, a.ext, a.name)}><Download size={15} /></button>
      </div>
    </div>
  )
}

registerNode<FileData>({
  type: 'file',
  label: 'File',
  icon: FileIcon,
  category: 'media',
  description: 'Any file, kept in the workspace and opened with its usual program.',
  defaultSize: { w: 280, h: 72 },
  minSize: { w: 180, h: 60 },
  dataVersion: 1,
  editable: false,
  hidden: true,
  createData: () => ({ asset: null }),
  Component: FileView,
  toText: (d) => d.asset?.name ?? 'File',
  assetRefs: (d) => (d.asset ? [d.asset.id] : [])
})

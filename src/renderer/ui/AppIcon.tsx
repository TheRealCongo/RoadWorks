/**
 * The RoadWorks icon, drawn from the same geometry as build/icon.svg (the "RW" monogram and a dotted road on the
 * RoadWorks teal tile). Its colors are fixed: themes and the accent never change it.
 */
import { useId } from 'react'

const TILE = 'M112,0 H400 A112,112 0 0 1 512,112 V400 A112,112 0 0 1 400,512 H112 A112,112 0 0 1 0,400 V112 A112,112 0 0 1 112,0 Z'

export function AppIcon({ size = 32, title = 'RoadWorks' }: { size?: number; title?: string }): JSX.Element {
  const id = 'ic' + useId().replace(/[^\w-]/g, '')
  return (
    <svg className="app-icon" viewBox="0 0 512 512" width={size} height={size} role="img" aria-label={title} data-icon="roadworks">
      <defs>
        <linearGradient id={`${id}-hl`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.12" />
        </linearGradient>
      </defs>
      <path d={TILE} fill="#0FA3A0" />
      <path d={TILE} fill={`url(#${id}-hl)`} />
      {size >= 24 && (
        <>
          <path d="M84,430 C170,430 150,300 250,300 S330,170 428,96" fill="none" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="13" strokeLinecap="round" strokeDasharray="0.1 26" />
          <circle cx="84" cy="430" r="15" fill="none" stroke="#FFFFFF" strokeWidth="8" />
          <circle cx="428" cy="96" r="15" fill="#FFFFFF" />
        </>
      )}
      <g fill="none" stroke="#FFFFFF" strokeWidth="34" strokeLinejoin="round" strokeLinecap="round">
        <path transform="translate(91.0,160)" d="M17.0,175.0 V17.0 H72 A39.5,39.5 0 0 1 72,96 H17.0 M66,96 L128,175.0" />
        <path transform="translate(245.0,160)" d="M10,17.0 L56,175.0 L88,72 L120,175.0 L166,17.0" />
      </g>
    </svg>
  )
}

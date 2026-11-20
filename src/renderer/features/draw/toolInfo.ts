import { Pen, Highlighter, Eraser, Minus, MoveUpRight, Square, Circle, Diamond, Triangle, Star, Hexagon, Pentagon, MessageSquare, Type, Stamp, type LucideIcon } from 'lucide-react'
import type { Tool } from '../../store/workspace'

/** The name and icon of every tool that draws. The rail, the Shapes flyout and the style bar all read this one table. */
export const TOOL_INFO: Partial<Record<Tool, { name: string; Icon: LucideIcon }>> = {
  pen: { name: 'Pen', Icon: Pen },
  highlighter: { name: 'Highlighter', Icon: Highlighter },
  line: { name: 'Line', Icon: Minus },
  arrow: { name: 'Arrow', Icon: MoveUpRight },
  rect: { name: 'Rectangle', Icon: Square },
  ellipse: { name: 'Ellipse', Icon: Circle },
  diamond: { name: 'Diamond', Icon: Diamond },
  triangle: { name: 'Triangle', Icon: Triangle },
  star: { name: 'Star', Icon: Star },
  hexagon: { name: 'Hexagon', Icon: Hexagon },
  polygon: { name: 'Polygon', Icon: Pentagon },
  callout: { name: 'Callout', Icon: MessageSquare },
  text: { name: 'Text', Icon: Type },
  eraser: { name: 'Eraser', Icon: Eraser },
  stamp: { name: 'Stamp', Icon: Stamp }
}

/** The tools in the Shapes flyout, in the order it lists them. */
export const SHAPE_TOOLS: Tool[] = ['line', 'arrow', 'rect', 'ellipse', 'diamond', 'triangle', 'star', 'hexagon', 'polygon', 'callout']

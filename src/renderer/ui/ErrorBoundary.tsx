import { Component, type ReactNode } from 'react'

interface Props {
  /** Shown instead of the children after a render error. */
  fallback: (error: Error, reset: () => void) => ReactNode
  children: ReactNode
  /** Changing this key clears the error (e.g. a different board or node data). */
  resetKey?: unknown
}

/** Keeps one broken component from blanking the whole window. */
export class ErrorBoundary extends Component<Props, { error: Error | null; key: unknown }> {
  state = { error: null as Error | null, key: this.props.resetKey }

  static getDerivedStateFromError(error: Error): Partial<{ error: Error }> {
    return { error }
  }

  static getDerivedStateFromProps(p: Props, s: { error: Error | null; key: unknown }): Partial<{ error: Error | null; key: unknown }> | null {
    return p.resetKey !== s.key ? { error: null, key: p.resetKey } : null
  }

  componentDidCatch(error: Error): void {
    console.error('RoadWorks view error:', error)
  }

  render(): ReactNode {
    if (this.state.error) return this.props.fallback(this.state.error, () => this.setState({ error: null }))
    return this.props.children
  }
}

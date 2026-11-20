import type { PbApi } from '../shared/api'

declare global {
  interface Window {
    pb: PbApi
  }
}

export {}

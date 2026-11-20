// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { WelcomeTourDialog } from '../../../src/renderer/ui/WhatsNew'
import { DEFAULT_SETTINGS, type AppSettings } from '../../../src/shared/api'

const steps = [
  { heading: 'Pages along the bottom', text: ['The tabs along the bottom.', 'The tabs along the top.'] },
  { heading: 'History', text: ['Bring a board back.'] },
  { heading: 'Connect an AI agent', text: ['Settings → Agents.'] }
]

let setSettings: ReturnType<typeof vi.fn>

beforeEach(() => {
  setSettings = vi.fn(async (patch: Partial<AppSettings>) => ({ ...DEFAULT_SETTINGS, ...patch }))
  ;(window as unknown as { pb: unknown }).pb = { app: { setSettings } }
})
afterEach(cleanup)

function open(): ReturnType<typeof vi.fn> {
  const onClose = vi.fn()
  render(<WelcomeTourDialog tour={{ version: '2.2.0', steps }} onClose={onClose} />)
  return onClose
}

const count = (): string => document.querySelector('.pb-tour-count')!.textContent ?? ''
const button = (name: string): HTMLElement => screen.getByRole('button', { name })

describe('the welcome tour', () => {
  it('pages through its steps with Next and Back, counting them, and records nothing meanwhile', () => {
    open()
    expect(screen.getByRole('dialog', { name: 'Welcome to RoadWorks' })).toBeTruthy()
    expect(count()).toBe('1 of 3')
    expect(screen.getByRole('heading').textContent).toBe('Pages along the bottom')
    expect(screen.getByText('The tabs along the top.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    fireEvent.click(button('Next'))
    expect(count()).toBe('2 of 3')
    expect(screen.getByRole('heading').textContent).toBe('History')
    fireEvent.click(button('Back'))
    expect(count()).toBe('1 of 3')
    expect(setSettings).not.toHaveBeenCalled()
  })

  it('Skip tour records the running version and closes', () => {
    const onClose = open()
    fireEvent.click(button('Next'))
    fireEvent.click(button('Skip tour'))
    expect(setSettings).toHaveBeenCalledWith({ lastSeenVersion: '2.2.0' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('the last step says Get started, which records the running version and closes', () => {
    const onClose = open()
    fireEvent.click(button('Next'))
    fireEvent.click(button('Next'))
    expect(count()).toBe('3 of 3')
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
    expect(setSettings).not.toHaveBeenCalled()
    fireEvent.click(button('Get started'))
    expect(setSettings).toHaveBeenCalledWith({ lastSeenVersion: '2.2.0' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Esc skips it', () => {
    const onClose = open()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(setSettings).toHaveBeenCalledWith({ lastSeenVersion: '2.2.0' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

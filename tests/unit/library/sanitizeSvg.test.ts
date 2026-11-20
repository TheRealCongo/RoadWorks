// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { looksLikeSvg, sanitizeSvg, svgSize } from '../../../src/renderer/features/library/sanitizeSvg'

describe('sanitizeSvg', () => {
  it('keeps normal shapes and their attributes', () => {
    const out = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><rect width="200" height="60" rx="8" fill="#1f8639"/><circle cx="5" cy="5" r="2"/><text x="100" y="38" font-size="24" text-anchor="middle" fill="white">ROADWORKS</text></svg>')
    expect(out).toContain('<rect')
    expect(out).toContain('<circle')
    for (const a of ['viewBox="0 0 200 60"', 'width="200"', 'rx="8"', 'x="100"', 'font-size="24"', 'text-anchor="middle"', 'fill="white"', 'cx="5"']) expect(out).toContain(a)
  })

  it('strips scripts, handlers, foreignObject and javascript links', () => {
    const out = sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script>
      <foreignObject><div>x</div></foreignObject><a href="javascript:alert(3)"><rect onclick="alert(4)" width="1" height="1"/></a></svg>`)
    expect(out).not.toMatch(/script|onload|onclick|foreignObject|javascript:/i)
  })

  it('drops external references but keeps data and pb-asset images', () => {
    const out = sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
      <image href="https://evil.example/x.png" width="1" height="1"/>
      <image href="data:image/png;base64,AAAA" width="1" height="1"/>
      <image xlink:href="pb-asset://abc.png" width="1" height="1"/>
      <rect style="fill:url(https://evil.example/p)" width="1" height="1"/></svg>`)
    expect(out).not.toContain('evil.example')
    expect(out).toContain('data:image/png')
    expect(out).toContain('pb-asset://abc.png')
  })

  it('returns empty for non-SVG input', () => {
    expect(sanitizeSvg('<div>hi</div>')).toBe('')
    expect(sanitizeSvg('')).toBe('')
  })

  it('recognises pasted SVG and its size', () => {
    expect(looksLikeSvg('  <svg viewBox="0 0 4 4"></svg>')).toBe(true)
    expect(looksLikeSvg('<?xml version="1.0"?>\n<svg></svg>')).toBe(true)
    expect(looksLikeSvg('hello <svg>')).toBe(false)
    expect(svgSize('<svg viewBox="0 0 120 80">')).toEqual({ w: 120, h: 80 })
    expect(svgSize('<svg width="30" height="20">')).toEqual({ w: 30, h: 20 })
  })
})

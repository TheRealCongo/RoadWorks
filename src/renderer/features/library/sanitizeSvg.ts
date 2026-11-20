import DOMPurify from 'dompurify'

const SAFE_REF = /^\s*(data:image\/|pb-asset:|#)/i

/**
 * Cleans SVG text for display on a board: no scripts, no foreignObject, no event handlers, no
 * external references (only data: images, pb-asset: files and in-document #ids). Returns '' when
 * nothing usable is left.
 */
export function sanitizeSvg(svg: string): string {
  if (typeof svg !== 'string' || !/<svg[\s>]/i.test(svg)) return ''
  const hook = (node: Element): void => {
    for (const attr of ['href', 'xlink:href']) {
      const v = node.getAttribute(attr)
      if (v !== null && !SAFE_REF.test(v)) node.removeAttribute(attr)
    }
    const style = node.getAttribute('style')
    if (style && /url\s*\(/i.test(style)) node.removeAttribute('style')
  }
  DOMPurify.addHook('afterSanitizeAttributes', hook)
  try {
    const out = DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed', 'use'],
      FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'onfocus', 'onbegin', 'onend'],
      ALLOW_DATA_ATTR: false,
      // DOMPurify checks every attribute value against this (not only links), so it must accept
      // plain values like "200" or "middle": DOMPurify's default plus pb-asset:. The hook above then
      // keeps only board-local href targets (data: images, pb-asset: files, #ids).
      ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|pb-asset):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i
    })
    return /<svg[\s>]/i.test(out) ? out.trim() : ''
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes')
  }
}

/** True when pasted text looks like an SVG document. */
export function looksLikeSvg(text: string): boolean {
  const t = text.trim()
  return /^<svg[\s>]/i.test(t) || /^<\?xml[^>]*>\s*(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(t)
}

/** Width and height an SVG declares (viewBox first), or null. */
export function svgSize(svg: string): { w: number; h: number } | null {
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg)
  if (vb) return { w: parseFloat(vb[1]), h: parseFloat(vb[2]) }
  const w = /<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i.exec(svg)
  const h = /<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i.exec(svg)
  return w && h ? { w: parseFloat(w[1]), h: parseFloat(h[1]) } : null
}

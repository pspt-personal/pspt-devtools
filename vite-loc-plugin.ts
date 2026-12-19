import { relative } from 'node:path'
import { parse } from 'vue/compiler-sfc'
import type { Plugin } from 'vite'
import { DEVTOOLS_CONFIG } from './config'

interface TemplateNode {
  type: number
  tag?: string
  content?: string
  props?: Array<{ name?: string }>
  children?: TemplateNode[]
  branches?: TemplateNode[]
  loc?: {
    start: { line: number; column: number; offset: number }
  }
}

const NATIVE_TAGS = new Set([
  'a', 'abbr', 'address', 'area', 'article', 'aside', 'audio', 'b', 'bdi', 'bdo',
  'blockquote', 'br', 'button', 'canvas', 'caption', 'cite', 'code', 'col',
  'colgroup', 'data', 'datalist', 'dd', 'del', 'details', 'dfn', 'dialog', 'div',
  'dl', 'dt', 'em', 'embed', 'fieldset', 'figcaption', 'figure', 'footer', 'form',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'i', 'iframe',
  'img', 'input', 'ins', 'kbd', 'label', 'legend', 'li', 'main', 'map', 'mark',
  'menu', 'meter', 'nav', 'object', 'ol', 'optgroup', 'option', 'output', 'p',
  'picture', 'pre', 'progress', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'search',
  'section', 'select', 'small', 'source', 'span', 'strong', 'sub', 'summary',
  'sup', 'table', 'tbody', 'td', 'textarea', 'tfoot', 'th', 'thead', 'time', 'tr',
  'track', 'u', 'ul', 'var', 'video', 'wbr',
  'svg', 'g', 'path', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'rect',
  'text', 'tspan', 'textPath', 'defs', 'use', 'symbol', 'clipPath', 'mask',
  'linearGradient', 'radialGradient', 'stop', 'pattern', 'image', 'foreignObject',
])

function findDirectTextLoc(node: TemplateNode): { line: number; col: number } | null {
  if (!node.children?.length) return null

  for (const child of node.children) {
    if (child.type === 2 && child.content && child.content.trim() && child.loc) {
      const leading = child.content.match(/^(\s*)/)?.[1] ?? ''
      const newlines = (leading.match(/\n/g) || []).length
      const lastNewline = leading.lastIndexOf('\n')
      const line = child.loc.start.line + newlines
      const col =
        lastNewline === -1
          ? child.loc.start.column + leading.length
          : leading.length - lastNewline
      return { line, col }
    }

    if (child.type === 5 && child.loc) {
      return { line: child.loc.start.line, col: child.loc.start.column }
    }
  }

  return null
}

export function createLocPlugin(rootDir: string): Plugin {
  const { locAttr, name } = DEVTOOLS_CONFIG

  return {
    name: `${name}:inject-loc`,
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.replace(/\\/g, '/')
      const [filePath, rawQuery] = normalizedId.split('?')

      if (
        !filePath ||
        !filePath.endsWith('.vue') ||
        (rawQuery && /(?:^|&)vue(?:&|$)/.test(rawQuery)) ||
        filePath.includes('/node_modules/') ||
        filePath.includes(`/${name}/`)
      ) {
        return
      }

      try {
        const { descriptor } = parse(code, { filename: filePath })
        if (!descriptor.template || descriptor.template.lang || !descriptor.template.ast) {
          return
        }

        const relPath = relative(rootDir, filePath).replace(/\\/g, '/')
        const insertions: Array<{ offset: number; text: string }> = []

        const walk = (node: TemplateNode) => {
          if (
            node.type === 1 &&
            node.tag &&
            NATIVE_TAGS.has(node.tag) &&
            node.loc &&
            !node.props?.some((p) => p.name === locAttr)
          ) {
            const start = node.loc.start.offset
            const insertAt = start + 1 + node.tag.length

            if (code.slice(start, insertAt).toLowerCase() === `<${node.tag.toLowerCase()}`) {
              const { line, column } = node.loc.start
              const textLoc = findDirectTextLoc(node)
              const locValue = textLoc
                ? `${relPath}:${line}:${column}|${textLoc.line}:${textLoc.col}`
                : `${relPath}:${line}:${column}`

              insertions.push({
                offset: insertAt,
                text: ` ${locAttr}="${locValue}"`,
              })
            }
          }

          node.children?.forEach(walk)
          node.branches?.forEach(walk)
        }

        walk(descriptor.template.ast as unknown as TemplateNode)

        if (!insertions.length) return

        insertions.sort((a, b) => b.offset - a.offset)
        let output = code
        for (const item of insertions) {
          output = output.slice(0, item.offset) + item.text + output.slice(item.offset)
        }

        return { code: output, map: null }
      } catch {
        return
      }
    },
  }
}

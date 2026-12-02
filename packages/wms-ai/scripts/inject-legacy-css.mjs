#!/usr/bin/env node
/**
 * Legacy-compat CSS injection for dsh client bundles.
 *
 * The dynamic client bundle carries its stylesheet text through
 * `meta: () => ({ stylesheets: { <path>: { text } } })`, which only dsh
 * renderers NEWER than 0.2.2-rc.5 consume. Official 0.2.2-rc.5 desktop
 * renderers instead expect each bundle to self-inject a <style> tag inside
 * its factory (deduped by `style[data-plugin-css="<pkg>/<path>"]`).
 *
 * This script rewrites a built lib/client.js so BOTH mechanisms exist:
 * the meta.stylesheets record stays untouched, and an official-pattern
 * self-injection block is inserted at the end of the factory body.
 * Idempotent: re-running detects the existing block and leaves the file as is.
 *
 * Usage: node inject-legacy-css.mjs <path-to-lib/client.js>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const file = process.argv[2]
if (file === undefined) {
  console.error('usage: node inject-legacy-css.mjs <lib/client.js>')
  process.exit(1)
}
let code = readFileSync(file, 'utf8')

if (code.includes('data-plugin-css')) {
  console.log(`[inject-legacy-css] ${file}: block already present, skipping`)
  process.exit(0)
}

const anchor = code.indexOf('stylesheets:{')
if (anchor < 0) {
  console.error(`[inject-legacy-css] ${file}: no meta.stylesheets record found`)
  process.exit(1)
}
const textMarker = 'text:context=>`'
const t0 = code.indexOf(textMarker, anchor)
if (t0 < 0) {
  console.error(`[inject-legacy-css] ${file}: stylesheet text is not a plain template literal (asset refs?)`)
  process.exit(1)
}
const cssStart = t0 + textMarker.length
const cssEnd = code.indexOf('`', cssStart)
if (cssEnd < 0) {
  console.error(`[inject-legacy-css] ${file}: unterminated stylesheet template literal`)
  process.exit(1)
}
const css = code.slice(cssStart, cssEnd)
if (css.includes('url(') || css.includes('${')) {
  console.error(`[inject-legacy-css] ${file}: stylesheet uses url()/interpolation; needs context.asset — not supported by this script`)
  process.exit(1)
}

const returnNeedle = 'return module.exports'
const returnAt = code.indexOf(returnNeedle)
if (returnAt < 0 || code.indexOf(returnNeedle, returnAt + 1) >= 0) {
  console.error(`[inject-legacy-css] ${file}: expected exactly one factory return`)
  process.exit(1)
}

// Stylesheet key, from the meta record: "<path>": -> {text...}
const keyMatch = /(?:^|[,{])("([^"]+)"):\{text:/.exec(code.slice(anchor, cssStart))
if (keyMatch === null) {
  console.error(`[inject-legacy-css] ${file}: cannot read stylesheet key`)
  process.exit(1)
}
const tagId = (process.env.DSH_PLUGIN_NAME ?? JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).name) + '/' + keyMatch[2]
const pluginName = process.env.DSH_PLUGIN_NAME ?? JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).name

const escapeTemplate = (value) => value.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${')
const block = [
  `if(typeof document!=='undefined'&&document.querySelector('style[data-plugin-css='+JSON.stringify('${tagId}')+']')===null){`,
  `const tag=document.createElement('style');`,
  `tag.dataset.plugin='${pluginName}';`,
  `tag.dataset.pluginCss='${tagId}';`,
  `tag.textContent=\`${escapeTemplate(css)}\`;`,
  `document.head.appendChild(tag);`,
  `}`,
].join('')

code = code.slice(0, returnAt) + block + code.slice(returnAt)
writeFileSync(file, code)
console.log(`[inject-legacy-css] ${file}: injected ${css.length} bytes of CSS under tag ${tagId}`)

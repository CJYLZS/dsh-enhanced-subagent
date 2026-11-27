/**
 * The custom properties the client half styles with.
 *
 * Both halves draw with inline styles and the client bundle has no stylesheet of
 * its own, so a token name is the only thing between a theme and a colour. A
 * name the theme does not define leaves the declaration invalid — and with a
 * fallback written beside it, the fallback is what renders, which is how a page
 * ends up black on black in one palette and correct in the other. So: every name
 * is a `--dsw-*` theme token, none carries a fallback, and the list is two-way —
 * a new name is a deliberate edit here, and a name the sources stop using is an
 * entry to delete.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, it } from 'node:test'

/** Theme tokens the client half may reference, sorted. */
const ALLOWED = [
  '--dsw-alias-bg-layer-3',
  '--dsw-alias-border-l2',
  '--dsw-alias-border-l4',
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-label-tertiary',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-warn-primary',
  '--dsw-alias-state-warn-secondary',
  '--dsw-radius-md',
] as const

/** Where the client half's source lives. */
const SOURCE = 'src/client'

/**
 * Every source file under the client half.
 * @returns absolute paths, in directory order.
 */
function sources(): string[] {
  const found: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry)
      if (statSync(path).isDirectory()) walk(path)
      else found.push(path)
    }
  }
  walk(resolve(SOURCE))
  return found
}

/**
 * The tokens one source references, with what follows each name in the `var()`.
 * @param text - the file's contents.
 * @returns the name and the remainder of the call for every reference.
 */
function references(text: string): { name: string; rest: string }[] {
  return [...text.matchAll(/var\((--[a-z0-9-]+)([^)]*)\)/gu)].map(match => ({
    name: match[1] ?? '',
    rest: (match[2] ?? '').trim(),
  }))
}

describe('client styling', () => {
  it('ships no stylesheet, because the bundle has no pipeline to load one', () => {
    for (const path of sources()) {
      assert.equal(/\.css$/u.test(path), false, `${relative(resolve('.'), path)} is a stylesheet`)
    }
  })

  it('styles with theme tokens only', () => {
    for (const path of sources()) {
      for (const reference of references(readFileSync(path, 'utf8'))) {
        assert.ok(
          ALLOWED.includes(reference.name as (typeof ALLOWED)[number]),
          `${relative(resolve('.'), path)}: ${reference.name} is not a theme token`,
        )
      }
    }
  })

  it('writes no fallback, so a missing token cannot pass as a colour', () => {
    for (const path of sources()) {
      for (const reference of references(readFileSync(path, 'utf8'))) {
        assert.equal(reference.rest, '', `${relative(resolve('.'), path)}: ${reference.name} falls back to ${reference.rest}`)
      }
    }
  })

  it('writes no literal colour anywhere in the client half', () => {
    for (const path of sources()) {
      const text = readFileSync(path, 'utf8')
      assert.equal(/#[0-9a-f]{3,8}\b/iu.test(text), false, `${relative(resolve('.'), path)} carries a literal colour`)
      assert.equal(/\brgba?\(/u.test(text), false, `${relative(resolve('.'), path)} carries an rgb() colour`)
    }
  })

  it('still uses every listed token', () => {
    const used = new Set(sources().flatMap(path => references(readFileSync(path, 'utf8')).map(reference => reference.name)))
    for (const name of ALLOWED) assert.ok(used.has(name), `${name} is listed but no longer used`)
  })
})

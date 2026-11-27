/**
 * The two identifiers are pinned to the files that actually decide them.
 *
 * The settings namespace is whatever `cordis.patch.yml` calls the entry, and the
 * bundle id is whatever `package.json` calls the package. Both were hand-copied
 * constants before this test existed, and either mistake reads as "the settings
 * page never appears" with nothing in a log to explain it.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { PLUGIN_ID, SETTINGS_NAMESPACE } from '../src/client/ids.ts'

/** The repository file at a path relative to this test. */
function read(relative: string): string {
  return readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')
}

describe('plugin identifiers', () => {
  it('takes the settings namespace from the profile entry id', () => {
    const entryIds = [...read('cordis.patch.yml').matchAll(/^\s*-\s*id:\s*(\S+)\s*$/gmu)].map(match => match[1])
    assert.deepEqual(entryIds, [SETTINGS_NAMESPACE])
  })

  it('takes the bundle id from the package name', () => {
    const pkg = JSON.parse(read('package.json')) as { name: string }
    assert.equal(PLUGIN_ID, pkg.name)
  })

  it('keeps the two different, because one of them is not the other', () => {
    assert.notEqual(PLUGIN_ID, SETTINGS_NAMESPACE)
  })
})

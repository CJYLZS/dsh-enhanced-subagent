/**
 * The built artifacts, checked against the two facts a wrong build breaks.
 *
 * The client bundle's registration id is the package name: the harness keys
 * every client boot row by `name`, matches the script's
 * `window.__ModuleLoader__.load({ id })` against that key, and a bundle
 * registering anything else has executed without registering the row — the whole
 * entry fails to activate, with the boot report as the only trace.
 *
 * The host artifact keeps exporting the plugin surface the loader and the
 * settings shell read: `apply` mounts the plugin, `name` identifies the entry,
 * `inject` declares its services, and `Config` is the schema the settings form is
 * built from.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import { runInNewContext } from 'node:vm'
import { PLUGIN_ID } from '../src/client/ids.ts'

/**
 * Escape one literal for use inside a regular expression.
 * @param text - the literal.
 * @returns the same text, regex-safe.
 */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

/** The package manifest the boot row is keyed by. */
const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { name: string }

describe('client artifact', () => {
  it('registers the package name the boot row is keyed by', () => {
    const bundle = readFileSync(resolve('lib/client.js'), 'utf8')
    const registrations: { id: string }[] = []
    runInNewContext(bundle, {
      window: {
        __ModuleLoader__: {
          load: (registration: { id: string }) => {
            registrations.push(registration)
          },
        },
      },
    })
    assert.equal(registrations.length, 1, 'one bundle registers exactly once')
    assert.equal(
      registrations[0]?.id,
      pkg.name,
      'the registration id must be the package name, or the harness row never resolves',
    )
    assert.equal(registrations[0]?.id, PLUGIN_ID)
  })

  it('carries the loader banner in the form the client module system expects', () => {
    const bundle = readFileSync(resolve('lib/client.js'), 'utf8')
    // The bundler re-formats these lines, so the shape is matched rather than the
    // exact text: an id and a factory under the loader, and a factory that
    // returns its exports instead of leaving `module` as a free variable.
    assert.match(bundle, /window\.__ModuleLoader__\.load\(\{/u, 'the bundle does not call the module loader')
    assert.match(
      bundle,
      new RegExp(`id:\\s*${escapeRegExp(JSON.stringify(pkg.name))}\\s*,`, 'u'),
      'the bundle does not register under the package name',
    )
    assert.match(bundle, /factory:\s*\(require\)\s*=>\s*\{/u, 'the bundle does not open the loader factory')
    assert.match(bundle, /return module\.exports;/u, 'the bundle does not close the loader factory')
  })
})

describe('host artifact', () => {
  it('still exports the plugin surface', async () => {
    const artifact = await import('../lib/index.js') as Record<string, unknown>
    for (const name of ['apply', 'inject', 'name', 'Config']) {
      assert.notEqual(artifact[name], undefined, `the host artifact no longer exports ${name}`)
    }
    assert.equal(artifact.name, 'enhanced-subagent')
    assert.deepEqual(artifact.inject, ['tools', 'systemPrompt', 'agents', 'subagents'])
  })
})

/**
 * Host-only build.
 *
 * This plugin is a host-side function plugin: it registers tools, one prompt
 * section, and one runtime-context contribution. There is no client half, so the
 * build is a single ESM library.
 *
 * `@deepseek-ai/*` specifiers stay external: the profile resolves them, and a
 * bundled second copy of `@deepseek-ai/dsh-session` would carry its own
 * module-level plugin-record committer, which throws on first use.
 */
import { defineConfig } from 'tsdown'

/** Host-side specifiers the profile resolves at runtime. */
const HOST_EXTERNALS = /^@deepseek-ai\//

export default defineConfig({
  entry: ['src/index.ts'],
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2022',
  fixedExtension: false,
  dts: false,
  clean: true,
  sourcemap: true,
  deps: {
    neverBundle: (specifier: string) => HOST_EXTERNALS.test(specifier),
  },
})

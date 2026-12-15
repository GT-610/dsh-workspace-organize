/**
 * Point the development dependencies at one DSH release line.
 *
 * One source serves DSH 0.2.2 and 0.3.0; `package.json` pins the line the
 * committed `dist/` is built with, and CI re-targets the sources at the newer
 * line before installing. Three surfaces differ beyond version numbers:
 *
 * - `@deepseek-ai/dsh-client-ui-session-status` exists from 0.2.3 on. Before
 *   that, the Session status hook is declared by ui-session and
 *   `types/session-status-compat.d.ts` stands in for the missing package.
 * - Cordis is versioned separately from DSH: 0.2.x ships 4.1, 0.3.x ships 4.2,
 *   and the root copy must match the one the client packages resolve or their
 *   `declare module '@deepseek-ai/cordis'` augmentations land elsewhere.
 * - React follows the shell: the 0.2 line runs React 18 and the 0.3 line runs
 *   React 19, so the copy installed here is the runtime the matching shell
 *   actually provides.
 *
 * Usage: `node scripts/switch-dsh-version.mjs 0.3.0-rc.2 [--cordis '~4.2.0']`
 *
 * Then run `pnpm install --no-frozen-lockfile`. Restoring is up to git:
 * `git checkout package.json pnpm-lock.yaml`.
 */
import { readFile, writeFile } from 'node:fs/promises'

/** Cordis range each supported DSH minor line ships, keyed `major.minor`. */
const CORDIS_BY_MINOR = {
  '0.2': '~4.1.0',
  '0.3': '~4.2.0',
}

/** React line each supported DSH minor runs, keyed `major.minor`. */
const REACT_BY_MINOR = {
  '0.2': {
    react: '^18.3.1',
    'react-dom': '^18.3.1',
    '@types/react': '~18.3.1',
    '@types/react-dom': '~18.3.0',
  },
  '0.3': {
    react: '^19.3.1',
    'react-dom': '^19.3.1',
    '@types/react': '~19.3.0',
    '@types/react-dom': '~19.3.0',
  },
}

/** Package that hosts the Session status hook from {@link SESSION_STATUS_SINCE}. */
const SESSION_STATUS = '@deepseek-ai/dsh-client-ui-session-status'

/** First DSH release that publishes {@link SESSION_STATUS}. */
const SESSION_STATUS_SINCE = [0, 2, 3]

/** Prefix of the SDK packages that share the DSH version. */
const SDK_PREFIX = '@deepseek-ai/dsh-'

/**
 * Parse the numeric part of a release.
 * @param version - a semver string such as `0.3.0-rc.2`.
 * @returns its `[major, minor, patch]` numbers.
 */
function release(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (match === null) throw new Error(`not a semver release: ${version}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/**
 * Whether a release is at or after a floor.
 * @param version - release tuple to test.
 * @param floor - release tuple to compare against.
 * @returns whether `version` sorts at or after `floor`.
 */
function atLeast([major, minor, patch], [floorMajor, floorMinor, floorPatch]) {
  if (major !== floorMajor) return major > floorMajor
  if (minor !== floorMinor) return minor > floorMinor
  return patch >= floorPatch
}

const args = process.argv.slice(2)
const target = args[0]
if (target === undefined || target.startsWith('-')) {
  throw new Error('usage: node scripts/switch-dsh-version.mjs <dsh version> [--cordis <range>]')
}
const cordisFlag = args.indexOf('--cordis')
const version = release(target)
const minor = `${version[0]}.${version[1]}`
const cordis = cordisFlag === -1
  ? CORDIS_BY_MINOR[minor]
  : args[cordisFlag + 1]
if (cordis === undefined) {
  throw new Error(`no Cordis mapping for DSH ${target}; pass --cordis <range> and add the line to CORDIS_BY_MINOR`)
}
const react = REACT_BY_MINOR[minor]
if (react === undefined) {
  throw new Error(`no React mapping for DSH ${target}; add the line to REACT_BY_MINOR`)
}

const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const dependencies = new Map(Object.entries(manifest.devDependencies ?? {}))
for (const name of dependencies.keys()) {
  if (name === '@deepseek-ai/cordis') dependencies.set(name, cordis)
  else if (name.startsWith(SDK_PREFIX)) dependencies.set(name, target)
  else if (name in react) dependencies.set(name, react[name])
}
if (atLeast(version, SESSION_STATUS_SINCE)) dependencies.set(SESSION_STATUS, target)
else dependencies.delete(SESSION_STATUS)
manifest.devDependencies = Object.fromEntries(
  [...dependencies].toSorted(([left], [right]) => left.localeCompare(right)),
)
await writeFile('package.json', `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

console.log(`package.json now targets DSH ${target} (cordis ${cordis}, react ${react.react})`)
console.log('Next: pnpm install --no-frozen-lockfile')

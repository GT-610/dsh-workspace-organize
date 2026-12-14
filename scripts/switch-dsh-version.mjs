/**
 * Point the development dependencies at one DSH release line.
 *
 * The plugin supports two DSH releases from one source: `package.json` pins the
 * dependencies of the line the committed `dist/` is built with (currently
 * 0.2.2), and CI re-targets them at the newer line before installing. The two
 * surfaces differ in more than version numbers, so the mapping lives here
 * instead of in the workflow:
 *
 * - `@deepseek-ai/dsh-client-ui-session-status` exists from 0.2.3 on. Before
 *   that, the Session status hook is declared by ui-session and the plugin's
 *   `types/session-status-compat.d.ts` stands in for the missing package.
 * - The shared Cordis package is versioned separately from DSH. 0.2.x ships
 *   4.1, 0.3.x ships 4.2, and the root copy has to match the one the client
 *   packages resolve or their `declare module '@deepseek-ai/cordis'`
 *   augmentations land on a different declaration file.
 *
 * Usage: `node scripts/switch-dsh-version.mjs 0.3.0-rc.1 [--cordis '~4.2.0']`
 *
 * Run `pnpm install --no-frozen-lockfile` afterwards. Nothing restores the
 * manifest: use `git checkout package.json pnpm-lock.yaml` when done.
 */
import { readFile, writeFile } from 'node:fs/promises'

/** Cordis range each supported DSH minor line ships, keyed `major.minor`. */
const CORDIS_BY_MINOR = {
  '0.2': '~4.1.0',
  '0.3': '~4.2.0',
}

/** First DSH release that publishes the Session status as its own package. */
const SESSION_STATUS_SINCE = [0, 2, 3]

/** The package that hosts the Session status hook from {@link SESSION_STATUS_SINCE}. */
const SESSION_STATUS_PACKAGE = '@deepseek-ai/dsh-client-ui-session-status'

/** Locale suffix of the SDK packages this script rewrites. */
const SDK_PREFIX = '@deepseek-ai/dsh-'

/**
 * Parse the numeric part of a release.
 * @param version - a semver string such as `0.3.0-rc.1`.
 * @returns its `[major, minor, patch]` numbers.
 */
function numbers(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (match === null) throw new Error(`not a semver release: ${version}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/**
 * Compare two `[major, minor, patch]` triples.
 * @param left - first triple.
 * @param right - second triple.
 * @returns a negative, zero, or positive number as `left` sorts before, with, or after `right`.
 */
function compare(left, right) {
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/**
 * Insert one key into an object at its alphabetical place among the SDK keys.
 * @param entries - the object's entries, in their current order.
 * @param key - the SDK key to insert.
 * @param value - its version specifier.
 * @returns a new entry list with the SDK keys sorted and the rest untouched.
 */
function withSdkKey(entries, key, value) {
  const sdk = new Map(entries.filter(([name]) => name.startsWith('@deepseek-ai/')))
  sdk.set(key, value)
  const sorted = [...sdk].toSorted(([left], [right]) => left.localeCompare(right))
  const result = []
  for (const [name, specifier] of entries) {
    if (!name.startsWith('@deepseek-ai/')) result.push([name, specifier])
    else if (result.every(([seen]) => !seen.startsWith('@deepseek-ai/'))) result.push(...sorted)
  }
  return result
}

const args = process.argv.slice(2)
const target = args[0]
if (target === undefined || target.startsWith('-')) {
  throw new Error('usage: node scripts/switch-dsh-version.mjs <dsh version> [--cordis <range>]')
}
const cordisFlag = args.indexOf('--cordis')
const [major, minor] = numbers(target)
const cordis = cordisFlag === -1
  ? CORDIS_BY_MINOR[`${major}.${minor}`]
  : args[cordisFlag + 1]
if (cordis === undefined) {
  throw new Error(`no Cordis mapping for DSH ${target}; pass --cordis <range> and add the line to CORDIS_BY_MINOR`)
}
const wantsSessionStatus = compare(numbers(target), SESSION_STATUS_SINCE) >= 0

const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const devDependencies = Object.entries(manifest.devDependencies ?? {})
let entries = devDependencies.map(([name, specifier]) => [
  name,
  name.startsWith(SDK_PREFIX) ? target : specifier,
])
entries = entries.map(([name, specifier]) => [
  name,
  name === '@deepseek-ai/cordis' ? cordis : specifier,
])
entries = wantsSessionStatus
  ? withSdkKey(entries, SESSION_STATUS_PACKAGE, target)
  : entries.filter(([name]) => name !== SESSION_STATUS_PACKAGE)

manifest.devDependencies = Object.fromEntries(entries)
await writeFile('package.json', `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

console.log(`package.json now targets DSH ${target} (cordis ${cordis})`)
console.log(wantsSessionStatus
  ? `${SESSION_STATUS_PACKAGE} is pinned to ${target}`
  : `${SESSION_STATUS_PACKAGE} is absent; types/session-status-compat.d.ts stands in for it`)
console.log('Next: pnpm install --no-frozen-lockfile')

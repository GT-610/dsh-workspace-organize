/**
 * Point the development dependencies at one supported DSH release line.
 *
 * One source serves DSH 0.3 and 0.4; `package.json` pins the 0.3 line the
 * committed `dist/` is built with, and CI re-targets the sources at the 0.4
 * line before installing. Two surfaces change beyond the version numbers:
 *
 * - Cordis is versioned separately from DSH: 0.3.x ships 4.2 and 0.4.x ships
 *   Cordis 4.2.2 prereleases, and the root copy must match the one the client
 *   packages resolve or their `declare module '@deepseek-ai/cordis'`
 *   augmentations land elsewhere.
 * - React follows the shell: both lines run React 19, so the copy installed
 *   here is the runtime the matching shell actually provides.
 *
 * Usage: `node scripts/switch-dsh-version.mjs 0.4.0-alpha.1 [--cordis '~4.2.2-alpha.3']`
 *
 * Then run `pnpm install --no-frozen-lockfile`. Restoring is up to git:
 * `git checkout package.json pnpm-lock.yaml`.
 */
import { readFile, writeFile } from 'node:fs/promises'

/** Cordis range each supported DSH minor line ships, keyed `major.minor`. */
const CORDIS_BY_MINOR = {
  '0.3': '~4.2.0',
  '0.4': '~4.2.2-alpha.3',
}

/** React line each supported DSH minor runs, keyed `major.minor`. */
const REACT_BY_MINOR = {
  '0.3': {
    react: '^19.3.1',
    'react-dom': '^19.3.1',
    '@types/react': '~19.3.0',
    '@types/react-dom': '~19.3.0',
  },
  '0.4': {
    react: '^19.3.1',
    'react-dom': '^19.3.1',
    '@types/react': '~19.3.0',
    '@types/react-dom': '~19.3.0',
  },
}

/** Prefix of the SDK packages that share the DSH version. */
const SDK_PREFIX = '@deepseek-ai/dsh-'

/**
 * Parse the `major.minor` line of a release.
 * @param version - a semver string such as `0.4.0-alpha.1`.
 * @returns its `major.minor` key.
 */
function line(version) {
  const match = /^(\d+)\.(\d+)\.\d+/.exec(version)
  if (match === null) throw new Error(`not a semver release: ${version}`)
  return `${match[1]}.${match[2]}`
}

const args = process.argv.slice(2)
const target = args[0]
if (target === undefined || target.startsWith('-')) {
  throw new Error('usage: node scripts/switch-dsh-version.mjs <dsh version> [--cordis <range>]')
}
const cordisFlag = args.indexOf('--cordis')
const minor = line(target)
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
manifest.devDependencies = Object.fromEntries(
  [...dependencies].toSorted(([left], [right]) => left.localeCompare(right)),
)
await writeFile('package.json', `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

console.log(`package.json now targets DSH ${target} (cordis ${cordis}, react ${react.react})`)
console.log('Next: pnpm install --no-frozen-lockfile')

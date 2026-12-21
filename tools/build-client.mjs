/**
 * Dependency-free browser modules need transpilation into one self-contained factory,
 * not a bundled third-party graph.
 *
 * The emit goes through the project's own `tsc` command rather than the
 * compiler's JavaScript API: TypeScript 7 ships a native compiler whose package
 * no longer exports that API (its main entry answers only the version), while
 * the `tsc` command and the CommonJS emit it produces are the same on 6 and 7.
 */
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = new URL('../', import.meta.url)
const SOURCE_DIR = new URL('src/client/', ROOT)
const OUTPUT = new URL('dist/client.js', ROOT)
const METADATA = new URL('package.json', ROOT)
const ENTRY_SPECIFIER = './index.js'
const ENCODING = 'utf8'
const RUNTIME_IMPORT = 'client bundle must not contain unexpected runtime imports'
/** Prefix of the throwaway directory holding the emit config and output; removed after every build. */
const SCRATCH_PREFIX = 'dsh-provider-extra-client-'
/** Emit settings matching the browser loader: CommonJS factory modules, no ambient Node types. */
const COMPILER_OPTIONS = {
  target: 'es2023',
  module: 'commonjs',
  rewriteRelativeImportExtensions: true,
  strict: true,
  skipLibCheck: true,
  types: [],
  noEmitOnError: true,
  // Each file must stand alone so modules stay decoupled behind explicit exports.
  isolatedModules: true,
}
/**
 * A CommonJS emit spells every runtime import, re-export, and dynamic import as
 * a require call, and erases type-only imports, so inspecting those calls enforces
 * both the internal module graph and the external no-runtime-import contract.
 */
const RUNTIME_REQUIRE = /\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/gu
/** The loader supplies these shared modules; anything else would not resolve in the browser. */
const ALLOWED_RUNTIME_MODULES = new Set(['react'])

/** The project's own `tsc` entry, so the build uses the pinned compiler and never a global one. */
function projectCompiler() {
  const require = createRequire(import.meta.url)
  const manifestPath = require.resolve('typescript/package.json')
  const manifest = require(manifestPath)
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.tsc
  if (typeof bin !== 'string') throw new Error('typescript declares no tsc command')
  return join(dirname(manifestPath), bin)
}

/** Verify every compiled require resolves either internally or to an explicit browser global. */
function validateModuleRequires(compiled, internalSpecifiers) {
  for (const match of compiled.matchAll(RUNTIME_REQUIRE)) {
    const id = match[2]
    if (!internalSpecifiers.has(id) && !ALLOWED_RUNTIME_MODULES.has(id))
      throw new Error(`${RUNTIME_IMPORT}; found require(${JSON.stringify(id)})`)
  }
}

/** Assemble compiled CommonJS client modules into one self-contained loader factory. */
function wrapClientBundle(packageName, modules) {
  const entries = modules
    .map(
      ({ specifier, compiled }) => `${JSON.stringify(specifier)}(require,exports){\n${compiled}\n}`,
    )
    .join(',\n')
  return (
    'window.__ModuleLoader__.load({id:' +
    JSON.stringify(packageName) +
    ',factory(require){\n' +
    'const modules={\n' +
    entries +
    '\n};\n' +
    'const cache=Object.create(null);\n' +
    'function load(id){\n' +
    'if(Object.hasOwn(cache,id))return cache[id].exports;\n' +
    'if(!Object.hasOwn(modules,id))return require(id);\n' +
    'const mod={exports:{}};\n' +
    'cache[id]=mod;\n' +
    'modules[id](load,mod.exports);\n' +
    'return mod.exports;\n' +
    '}\n' +
    `return load(${JSON.stringify(ENTRY_SPECIFIER)});\n` +
    '}});\n'
  )
}

const scratch = await mkdtemp(join(tmpdir(), SCRATCH_PREFIX))
try {
  const config = join(scratch, 'tsconfig.json')
  const outDir = join(scratch, 'out')
  const sourceDir = fileURLToPath(SOURCE_DIR)
  const sourceFiles = (await readdir(sourceDir)).filter((name) => name.endsWith('.ts')).sort()
  if (!sourceFiles.includes('index.ts')) throw new Error('src/client/index.ts is missing')
  await writeFile(
    config,
    JSON.stringify({
      compilerOptions: { ...COMPILER_OPTIONS, rootDir: sourceDir, outDir },
      files: sourceFiles.map((name) => join(sourceDir, name)),
    }),
    ENCODING,
  )
  execFileSync(process.execPath, [projectCompiler(), '-p', config], { stdio: 'inherit' })
  const moduleNames = sourceFiles.map((name) => name.replace(/\.ts$/u, '.js'))
  const internalSpecifiers = new Set(moduleNames.map((name) => `./${name}`))
  const modules = await Promise.all(
    moduleNames.map(async (name) => {
      const compiled = await readFile(join(outDir, name), ENCODING)
      validateModuleRequires(compiled, internalSpecifiers)
      return { specifier: `./${name}`, compiled }
    }),
  )
  const metadata = JSON.parse(await readFile(METADATA, ENCODING))
  await mkdir(new URL('dist/', ROOT), { recursive: true })
  await writeFile(OUTPUT, wrapClientBundle(metadata.name, modules), ENCODING)
} finally {
  // The scratch path comes from mkdtemp above, never from input, so removing it cannot reach other files.
  await rm(scratch, { recursive: true, force: true })
}

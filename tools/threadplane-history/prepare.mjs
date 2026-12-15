// Build a separate diagnostic consumer. Never rewrite the stock lock or admission rules.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = resolve(here, '../..');
const app = join(repo, 'apps/threadplane');
const [output, checkout] = process.argv.slice(2);
if (!output || !checkout) throw Error('Usage: node prepare.mjs NEW_DIRECTORY BUILT_SDK_CHECKOUT');
const root = resolve(output),
  sdk = resolve(checkout);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const save = (name, data) => writeFileSync(join(root, name), JSON.stringify(data, null, 2) + '\n');
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const revision = (cwd) => execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
mkdirSync(root);
const { dependencies, devDependencies } = read(join(app, 'package.json'));
for (const name of Object.keys(dependencies)) {
  if (name.startsWith('@threadplane/') || name === '@chat-ui-bench/contract') delete dependencies[name];
}
const packages = {};
let version;
for (const name of ['core', 'content', 'angular', 'langgraph', 'telemetry', 'a2ui']) {
  const dir = join(sdk, 'dist/libs', name);
  const pkg = read(join(dir, 'package.json'));
  version ??= pkg.version;
  if (
    pkg.name !== '@threadplane/' + name ||
    pkg.version !== version ||
    pkg.version !== read(join(sdk, 'libs', name, 'package.json')).version
  )
    throw Error('SDK build mismatch: ' + name);
  const filename = execFileSync('npm', ['pack', dir, '--offline', '--silent', '--ignore-scripts'], {
    cwd: root,
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .at(-1);
  packages[pkg.name] = { version, sha256: hash(join(root, filename)) };
  dependencies[pkg.name] = 'file:./' + filename;
}
dependencies['@cacheplane/partial-markdown'] = read(join(sdk, 'dist/libs/angular/package.json')).dependencies[
  '@cacheplane/partial-markdown'
];
const { playwright } = read(join(repo, 'package.json')).devDependencies;
save('package.json', {
  name: 'threadplane-history-diagnostic',
  private: true,
  type: 'module',
  dependencies,
  devDependencies: { ...devDependencies, playwright, 'axe-core': '4.14.1', '@types/node': '24.10.1' },
});
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit' });
run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline']);
cpSync(join(repo, 'packages/contract/src'), join(root, 'contract/src'), { recursive: true });
const base = read(join(repo, 'tsconfig.base.json'));
save('contract/tsconfig.json', {
  ...base,
  compilerOptions: { ...base.compilerOptions, rootDir: 'src', outDir: 'dist', types: ['node'] },
  include: ['src/**/*.ts'],
  exclude: ['src/**/*.test.ts'],
});
run('node', ['node_modules/typescript/bin/tsc', '-p', 'contract/tsconfig.json']);
const config = read(join(app, 'tsconfig.json'));
config.compilerOptions.paths = { '@chat-ui-bench/contract': ['./contract/dist/index'] };
save('tsconfig.json', config);
for (const name of [
  'angular.json',
  'tsconfig.app.json',
  'src/index.html',
  'src/replay-transport.ts',
  'src/sse.ts',
  'src/capture-buffer.ts',
]) {
  cpSync(join(app, name), join(root, name));
}
const diff = execFileSync('git', ['diff', 'HEAD', '--', 'libs'], { cwd: sdk });
save('inputs.json', {
  sdk: revision(sdk),
  sdkDiff: diff.length ? createHash('sha256').update(diff).digest('hex') : null,
  bench: revision(repo),
  packages,
  lock: hash(join(root, 'package-lock.json')),
});
console.log('Prepared', root, version);

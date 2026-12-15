import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const cwd = resolve(process.argv[2]);
for (const name of ['main.ts', 'rows.ts', 'styles.css']) {
  copyFileSync(new URL(name, import.meta.url), join(cwd, 'src', name));
}
execFileSync(
  process.execPath,
  ['node_modules/@angular/cli/bin/ng.js', 'build', 'threadplane', '--configuration', 'production'],
  { cwd, stdio: 'inherit' }
);

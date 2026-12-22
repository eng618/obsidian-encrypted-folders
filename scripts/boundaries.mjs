import { readFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';

import { Glob, Transpiler } from 'bun';

const parser = new Transpiler({ loader: 'ts' });
const checked = new Set();
function visit(file, stack = []) {
  if (stack.includes(file)) throw new Error(`Circular dependency: ${[...stack, file].join(' -> ')}`);
  if (checked.has(file)) return;
  const source = readFileSync(file, 'utf8');
  for (const { path } of parser.scanImports(source)) {
    if (!path.startsWith('.') && !path.startsWith('@/')) continue;
    const target = relative(
      '.',
      resolve(dirname(file), path.startsWith('@/') ? resolve('src', path.slice(2)) : path),
    ).replaceAll('\\', '/');
    if (file.startsWith('src/services/') && target.startsWith('src/ui/'))
      throw new Error(`UI dependency in ${file}: ${path}`);
    visit(target.endsWith('.ts') ? target : target + '.ts', [...stack, file]);
  }
  checked.add(file);
}
for (const file of new Glob('src/**/*.ts').scanSync('.')) if (!file.startsWith('src/test/')) visit(file);
visit('main.ts');

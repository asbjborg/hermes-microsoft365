import { build } from 'esbuild';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isBuiltin } from 'node:module';
import manifest from '../package.json' with { type: 'json' };

process.chdir(join(import.meta.dirname, '..'));
const upstream = '@softeria/ms-365-mcp-server';
const source = 'node_modules/' + upstream;
const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
const pkg = path => JSON.parse(read(path + '/package.json'));
for (const [name, version] of Object.entries(manifest.dependencies)) {
  if (pkg('node_modules/' + name).version !== version) throw Error('Wrong version of ' + name);
}
const out = 'runtime/dist';
mkdirSync(out + '/apps', { recursive: true });
const optional = Object.keys(pkg(source).optionalDependencies);
const { metafile } = await build({
  entryPoints: ['scripts/sdk.mjs', source + '/dist/index.js'],
  outdir: out, entryNames: '[name]', outExtension: { '.js': '.mjs' },
  platform: 'node', target: 'node24', format: 'esm', bundle: true,
  metafile: true, minifyWhitespace: true, legalComments: 'eof',
  external: optional,
  banner: { js: "import { createRequire as runtimeRequire } from 'node:module'; const require = runtimeRequire(import.meta.url);" }
});
const packages = new Set([source]);
for (const output of Object.values(metafile.outputs)) {
  for (const dep of output.imports) {
    if (!isBuiltin(dep.path) && !optional.includes(dep.path)) {
      // debug probes optional terminal color support and handles its absence.
      if (dep.path !== 'supports-color') throw Error('Unbundled dependency ' + dep.path);
    }
  }
  for (const input of Object.keys(output.inputs)) {
    const root = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/);
    if (root) packages.add(root[0]);
  }
}
writeFileSync('runtime/package.json', JSON.stringify({ name: upstream, version: pkg(source).version }, null, 2) + '\n');
for (const file of ['endpoints.json', ...readdirSync(source + '/dist/apps').map(name => 'apps/' + name)]) {
  writeFileSync(out + '/' + file, read(source + '/dist/' + file));
}
const notices = [];
for (const dir of [...packages].sort()) {
  const { name, version, license } = pkg(dir);
  const files = readdirSync(dir).filter(file => /^(license|licence|notice|copyright)(\.|$)/i.test(file)).sort();
  if (!files.length) throw Error('Missing license for ' + dir);
  notices.push([name + '@' + version + ' · ' + license, ...files.map(file => read(dir + '/' + file).trim())].join('\n\n'));
}
writeFileSync('runtime/NOTICES.txt', notices.join('\n\n----------------------------------------\n\n') + '\n');
console.log('Bundled ' + packages.size + ' packages.');

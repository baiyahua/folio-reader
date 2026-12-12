import { readFile, readdir, realpath, mkdir, copyFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const output = path.resolve(process.argv[2]);
const metadata = JSON.parse((await readFile('target/release-metadata.json', 'utf8')).replace(/^\uFEFF/, ''));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const records = [];
async function collect(kind, name, version, directory, license, repository) {
  const folder = path.join(output, 'licenses', kind, `${name.replaceAll('/', '__')}-${version}`);
  await mkdir(folder, { recursive: true });
  const files = (await readdir(directory, { withFileTypes: true })).filter(e => e.isFile() && /^(licen[cs]e|copying|notice)([._-]|$)/i.test(e.name));
  for (const file of files) await copyFile(path.join(directory, file.name), path.join(folder, file.name));
  records.push(`${kind}: ${name} ${version}\nLicense: ${license || 'See upstream source'}\nSource: ${typeof repository === 'string' ? repository : repository?.url || 'See dependency lockfile'}\nLicense files: ${files.map(f => f.name).join(', ') || 'See upstream source and SPDX license identifier'}\n`);
}
for (const p of metadata.packages) {
  if (p.source) await collect('rust', p.name, p.version, path.dirname(p.manifest_path), p.license, p.repository);
}
const visited = new Set();
async function resolvePackage(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    try { return await realpath(path.join(dir, 'node_modules', name)); } catch {}
    if (dir === path.dirname(dir)) throw new Error(`Missing production dependency: ${name}`);
  }
}
async function visit(name, from, optional = false) {
  let directory;
  try { directory = await resolvePackage(name, from); } catch (e) { if (optional) return; throw e; }
  if (visited.has(directory)) return;
  visited.add(directory);
  const p = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
  await collect('javascript', p.name, p.version, directory, p.license, p.repository);
  for (const dep of Object.keys(p.dependencies || {})) await visit(dep, directory, Boolean(p.optionalDependencies?.[dep]));
  for (const dep of Object.keys(p.optionalDependencies || {})) await visit(dep, directory, true);
}
for (const name of Object.keys(pkg.dependencies)) await visit(name, process.cwd());
await writeFile(path.join(output, 'THIRD_PARTY_NOTICES.txt'), `Folio ${pkg.version}\nProject license: GPL-3.0-or-later; see LICENSE.\nThird-party components retain their own licenses.\nThe Rust list conservatively includes build dependencies for the selected target.\nFull dependency versions are recorded in Cargo.lock and pnpm-lock.yaml in the source package.\n\n${records.sort().join('\n')}`);
console.log(`Collected license notices for ${records.length} dependencies.`);

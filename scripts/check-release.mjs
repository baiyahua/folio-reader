import { readFile, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const config = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'));
const cargo = await readFile('src-tauri/Cargo.toml', 'utf8');
const version = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (pkg.version !== config.version || pkg.version !== version) throw new Error('Version mismatch in package.json, Cargo.toml and tauri.conf.json');
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) throw new Error('Invalid release version');
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== `v${pkg.version}`) throw new Error('Tag must match application version');
if (pkg.license !== 'GPL-3.0-or-later' || !cargo.includes('GPL-3.0-or-later')) throw new Error('Project license metadata is missing');
await stat('LICENSE');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const forbidden = /(^|\/)(target|node_modules|dist|artifacts|release|data|data\.migrating)(\/|$)|(^|\/)translation\.json$|(^|\/)\.env(?:\.|$)/;
const secret = /(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/;
for (const file of files) {
  if (file.endsWith('.private-key')) throw new Error('Private update signing key must never be packaged');
  if (!await stat(file).catch(e => { if (e.code !== 'ENOENT') throw e; })) continue;
  if (forbidden.test(file)) throw new Error(`Private/generated file would be uploaded: ${file}`);
  if (/\.(?:png|ico|epub|woff2?)$/i.test(file)) continue;
  const content = await readFile(file, 'utf8');
  if (secret.test(content)) throw new Error(`Possible credential in source file: ${file}`);
}
console.log(`Release v${pkg.version}: versions, license and ${files.length} source files checked. No runtime data included.`);

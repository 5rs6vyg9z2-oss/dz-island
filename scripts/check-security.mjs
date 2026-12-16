// OSV queries contain public package names/versions only. Failure is fatal in CI.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

async function json(url, body) {
  const response = await fetch(url, {
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) throw new Error(`Security database returned ${response.status}`);
  return response.json();
}

const packages = new Map();
function add(ecosystem, name, version) {
  packages.set(`${ecosystem}:${name}@${version}`, { package: { ecosystem, name }, version });
}
for (const file of ['package-lock.json', 'installer-app/package-lock.json']) {
  const lock = JSON.parse(readFileSync(file, 'utf8'));
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (path && entry.version) add('npm', path.replace(/^.*node_modules\//, ''), entry.version);
  }
}
const tree = spawnSync('cargo', ['tree', '--manifest-path', 'src-tauri/Cargo.toml', '--locked', '--target', process.env.SECURITY_TARGET || 'x86_64-pc-windows-msvc', '-e', 'normal,build', '--prefix', 'none'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
if (tree.status !== 0) throw new Error(tree.stderr || 'Cannot resolve Windows dependencies');
for (const line of tree.stdout.split(/\r?\n/)) {
  const match = /^([\w-]+) v([\d.]+(?:[+-][\w.-]+)?)(?:\s|$)/.exec(line);
  if (match) add('crates.io', match[1], match[2]);
}
// The application is local and unpublished; do not query it as a registry package.
packages.delete(`crates.io:dz-island@${JSON.parse(readFileSync('package.json', 'utf8')).version}`);
const queries = [...packages.values()];
const hits = new Map();
for (let offset = 0; offset < queries.length; offset += 100) {
  let batch = queries.slice(offset, offset + 100);
  while (batch.length) {
    const response = await json('https://api.osv.dev/v1/querybatch', { queries: batch });
    if (response.results?.length !== batch.length) throw new Error('Incomplete security response');
    const next = [];
    response.results.forEach((result, i) => {
      for (const vulnerability of result.vulns || []) hits.set(`${batch[i].package.name}@${batch[i].version}:${vulnerability.id}`, { query: batch[i], id: vulnerability.id });
      if (result.next_page_token) next.push({ ...batch[i], page_token: result.next_page_token });
    });
    batch = next;
  }
}
const advisoryCache = new Map();
let failures = 0;
for (const { query, id } of hits.values()) {
  if (!advisoryCache.has(id)) advisoryCache.set(id, await json(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`));
  const advisory = advisoryCache.get(id);
  if (advisory.withdrawn) continue;
  const affected = advisory.affected?.filter(item => item.package?.name === query.package.name && item.package?.ecosystem === query.package.ecosystem) || [];
  const informational = affected.length && affected.every(item => item.database_specific?.informational);
  console.log(`${informational ? 'MAINTENANCE' : 'VULNERABILITY'} ${query.package.name}@${query.version} ${id}: ${advisory.summary}`);
  if (!informational) failures++;
}
console.log(`Checked ${queries.length} unique dependency versions; ${failures} vulnerability findings.`);
if (failures) process.exitCode = 1;

const fs = require('node:fs');
const { execFileSync, spawnSync } = require('node:child_process');
const branches = ['feature/owner-reports', 'TemporaryEOD-nofoodmax', 'EODversion1', 'update-spoiled-food'];
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
const trees = branches.map(branch => new Map(git('ls-tree', '-r', `origin/${branch}`).split('\n').map(line => {
  const [meta, name] = line.split('\t');
  return [name, meta.split(' ')[2]];
})));
const paths = [...new Set(trees.flatMap(tree => [...tree.keys()]))].sort();
const checked = new Set();
for (let i = 0; i < trees.length; i++) {
  for (const [path, hash] of trees[i]) {
    if (!path.endsWith('.js') || checked.has(hash)) continue;
    const content = git('show', `origin/${branches[i]}:${path}`);
    const result = spawnSync(process.execPath, ['--check'], { input: content, encoding: 'utf8', windowsHide: true });
    if (result.status) throw new Error(`${branches[i]}:${path}: ${result.stderr}`);
    checked.add(hash);
  }
}
const table = [
  '', '**Complete tracked-file comparison**', '',
  `Compared all ${paths.length} distinct tracked paths across the four branch tips. Cells show the first eight characters of each Git blob ID; matching IDs mean byte-identical content. An em dash means absent. This matrix covers all files, including unchanged assets and tests.`, '',
  '| File | Owner reports | Temporary | EODversion1 | Spoiled food |',
  '|---|---|---|---|---|',
  ...paths.map(path => `| ${path} | ${trees.map(tree => tree.get(path)?.slice(0, 8) || '—').join(' | ')} |`),
  '', `Syntax validation: all ${checked.size} distinct JavaScript file contents across the four branches passed node --check.`, ''
].join('\n');
fs.appendFileSync('../branch-comparison.md', table);
console.log(JSON.stringify({ trackedPaths: paths.length, syntaxCheckedVersions: checked.size, branchFileCounts: branches.map((branch, index) => ({ branch, files: trees[index].size })) }));

// Print the release notes of one Changesets tag, taken from the
// package's CHANGELOG.md.
//
//   node .github/scripts/release-notes.mjs @gas-sim/core@0.7.0
//
// The tag is <package name>@<version>, as `changeset publish` creates
// it. The notes are the CHANGELOG section of that version, without the
// commit hashes and with a single "Updated dependencies" line.

import fs from 'node:fs';
import path from 'node:path';

const tag = process.argv[2] ?? '';
const at = tag.lastIndexOf('@');
const name = tag.slice(0, at);
const version = tag.slice(at + 1);

if (at <= 0 || !version) {
  fail(`Not a <package>@<version> tag: "${tag}"`);
}

const dir = fs
  .readdirSync('packages', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => path.join('packages', entry.name))
  .find((candidate) => {
    const manifest = path.join(candidate, 'package.json');
    return fs.existsSync(manifest) &&
      JSON.parse(fs.readFileSync(manifest, 'utf8')).name === name;
  });

if (!dir) fail(`No package named ${name} under packages/`);

const lines = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8').split('\n');
const start = lines.indexOf(`## ${version}`);
if (start === -1) fail(`No "## ${version}" section in ${dir}/CHANGELOG.md`);

const section = [];
for (const line of lines.slice(start + 1)) {
  if (line.startsWith('## ')) break;
  section.push(line);
}

let sawDependencies = false;
const notes = section
  .filter((line) => {
    if (!/^- Updated dependencies \[[0-9a-f]+\]$/.test(line)) return true;
    if (sawDependencies) return false;
    sawDependencies = true;
    return true;
  })
  .map((line) => line
    .replace(/^- Updated dependencies \[[0-9a-f]+\]$/, '- Updated dependencies')
    .replace(/^- [0-9a-f]{7,40}: /, '- '))
  .join('\n')
  .trim();

if (!notes) fail(`The "## ${version}" section of ${dir}/CHANGELOG.md is empty`);

process.stdout.write(`${notes}\n`);

function fail(message) {
  console.error(message);
  process.exit(1);
}

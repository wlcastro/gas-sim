// Stage on npm every workspace package whose version is not on npm yet,
// in dependency order, and tag each one `<name>@<version>` like
// `changeset publish` does. A staged version stays private until a
// maintainer approves it on npmjs.com (or `npm stage approve`) with 2FA.
//
//   node .github/scripts/stage-publish.mjs [--dry-run]
//
// Prints the tags it created, one per line, on stdout. Already
// published versions are skipped, so a re-run after a failure only
// stages what is missing. A version that is staged but not approved
// yet is not on npm either: re-running stages it again, which npm
// refuses, so approve or reject pending versions before a re-run.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

// Dependency order: gas-sim depends on @gas-sim/core.
const PACKAGES = ['packages/core', 'packages/gas-sim', 'packages/create-gas-script'];

const dryRun = process.argv.includes('--dry-run');

function npm(args, options = {}) {
  return execFileSync('npm', args, { encoding: 'utf8', ...options });
}

function isPublished(name, version) {
  try {
    return npm(['view', `${name}@${version}`, 'version'], { stdio: ['ignore', 'pipe', 'ignore'] }).trim() === version;
  } catch {
    return false; // E404: the package or this version is not on npm
  }
}

const tags = [];
for (const dir of PACKAGES) {
  const { name, version, private: isPrivate } = JSON.parse(fs.readFileSync(`${dir}/package.json`, 'utf8'));
  if (isPrivate) continue;
  if (isPublished(name, version)) {
    console.error(`${name}@${version} is already on npm. Skipped.`);
    continue;
  }
  console.error(`Staging ${name}@${version}...`);
  npm(['stage', 'publish', '--workspace', dir, '--access', 'public', ...(dryRun ? ['--dry-run'] : [])], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const tag = `${name}@${version}`;
  if (!dryRun) execFileSync('git', ['tag', '-a', tag, '-m', tag], { stdio: 'inherit' });
  tags.push(tag);
}

for (const tag of tags) console.log(tag);

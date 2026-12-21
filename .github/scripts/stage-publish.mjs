// Stage on npm every workspace package whose version is not on npm yet,
// in dependency order, and tag each one `<name>@<version>` like
// `changeset publish` does. A staged version stays private until a
// maintainer approves it on npmjs.com (or `npm stage approve`) with 2FA.
//
//   node .github/scripts/stage-publish.mjs [--dry-run]
//
// Prints on stdout, one per line, every `<name>@<version>` tag that
// is not on origin yet, for a version staged now or already on npm;
// everything else goes to stderr. Already published versions are not
// staged again, so a re-run after a failure only stages what is
// missing and still tags what was published. A version that is staged
// but not approved yet is not on npm either: re-running stages it
// again, which npm refuses, so approve or reject pending versions
// before a re-run.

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

function tagOnOrigin(tag) {
  return execFileSync('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], { encoding: 'utf8' }).trim() !== '';
}

function tagExistsLocally(tag) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const tags = [];
for (const dir of PACKAGES) {
  const { name, version, private: isPrivate } = JSON.parse(fs.readFileSync(`${dir}/package.json`, 'utf8'));
  if (isPrivate) continue;
  const tag = `${name}@${version}`;
  if (isPublished(name, version)) {
    console.error(`${tag} is already on npm. Not staged again.`);
  } else {
    console.error(`Staging ${tag}...`);
    // npm prints "+ <name>@<version>" on stdout: keep stdout for the tags.
    npm(['stage', 'publish', '--workspace', dir, '--access', 'public', ...(dryRun ? ['--dry-run'] : [])], {
      stdio: ['ignore', process.stderr, process.stderr],
    });
  }
  if (dryRun || tagOnOrigin(tag)) continue;
  if (!tagExistsLocally(tag)) execFileSync('git', ['tag', '-a', tag, '-m', tag], { stdio: ['ignore', process.stderr, process.stderr] });
  tags.push(tag);
}

for (const tag of tags) console.log(tag);

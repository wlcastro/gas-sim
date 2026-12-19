# Changesets

This folder holds [Changesets](https://github.com/changesets/changesets): small Markdown files that describe a change and which packages it bumps. They become the package changelogs and version bumps at release time.

If your pull request changes the behavior of a published package, add one:

```bash
npx changeset
```

Pick the packages, the bump type (`patch` for fixes, `minor` for features or, while the project is in `0.x`, breaking changes) and write a one-line summary for users. Docs-only and tooling-only changes do not need one.

## Releasing (maintainers)

```bash
npm run version-packages   # apply pending changesets: bump versions, update CHANGELOGs
npm install                # refresh package-lock.json
git commit -am "chore(release): version packages"
npm run release            # build and publish the bumped packages to npm, in dependency order
git push --follow-tags
```

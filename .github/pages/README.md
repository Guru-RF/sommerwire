# Publishing sommerwire.app

sommerwire.app is a GitHub Pages site. The `pages` workflow (`.github/workflows/pages.yml`) publishes an allowlisted
artifact: exactly the files listed in `manifest.txt`, read byte for byte from the git tree of the main commit it
publishes, never from a working tree. A tracked file that is not listed is not published, so a new folder, for example
under `validation/`, stays off the site unless a pull request adds its paths to the manifest.

The manifest started as every tracked file outside `.github/` at 5e98a18: the 348 files the branch deploy served
then, root dot-files and `CNAME` included, so switching to the workflow changes no URL. `CNAME` is still
published as a file, but the custom domain itself lives in Settings › Pages; `.nojekyll` does nothing for the
workflow and is kept for the branch deploy.

This catalog candidate removes the inherited `tests/`, `mcp/test/` and `validation/` entries. The site and its published
documents link to the corresponding GitHub sources. Direct bookmarks to files under those prefixes would return 404
when this manifest is deployed. The repository keeps the original files.

## Publishing a new file

Add its path to `manifest.txt` in byte order (`LC_ALL=C sort`) in the pull request that adds the file. The build fails
when `index.html`, `help.html` or a script they load references a file that is not listed (`src`, `href`, `srcset`,
`fetch()`, `new Worker()`, `importScripts()`, `sources || [...]`, absolute links to sommerwire.app), and when a listed
file is missing, so a new page asset cannot be forgotten and a deleted file cannot stay listed.

## What the check shows

Every pull request and every push to main runs the builder's tests (`node --test .github/pages/build-artifact.test.js`),
builds the artifact and compares it with the one of the commit before: `unchanged: the artifact is byte-identical`, or
the paths it adds (+), removes (-) and changes (~). The summary gives the artifact digest, the sha256 of the inventory
(`sha256  path` per file, sorted). A pull request only builds; its archive is made with the upload action's command and
checked against the inventory. Nothing is uploaded or deployed for a pull request.

To build an artifact locally, from a clone: `node .github/pages/build-artifact.js build <full commit id> <new dir>
<new inventory file>`; `compare <older> <newer>` prints the difference between two commits.

## Deploying

A push to main uploads the artifact, checks the uploaded archive against the inventory, and deploys it when
Settings › Pages › Source is GitHub Actions and the run is for the newest main commit. Run workflow on main does the
same for main as it is. With the source set to "Deploy from a branch" the workflow builds and verifies but does not
deploy.

## Rolling back

- To an earlier allowlisted artifact: Actions › pages › Run workflow on main, with `rollback_to` set to the full SHA of
  an earlier main commit (first parent) that has `manifest.txt`. Its artifact is rebuilt from its own manifest and
  tree, byte-identical to what that commit published, and deployed. The next push to main deploys main again, so fix
  main before merging anything else.
- Settings › Pages › Source back to "Deploy from a branch" (main, `/`) publishes every tracked file outside `.github/`
  again. Use it only while that set is exactly the manifest, that is while no unlisted file is tracked outside
  `.github/`.

# run-repo

`run-repo` fetches a GitHub repository and runs its installer script with a small, auditable CLI flow.

Package name: `run-repo-script`  
CLI command: `run-repo`

## Requirements

- Node.js 20+ to run `run-repo` itself
- Node.js 22.18+ on that same Node binary to run a TypeScript script (`.ts`, `.mts`, `.cts`) — native type stripping
- `git` installed and authenticated for the target GitHub repository
- A JavaScript script runs on the `node` found in `PATH`; a shell script needs `bash`
- `zx` is bundled and used only for explicit zx intent (`--runner zx` or zx shebang)

## Usage

```bash
run-repo owner/repo
run-repo owner/repo#v1.2.3
run-repo https://github.com/owner/repo.git#main
```

## Install and run

`run-repo-script` is the npm package name.
`run-repo` is the CLI command installed from that package.

Install globally, then use the command:

```bash
npm install -g run-repo-script
run-repo owner/repo
run-repo owner/repo#v1.2.3
```

Run directly with npx (no global install). With npx, use the package name:

```bash
npx run-repo-script owner/repo
npx run-repo-script owner/repo#v1.2.3
```

## Examples

### Default (no subcommand) — runs the project's entry point

```bash
npx run-repo-script owner/repo
npx run-repo-script owner/repo -- --target local --verbose
npx run-repo-script                       # local mode
```

### Named subcommand

```bash
npx run-repo-script owner/repo install -- arg1 arg2
npx run-repo-script owner/repo integration
npx run-repo-script deploy -- --prod     # local: deploy.{js,mjs,cjs,ts,mts,cts,sh} + --prod
```

### Pinned ref

```bash
npx run-repo-script owner/repo#v1.2.3 install
```

### Escape hatch — explicit path

```bash
npx run-repo-script owner/repo --script src/scripts/setup.js
npx run-repo-script --script ./bin/custom.sh
```

### Forward flags to the script

```bash
npx run-repo-script owner/repo install -- --prod --verbose
npx run-repo-script install -- --dry-run
```

### Force a specific runner

Useful when a script has no shebang or the wrong one:

```bash
npx run-repo-script owner/repo --runner bash
```

`--` separates `run-repo-script`'s own flags (`--script`, `--runner`,
`--dangerously-skip-confirmation`, `--help`) from the script's arguments.
Everything after `--` is forwarded to the script; arguments before it are
not forwarded, and an unrecognized flag before it is rejected.

## Fallback order

`run-repo` classifies the first positional as either a GitHub target
(`owner/repo[#ref]` or `https://github.com/...`) for fetch+run mode, or
anything else (including an empty argv) for local mode against the
current working directory. In both modes the same resolver runs against
the resulting repo root: the root is searched first, then `scripts/`
under it.

### Default entry point (no subcommand)

Triggered by `npx run-repo-script` with no subcommand — finds the
project's main entry. The resolver tries each step in order; first hit
wins.

**In the repo root:**

1. `package.json#main` — read and resolved when present. Falls back to
   `index.js` if there's no `package.json`, no `main` field, the JSON is
   malformed, or `main` points to a missing file. **This is a
   hand-rolled subset of `node .`** — `bin`, `exports`, and conditional
   exports are not honored.
2. `index.js`
3. `main.js`
4. `index.mjs`
5. `main.mjs`
6. `index.sh`
7. `main.sh`
8. `index.cjs`
9. `main.cjs`
10. `index.ts`
11. `main.ts`
12. `index.mts`
13. `main.mts`
14. `index.cts`
15. `main.cts`

**If nothing matched in root, the same 15 steps run in `scripts/`:**

1. `scripts/package.json#main`
2. `scripts/index.js`
3. `scripts/main.js`
4. `scripts/index.mjs`
5. `scripts/main.mjs`
6. `scripts/index.sh`
7. `scripts/main.sh`
8. `scripts/index.cjs`
9. `scripts/main.cjs`
10. `scripts/index.ts`
11. `scripts/main.ts`
12. `scripts/index.mts`
13. `scripts/main.mts`
14. `scripts/index.cts`
15. `scripts/main.cts`

**If still nothing matched**, `run-repo-script` exits with an error
listing every path it tried.

### Named subcommand (`install`, `integration`, …)

Triggered by `npx run-repo-script <name>` (any named script) — finds
that specific script. The resolver tries each step in order; first hit
wins.

**In the repo root:**

1. `<name>.cjs`
2. `<name>.json`
3. `<name>/` — a folder: `<name>/package.json#main`, then `<name>/index.js`
4. `<name>.js`
5. `<name>.mjs`
6. `<name>.sh`
7. `<name>.ts`
8. `<name>.mts`
9. `<name>.cts`

**If nothing matched in root, the same 9 steps run in `scripts/`:**

1. `scripts/<name>.cjs`
2. `scripts/<name>.json`
3. `scripts/<name>/` — a folder: `scripts/<name>/package.json#main`, then `scripts/<name>/index.js`
4. `scripts/<name>.js`
5. `scripts/<name>.mjs`
6. `scripts/<name>.sh`
7. `scripts/<name>.ts`
8. `scripts/<name>.mts`
9. `scripts/<name>.cts`

A `<name>.json` match has no default runner — pass `--runner` for it.

**If still nothing matched**, `run-repo-script` exits with an error.

The `scripts/` folder is the conventional location for subcommands
(matches Next.js, Express scaffolds, this repo's own `scripts/`
folder).

### Override with `--script`

When your script doesn't match any of the steps above (different
filename, extension not in the lookup set, located in `bin/` or another
folder), bypass the resolver entirely:

```bash
npx run-repo-script owner/repo --script src/scripts/setup.js
npx run-repo-script --script ./bin/custom.sh
```

`--script` resolves the path you give it against the repo root (in
fetch mode) or the current working directory (in local mode) and
verifies it stays inside that root.

## Shebang → runner dispatch

The file extension is the lookup key. The shebang is the runner.

| Shebang                           | Runner |
| --------------------------------- | ------ |
| `#!/usr/bin/env zx`               | `zx`   |
| `#!/usr/bin/env node`             | `node` |
| `#!/usr/bin/env bash`             | `bash` |
| `#!/usr/bin/env sh`               | `bash` |
| (no shebang, `.js`/`.mjs`/`.cjs`) | `node` |
| (no shebang, `.ts`/`.mts`/`.cts`) | `node` |
| (no shebang, `.sh`)               | `bash` |

Shebang is read from the first line of the file. No shebang → safe
default (node for JS and TypeScript, bash for shell). `--runner` flag
overrides the shebang for explicit cases.

### TypeScript scripts

TypeScript scripts run on Node.js native type stripping: types are
erased, nothing is type-checked, and `tsconfig.json` is ignored. Only
erasable syntax runs — `enum`, `namespace` with runtime code, parameter
properties, import aliases and decorators are not supported. `.mts` is
always ESM and `.cts` is always CJS. A `.ts` file follows the nearest
`package.json` `type` exactly like `.js`: with `"type": "commonjs"` an
`import` statement fails. A TypeScript script is spawned with the Node
binary that ran `run-repo`, and on Node.js older than 22.18 it fails with
an explicit error instead of a Node internals error.

## Safety notes

- The CLI executes code from the fetched repository. Review refs before running.
- You must confirm execution unless `--dangerously-skip-confirmation` is passed.
- Clone is non-interactive (`GIT_TERMINAL_PROMPT=0`) to avoid hanging auth prompts.
- Clone keeps standard GitHub auth token env vars (`GH_TOKEN`, `GITHUB_TOKEN`) so private repository fetches can succeed.
- Installer execution runs with a strict allowlist environment (for example: `PATH`, `HOME`, temp/locale vars, plus `NO_PROXY` and certificate vars like `SSL_CERT_FILE`, `SSL_CERT_DIR`, and `NODE_EXTRA_CA_CERTS`).
- Proxy URL vars (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`) are forwarded to clone/installer child processes only when they do not contain embedded credentials.
- `zx` executions are spawned with `ZX_VERBOSE=true` for documented zx verbosity logging.

## Development

```bash
pnpm install
pnpm check      # format, lint, typecheck, build, package check, unit + smoke tests
pnpm check:unit # the same gate without the smoke tests (fast, no network)
```

CI runs `check:unit` on every pull request and the smoke tests after the merge,
where the extra runtime costs nothing. The publish gate is deliberately smaller:
it checks that the working tree is clean, builds the package, verifies the
tarball contents and runs the unit suite. Formatting, linting and typechecking
stay out of it, so a release never fails over a formatting nit.

The `Release` workflow runs the full gate, so a release does need the network:
the smoke suite reaches the npm registry and github.com.

## Releasing

1. Bump `version` in `package.json` and merge that change through a pull request.
2. Tag the merged commit and push the tag: `git tag v0.4.0 && git push origin v0.4.0`.
3. The `Release` workflow verifies the tag against the package version, runs the
   full gate, publishes to npm through npm trusted publishing (no publish token
   in this repository), and creates the GitHub release with generated notes.

Publishing waits for an approval on the `npm` deployment environment, so the
release stays a human decision even though the steps are automated. The publish
gate refuses to run with uncommitted changes in the working tree.

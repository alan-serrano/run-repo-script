import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, test } from 'vitest';

const tempDirs: string[] = [];

const guardScript = fileURLToPath(
  new URL('../../scripts/prepublish-guard.mjs', import.meta.url)
);

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

async function createMockGit(body: string): Promise<string> {
  const binDir = await mkdtemp(path.join(tmpdir(), 'run-repo-mock-git-'));
  tempDirs.push(binDir);

  const gitPath = path.join(binDir, 'git');
  await writeFile(gitPath, `#!/bin/sh\n${body}\n`);
  await chmod(gitPath, 0o755);

  return binDir;
}

function runGuard(mockBinDir: string) {
  return spawnSync(process.execPath, [guardScript], {
    env: {
      ...process.env,
      PATH: `${mockBinDir}:${process.env.PATH ?? ''}`
    },
    encoding: 'utf8'
  });
}

test('prepublish guard fails when the working tree has changes', async () => {
  const mockBinDir = await createMockGit(
    `cat <<'EOF'
 M src/cli.ts
?? src/new-feature.ts
EOF
exit 0`
  );

  const result = runGuard(mockBinDir);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /uncommitted changes/i);
  assert.match(result.stderr, /src\/cli\.ts/);
  assert.match(result.stderr, /src\/new-feature\.ts/);
});

test('prepublish guard passes when the working tree is clean', async () => {
  const mockBinDir = await createMockGit(`exit 0`);

  const result = runGuard(mockBinDir);

  assert.equal(result.status, 0);
  assert.match(result.stdout, /clean/i);
});

test('prepublish guard fails when git cannot report the working tree', async () => {
  const mockBinDir = await createMockGit(
    `echo "fatal: not a git repository" >&2
exit 128`
  );

  const result = runGuard(mockBinDir);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot verify the working tree/i);
});

test('prepublish guard fails when git is not installed at all', async () => {
  const emptyBinDir = await mkdtemp(path.join(tmpdir(), 'run-repo-no-git-'));
  tempDirs.push(emptyBinDir);

  const result = spawnSync(process.execPath, [guardScript], {
    env: { ...process.env, PATH: emptyBinDir },
    encoding: 'utf8'
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot verify the working tree/i);
});

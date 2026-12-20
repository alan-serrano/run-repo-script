import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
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

function git(cwd: string, ...args: string[]) {
  return spawnSync(
    'git',
    ['-c', 'user.email=guard@example.com', '-c', 'user.name=guard', ...args],
    { cwd, encoding: 'utf8' }
  );
}

async function createRepo(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'run-repo-guard-git-'));
  tempDirs.push(directory);

  git(directory, 'init', '-q', '-b', 'main');
  await writeFile(path.join(directory, '.gitignore'), 'build/\n');
  await writeFile(path.join(directory, 'tracked.txt'), 'committed\n');
  git(directory, 'add', '-A');
  git(directory, 'commit', '-qm', 'init');

  return directory;
}

function runGuard(cwd: string) {
  return spawnSync(process.execPath, [guardScript], {
    cwd,
    encoding: 'utf8'
  });
}

test('guard refuses a staged change with nothing in the working area', async () => {
  const directory = await createRepo();
  await writeFile(path.join(directory, 'staged.ts'), 'export const a = 1;\n');
  git(directory, 'add', 'staged.ts');

  const result = runGuard(directory);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /staged\.ts/);
});

test('guard refuses an untracked file that would reach the tarball', async () => {
  const directory = await createRepo();
  await writeFile(
    path.join(directory, 'untracked.ts'),
    'export const a = 1;\n'
  );

  const result = runGuard(directory);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /untracked\.ts/);
});

test('guard refuses a modified tracked file', async () => {
  const directory = await createRepo();
  await writeFile(path.join(directory, 'tracked.txt'), 'changed\n');

  const result = runGuard(directory);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /tracked\.txt/);
});

test('guard passes when only ignored build output exists', async () => {
  const directory = await createRepo();
  await mkdir(path.join(directory, 'build'), { recursive: true });
  await writeFile(
    path.join(directory, 'build', 'cli.js'),
    'export const a = 1;\n'
  );

  const result = runGuard(directory);

  assert.equal(result.status, 0);
  assert.match(result.stdout, /clean/i);
});

test('guard passes on a clean repository', async () => {
  const directory = await createRepo();

  const result = runGuard(directory);

  assert.equal(result.status, 0);
  assert.match(result.stdout, /clean/i);
});

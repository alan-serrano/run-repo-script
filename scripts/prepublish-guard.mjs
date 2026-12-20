import { spawnSync } from 'node:child_process';

const result = spawnSync(
  'git',
  ['status', '--porcelain', '--untracked-files=all'],
  { encoding: 'utf8' }
);

if (result.error || result.status !== 0) {
  process.stderr.write(
    'Cannot verify the working tree: git is unavailable or this is not a git repository.\nPublish from a clean checkout.\n'
  );
  process.exit(1);
}

const changes = (result.stdout ?? '').trim();

if (changes) {
  process.stderr.write(
    `Refusing to publish with uncommitted changes:\n${changes}\n\nCommit or remove them before publishing.\n`
  );
  process.exit(1);
}

process.stdout.write('Working tree is clean.\n');

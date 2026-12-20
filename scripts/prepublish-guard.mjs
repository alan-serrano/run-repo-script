import { spawnSync } from 'node:child_process';

const result = spawnSync('git', ['status', '--porcelain'], {
  encoding: 'utf8'
});

if (result.error || result.status !== 0) {
  process.stdout.write(
    'Skipping working-tree check: git could not report the repository state.\n'
  );
  process.exit(0);
}

const changes = (result.stdout ?? '').trim();

if (changes) {
  process.stderr.write(
    `Refusing to publish with uncommitted changes:\n${changes}\n\nCommit or remove them before publishing.\n`
  );
  process.exit(1);
}

process.stdout.write('Working tree is clean.\n');

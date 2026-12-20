import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

const packageJsonPath = fileURLToPath(
  new URL('../../package.json', import.meta.url)
);

async function readPublishGateSteps(): Promise<string[]> {
  const manifest = JSON.parse(await readFile(packageJsonPath, 'utf8'));
  return (manifest.scripts.prepublishOnly as string)
    .split('&&')
    .map((step) => step.trim());
}

test('publish gate refuses a dirty tree before anything writes to it', async () => {
  const steps = await readPublishGateSteps();

  assert.equal(
    steps[0],
    'node scripts/prepublish-guard.mjs',
    'the working-tree guard must be the first step, so the build cannot write into a dirty tree'
  );
});

test('publish gate runs the artifact checks and the unit suite, in that order', async () => {
  const steps = await readPublishGateSteps();

  assert.deepEqual(steps, [
    'node scripts/prepublish-guard.mjs',
    'pnpm build',
    'pnpm pack:check',
    'pnpm test:unit'
  ]);
});

test('publish gate leaves source quality and the smoke suite to the pull request gate', async () => {
  const steps = await readPublishGateSteps();

  for (const forbidden of [
    'pnpm format',
    'pnpm lint',
    'pnpm typecheck',
    'pnpm test',
    'pnpm test:smoke'
  ]) {
    assert.equal(
      steps.includes(forbidden),
      false,
      `prepublishOnly must not run ${forbidden}`
    );
  }
});

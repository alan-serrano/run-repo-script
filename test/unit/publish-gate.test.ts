import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

const packageJsonPath = fileURLToPath(
  new URL('../../package.json', import.meta.url)
);

async function readPrepublishOnly(): Promise<string> {
  const manifest = JSON.parse(await readFile(packageJsonPath, 'utf8'));
  return manifest.scripts.prepublishOnly as string;
}

test('publish gate checks the artifact is ready to ship', async () => {
  const prepublishOnly = await readPrepublishOnly();

  assert.match(prepublishOnly, /scripts\/prepublish-guard\.mjs/);
  assert.match(prepublishOnly, /pnpm build/);
  assert.match(prepublishOnly, /pnpm pack:check/);
});

test('publish gate runs the unit suite but not the smoke suite', async () => {
  const prepublishOnly = await readPrepublishOnly();

  assert.match(prepublishOnly, /pnpm test:unit/);
  assert.doesNotMatch(prepublishOnly, /pnpm test:smoke/);
});

test('publish gate leaves source quality to the pull request gate', async () => {
  const prepublishOnly = await readPrepublishOnly();

  for (const forbidden of ['pnpm format', 'pnpm lint', 'pnpm typecheck']) {
    assert.doesNotMatch(
      prepublishOnly,
      new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `prepublishOnly must not run ${forbidden}`
    );
  }
});

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { createInstallerEnvironment } from './env.js';
import type { ExecuteOptions, SupportedRunner } from './types.js';

const require = createRequire(import.meta.url);

const SUPPORTED_RUNNERS: Record<SupportedRunner, true> = {
  node: true,
  bash: true,
  zx: true
};

const TYPESCRIPT_EXTENSIONS = new Set(['.ts', '.mts', '.cts']);

function isTypeScriptScript(scriptRelativePath: string): boolean {
  return TYPESCRIPT_EXTENSIONS.has(path.extname(scriptRelativePath));
}

const NON_INTERACTIVE_CONFIRMATION_ERROR =
  'Confirmation requires an interactive terminal. Re-run with --dangerously-skip-confirmation in non-interactive environments.';

function toSupportedRunner(
  candidate: string | undefined
): SupportedRunner | undefined {
  if (!candidate) {
    return undefined;
  }

  if (candidate in SUPPORTED_RUNNERS) {
    return candidate as SupportedRunner;
  }

  if (candidate === 'sh') {
    return 'bash';
  }

  return undefined;
}

function parseShebangRunner(shebangLine: string): SupportedRunner | undefined {
  const line = shebangLine.trim();
  if (!line.startsWith('#!')) {
    return undefined;
  }

  const tokens = line.slice(2).trim().split(/\s+/);
  if (tokens.length === 0) {
    return undefined;
  }

  if (tokens[0].endsWith('/env')) {
    if (tokens[1] === '-S') {
      return toSupportedRunner(tokens[2]);
    }

    return toSupportedRunner(tokens[1]);
  }

  return toSupportedRunner(path.basename(tokens[0]));
}

async function readShebang(
  scriptAbsolutePath: string
): Promise<string | undefined> {
  const content = await readFile(scriptAbsolutePath, 'utf8');
  const firstLine = content.split(/\r?\n/, 1)[0];
  return firstLine.startsWith('#!') ? firstLine : undefined;
}

function fallbackRunner(
  scriptRelativePath: string
): SupportedRunner | undefined {
  const extension = path.extname(scriptRelativePath);

  if (
    extension === '.js' ||
    extension === '.mjs' ||
    extension === '.cjs' ||
    TYPESCRIPT_EXTENSIONS.has(extension)
  ) {
    return 'node';
  }

  if (extension === '.sh') {
    return 'bash';
  }

  return undefined;
}

function resolveBundledZxCliPath(): string | undefined {
  try {
    const packageJsonPath = require.resolve('zx/package.json');
    const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
      bin?: string | { zx?: string };
    };
    const binPath =
      typeof packageJson.bin === 'string'
        ? packageJson.bin
        : packageJson.bin?.zx;

    if (!binPath) {
      return undefined;
    }

    const cliPath = path.join(path.dirname(packageJsonPath), binPath);
    return existsSync(cliPath) ? cliPath : undefined;
  } catch {
    return undefined;
  }
}

function resolveRunnerCommand(
  runner: SupportedRunner,
  scriptRelativePath: string
): {
  command: string;
  preArgs: string[];
} {
  if (runner === 'zx') {
    const bundledZxCliPath = resolveBundledZxCliPath();
    if (!bundledZxCliPath) {
      throw new Error(
        'Bundled zx runtime is not available in this installation. Reinstall run-repo-script.'
      );
    }

    return {
      command: process.execPath,
      preArgs: [bundledZxCliPath]
    };
  }

  // Type stripping comes from the Node binary that ran this CLI, so a
  // TypeScript script must not fall back to whatever `node` is on PATH.
  if (runner === 'node' && isTypeScriptScript(scriptRelativePath)) {
    return {
      command: process.execPath,
      preArgs: []
    };
  }

  return {
    command: runner,
    preArgs: []
  };
}

function unavailableRunnerMessage(runner: SupportedRunner): string {
  if (runner === 'zx') {
    return 'Bundled zx runtime is not available in this installation. Reinstall run-repo-script.';
  }

  return `Runner "${runner}" is not available on this host. Install it or use --runner with an available runtime.`;
}

export async function resolveRunner(
  scriptAbsolutePath: string,
  scriptRelativePath: string,
  runnerOverride?: string
): Promise<SupportedRunner> {
  const override = toSupportedRunner(runnerOverride);

  if (runnerOverride && !override) {
    throw new Error(
      `Unsupported --runner value: ${runnerOverride}. Supported values: node, bash, zx.`
    );
  }

  const runner = await determineRunner(
    scriptAbsolutePath,
    scriptRelativePath,
    override
  );

  assertTypeScriptRunnerSupported(runner, scriptRelativePath);

  return runner;
}

async function determineRunner(
  scriptAbsolutePath: string,
  scriptRelativePath: string,
  override: SupportedRunner | undefined
): Promise<SupportedRunner> {
  if (override) {
    return override;
  }

  const shebang = await readShebang(scriptAbsolutePath);
  const shebangRunner = shebang ? parseShebangRunner(shebang) : undefined;
  if (shebangRunner) {
    return shebangRunner;
  }

  const fallback = fallbackRunner(scriptRelativePath);
  if (fallback) {
    return fallback;
  }

  throw new Error(
    `Unable to determine runner for script: ${scriptRelativePath}. Use --runner <node|bash|zx>.`
  );
}

// Type stripping comes from the Node binary, so a TypeScript script can only
// run on a node-backed runner that has stripping available. A bash runner
// never interprets TypeScript, so it needs no stripping.
function assertTypeScriptRunnerSupported(
  runner: SupportedRunner,
  scriptRelativePath: string
): void {
  if (runner === 'bash') {
    return;
  }

  if (isTypeScriptScript(scriptRelativePath) && !process.features.typescript) {
    throw new Error(
      `Unable to run TypeScript script: ${scriptRelativePath}. TypeScript scripts require Node.js 22.18 or newer (native type stripping); current runtime is ${process.version}.`
    );
  }
}

export async function isRunnerAvailable(
  runner: SupportedRunner,
  command: string = runner
): Promise<boolean> {
  if (runner === 'zx') {
    return resolveBundledZxCliPath() !== undefined;
  }

  return await new Promise<boolean>((resolve) => {
    const child = spawn(command, ['--version'], { stdio: 'ignore' });

    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

async function confirmExecution(
  runner: SupportedRunner,
  scriptRelativePath: string,
  forwardArgs: string[]
): Promise<boolean> {
  if (
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    process.stdin.destroyed ||
    process.stdin.readableEnded
  ) {
    throw new Error(NON_INTERACTIVE_CONFIRMATION_ERROR);
  }

  const argsText = forwardArgs.length > 0 ? ` ${forwardArgs.join(' ')}` : '';
  const question = `About to run: ${runner} ${scriptRelativePath}${argsText}\nContinue? [Y/n] `;

  const readline = createInterface({
    input: process.stdin,
    output: process.stdout
  });

  try {
    const answer = await readline.question(question);
    return isConfirmationAccepted(answer);
  } finally {
    readline.close();
  }
}

export function isConfirmationAccepted(answer: string): boolean {
  const normalizedAnswer = answer.trim().toLowerCase();
  return (
    normalizedAnswer === '' ||
    normalizedAnswer === 'y' ||
    normalizedAnswer === 'yes'
  );
}

function toRunnerScriptPath(scriptRelativePath: string): string {
  if (scriptRelativePath.startsWith('./')) {
    return scriptRelativePath;
  }

  return `./${scriptRelativePath}`;
}

async function runInstaller(
  runner: SupportedRunner,
  runnerCommand: { command: string; preArgs: string[] },
  options: ExecuteOptions
): Promise<number> {
  const args = [
    ...runnerCommand.preArgs,
    toRunnerScriptPath(options.script.relativePath),
    ...options.forwardArgs
  ];

  return await new Promise<number>((resolve, reject) => {
    const child = spawn(runnerCommand.command, args, {
      cwd: options.repoRoot,
      stdio: 'inherit',
      env: createRunnerEnvironment(runner)
    });

    child.on('error', (error) => {
      reject(new Error(`Failed to start installer process: ${error.message}`));
    });

    child.on('close', (code, signal) => {
      if (signal) {
        reject(new Error(`Installer process terminated by signal: ${signal}`));
        return;
      }

      resolve(code ?? 1);
    });
  });
}

export function createRunnerEnvironment(
  runner: SupportedRunner,
  sourceEnv: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const env = createInstallerEnvironment(sourceEnv);
  if (runner === 'zx') {
    env.ZX_VERBOSE = 'true';
  }

  return env;
}
export async function executeInstaller(
  options: ExecuteOptions
): Promise<number> {
  const runner = await resolveRunner(
    options.script.absolutePath,
    options.script.relativePath,
    options.runnerOverride
  );

  const runnerCommand = resolveRunnerCommand(
    runner,
    options.script.relativePath
  );

  const available = await isRunnerAvailable(runner, runnerCommand.command);
  if (!available) {
    throw new Error(unavailableRunnerMessage(runner));
  }

  if (!options.dangerouslySkipConfirmation) {
    const confirmed = await confirmExecution(
      runner,
      options.script.relativePath,
      options.forwardArgs
    );

    if (!confirmed) {
      throw new Error('Execution cancelled by user.');
    }
  }

  return await runInstaller(runner, runnerCommand, options);
}

import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const composeFile = fileURLToPath(new URL('../../docker-compose.yml', import.meta.url));
const composeBase = ['compose', '-f', composeFile, '--profile', 'e2e'];
const apiUrl = 'http://127.0.0.1:3001';

function run(command, args) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: { ...process.env, JWT_SECRET: 'e2e-only-secret-with-at-least-32-characters' },
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

async function waitForApi() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${apiUrl}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'readiness@example.test', password: 'unknown-password' }),
      });
      if (response.status === 401 || response.status === 400) return;
    } catch {
      // The test API is still starting; retry until the deadline.
    }
    await delay(1000);
  }
  throw new Error('The isolated e2e API did not become ready within 60 seconds');
}

let exitCode = 1;
try {
  const upCode = run('docker', [...composeBase, 'up', '-d', '--build', 'api-test']);
  if (upCode !== 0) throw new Error(`Could not start the isolated e2e stack (exit ${upCode})`);

  await waitForApi();
  process.env.API_BASE_URL = apiUrl;
  exitCode = run(process.execPath, [
    '--experimental-vm-modules',
    './node_modules/jest/bin/jest.js',
    '--config',
    'jest.e2e.config.cjs',
    '--runInBand',
  ]);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
} finally {
  run('docker', [...composeBase, 'stop', 'api-test', 'db-test']);
}
process.exitCode = exitCode;

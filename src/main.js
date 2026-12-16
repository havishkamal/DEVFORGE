import { runDevForge } from '../shared/runner.js';
import { createLogger } from '../shared/log.js';

const log = createLogger();
try {
  process.exitCode = await runDevForge({ env: process.env, log });
} catch (error) {
  log.error(`DevForge could not start: ${error.message}`);
  process.exitCode = 1;
}

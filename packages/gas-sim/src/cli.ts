// ============================================================
// gas-sim CLI — Entry point
// ============================================================

import { Command } from 'commander';
import { runCommand } from './commands/run';
import { authCommand } from './commands/auth';
import { buildCommand, DEFAULT_OUT_DIR } from './commands/build';
import { version } from '../package.json';

const program = new Command();

program
  .name('gas-sim')
  .description('Local runtime 100% faithful to Google Apps Script')
  .version(version);

// gas-sim run <function>
program
  .command('run <function>')
  .description('Execute a global function from the project')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option(
    '--log-style <style>',
    'Execution log style: box, lines, bar, rail or plain'
  )
  .action(async (functionName: string, options: { dir: string; logStyle?: string }) => {
    await runCommand(functionName, options.dir, { logStyle: options.logStyle });
  });

// gas-sim auth
program
  .command('auth')
  .description('Authenticate with Google OAuth2')
  .option('--status', 'Check authentication status')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .action(async (options: { status?: boolean; dir: string }) => {
    await authCommand(options, options.dir);
  });

// gas-sim build
program
  .command('build')
  .description('Write the project as Apps Script files (.gs and appsscript.json)')
  .option('-d, --dir <path>', 'Project directory', process.cwd())
  .option('-o, --out <path>', 'Output folder, relative to the project', DEFAULT_OUT_DIR)
  .action(async (options: { dir: string; out: string }) => {
    await buildCommand(options.dir, { out: options.out });
  });

program.parse();

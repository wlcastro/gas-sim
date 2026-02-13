// ============================================================
// auth command — Handle Google OAuth2 authentication
// ============================================================

import chalk from 'chalk';
import {
  authorize,
  isAuthenticated,
  getCredentialsPath,
  getClientSecretPath,
} from '@gas-sim/core';

interface AuthOptions {
  status?: boolean;
}

export async function authCommand(
  options: AuthOptions,
  projectDir: string
): Promise<void> {
  if (options.status) {
    showStatus(projectDir);
    return;
  }

  await performAuth(projectDir);
}

function showStatus(projectDir: string): void {
  const authenticated = isAuthenticated();
  const credentialsPath = getCredentialsPath();

  if (authenticated) {
    console.log(chalk.green('\n✓ Authenticated'));
    console.log(chalk.gray(`  Credentials: ${credentialsPath}\n`));
  } else {
    console.log(chalk.yellow('\n✗ Not authenticated'));
    console.log(chalk.gray(`  Run: npx gas-sim auth\n`));
  }
}

async function performAuth(projectDir: string): Promise<void> {
  const clientSecretPath = getClientSecretPath(projectDir);

  console.log(chalk.blue('\n🔐 Google OAuth2 Authentication\n'));
  console.log(chalk.gray(`Client secret: ${clientSecretPath}`));
  console.log(chalk.gray(`Credentials will be saved to: ${getCredentialsPath()}\n`));

  try {
    await authorize(projectDir);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(chalk.red(`\n✗ Authentication failed: ${message}\n`));
    process.exit(1);
  }
}

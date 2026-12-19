// ============================================================
// auth command — Handle Google OAuth2 authentication
// ============================================================

import chalk from 'chalk';
import {
  authorize,
  isAuthenticated,
  getCredentialsPath,
  findClientSecretPath,
  loadClientSecret,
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
  console.log(chalk.blue('\n🔐 Google OAuth2 Authentication\n'));

  // Check setup before anything else, so a missing or broken
  // client_secret.json is reported as setup, not as a failed sign-in.
  try {
    loadClientSecret(projectDir);
  } catch (error: unknown) {
    console.error(chalk.red(`✗ ${errorMessage(error)}\n`));
    process.exit(1);
  }

  console.log(chalk.gray(`Client secret: ${findClientSecretPath(projectDir)}`));
  console.log(chalk.gray(`Credentials will be saved to: ${getCredentialsPath()}`));

  try {
    await authorize(projectDir);
  } catch (error: unknown) {
    console.error(chalk.red(`\n✗ Authentication failed: ${errorMessage(error)}\n`));
    process.exit(1);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ============================================================
// auth command — Handle Google OAuth2 authentication
// ============================================================

import chalk from 'chalk';
import {
  authorize,
  getCredentialsPath,
  findCredentialsPath,
  findClientSecretPath,
  getGasSimHome,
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
  // The token file is named after the OAuth client, so status needs a
  // usable client secret before it can look for a token.
  try {
    loadClientSecret(projectDir);
  } catch (error: unknown) {
    console.log(chalk.yellow('\n✗ Not authenticated'));
    console.log(chalk.gray(`  ${errorMessage(error).replace(/\n/g, '\n  ')}\n`));
    return;
  }

  const clientSecretPath = findClientSecretPath(projectDir);
  const tokenPath = getCredentialsPath(projectDir);
  const foundPath = findCredentialsPath(projectDir);

  if (foundPath) {
    console.log(chalk.green('\n✓ Authenticated'));
    console.log(chalk.gray(`  Client secret: ${clientSecretPath}`));
    console.log(chalk.gray(`  Token:         ${foundPath}`));
    if (foundPath !== tokenPath) {
      console.log(chalk.gray(`  This token predates per-client storage; the next refresh or`));
      console.log(chalk.gray(`  \`npx gas-sim auth\` saves it to ${tokenPath}`));
    }
    console.log();
  } else {
    console.log(chalk.yellow('\n✗ Not authenticated'));
    console.log(chalk.gray(`  Client secret: ${clientSecretPath}`));
    console.log(chalk.gray(`  Token checked: ${tokenPath}`));
    console.log(chalk.gray(`  gas-sim home:  ${getGasSimHome()}${process.env.GAS_SIM_HOME?.trim() ? ' (GAS_SIM_HOME)' : ''}`));
    console.log(chalk.gray(`  In a devcontainer or Docker, set GAS_SIM_HOME to a folder on a`));
    console.log(chalk.gray(`  persistent volume, outside the project, so the token survives rebuilds.`));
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
  console.log(chalk.gray(`Credentials will be saved to: ${getCredentialsPath(projectDir)}`));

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

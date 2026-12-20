// ============================================================
// @gas-sim/core — Public API
// ============================================================

export { Runtime } from './runtime/Runtime';
export { OperationQueue } from './runtime/OperationQueue';
export { ExecSyncBridge } from './runtime/SyncBridge';
export { loadConfig, resolveLibraries, LOG_STYLES } from './config/ConfigLoader';
export {
  getAuthClient,
  authorize,
  isAuthenticated,
  getCredentialsPath,
  getClientSecretPath,
  findClientSecretPath,
  loadClientSecret,
  ClientSecretError,
} from './auth/GoogleAuth';

export type {
  Operation,
  SyncOperation,
  SyncExecutor,
  GasConfig,
  LibraryConfig,
  ResolvedLibrary,
  ExecutionContext,
  ExecutionResult,
  LogEntry,
  LogLevel,
  LogStyle,
  StoredCredentials,
  OAuthClientConfig,
} from './types';

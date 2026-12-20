// ============================================================
// @gas-sim/core — Public API
// ============================================================

export { Runtime } from './runtime/Runtime';
export { OperationQueue } from './runtime/OperationQueue';
export { ExecSyncBridge } from './runtime/SyncBridge';
export { loadConfig, LOG_STYLES } from './config/ConfigLoader';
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
  ExecutionContext,
  ExecutionResult,
  LogEntry,
  LogLevel,
  LogStyle,
  StoredCredentials,
  OAuthClientConfig,
} from './types';

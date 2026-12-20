// ============================================================
// @gas-sim/core — Public API
// ============================================================

export { Runtime } from './runtime/Runtime';
export { OperationQueue } from './runtime/OperationQueue';
export { ExecSyncBridge } from './runtime/SyncBridge';
export { loadConfig, resolveLibraries, LOG_STYLES } from './config/ConfigLoader';
export {
  FALLBACK_TIME_ZONE,
  resolveScriptTimeZone,
} from './config/timeZone';
export type { ScriptTimeZone, TimeZoneSource } from './config/timeZone';
export {
  MANIFEST_NAME,
  getProjectManifestPath,
  loadProjectManifest,
} from './config/manifest';
export type { ManifestLibrary, ProjectManifest } from './config/manifest';
export { loadUserFiles, listProjectFiles } from './runtime/ContextBuilder';
export {
  getAuthClient,
  authorize,
  isAuthenticated,
  getCredentialsPath,
  findCredentialsPath,
  getGasSimHome,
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
export type { UserFile } from './runtime/ContextBuilder';

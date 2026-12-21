// ============================================================
// Session — GAS-compatible Session service (core)
// ============================================================
// GAS FIDELITY: Session is always available and needs no OAuth scope
// for the time zone and locale. The script time zone is the project's
// `timeZone` (gas.config.js), already resolved with the shared
// fallback. Methods that need the user's account are not implemented
// yet and throw, so a script fails loud instead of reading undefined.
// ============================================================

/**
 * Locale of the machine in the GAS form, such as `pt_BR` or `en_GB`.
 * In GAS it is the user's locale; gas-sim uses the machine's.
 */
export function machineLocale(): string {
  const { language, region } = new Intl.Locale(
    Intl.DateTimeFormat().resolvedOptions().locale
  );
  return region === undefined ? language : `${language}_${region}`;
}

function notImplemented(method: string): () => never {
  return () => {
    throw new Error(`[gas-sim] Session.${method}() is not implemented yet.`);
  };
}

/**
 * Build the Session object injected into the sandbox.
 *
 * @param scriptTimeZone - The project's time zone, as resolved by
 *   resolveScriptTimeZone()
 */
export function createSessionFactory(scriptTimeZone: string) {
  return {
    /** The project's time zone, exactly as configured. */
    getScriptTimeZone(): string {
      return scriptTimeZone;
    },
    /** Deprecated in GAS; returns the script's time zone. */
    getTimeZone(): string {
      return scriptTimeZone;
    },
    /** The machine's locale, such as `pt_BR`. */
    getActiveUserLocale(): string {
      return machineLocale();
    },
    getActiveUser: notImplemented('getActiveUser'),
    getEffectiveUser: notImplemented('getEffectiveUser'),
    getTemporaryActiveUserKey: notImplemented('getTemporaryActiveUserKey'),
    getUser: notImplemented('getUser'),
  };
}

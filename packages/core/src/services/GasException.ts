// ============================================================
// GasException — the error Apps Script services throw
// ============================================================
// GAS FIDELITY: built-in services throw an Error whose name is
// `Exception`, so `String(e)` reads `Exception: <message>`.
// ============================================================

export class GasException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Exception';
  }
}

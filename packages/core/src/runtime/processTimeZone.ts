// ============================================================
// Process time zone — runs an execution in the script's time zone
// ============================================================
// GAS FIDELITY: in Apps Script, the local time of `Date` follows the
// script's time zone: getHours(), getTimezoneOffset(), toString(), the
// local constructor and Intl's default zone. The sandbox shares the
// host's Date and Intl, and both follow the process's TZ, which Node
// rereads every time `process.env.TZ` is assigned. So the runtime sets
// TZ for the length of one execution and puts the old value back after.
//
// TZ belongs to the whole process: two executions running at the same
// time in one process, with different zones, would see each other's.
// ============================================================

import { intlOffsetMinutes } from '../config/timeZone';

/** Instants used to check that Node applied the zone: winter and summer. */
const PROBE_INSTANTS = [Date.UTC(2026, 0, 15, 12), Date.UTC(2026, 6, 15, 12)];

/** Put TZ back to `previous`, removing it when it was not set. */
function restoreTimeZone(previous: string | undefined): void {
  if (previous === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = previous;
  }
}

/**
 * Make the process's local time follow `timeZone` and return the
 * function that puts the previous TZ back.
 *
 * Throws, leaving TZ as it was, when Node's local time does not match
 * what Intl gives for the zone: Node falls back to UTC without a word
 * when it cannot load a zone.
 */
export function applyProcessTimeZone(timeZone: string): () => void {
  const previous = process.env.TZ;
  process.env.TZ = timeZone;

  for (const instant of PROBE_INSTANTS) {
    const nodeOffset = -new Date(instant).getTimezoneOffset();
    if (nodeOffset !== intlOffsetMinutes(timeZone, instant)) {
      restoreTimeZone(previous);
      throw new Error(
        `[gas-sim] Node could not apply the time zone '${timeZone}' from gas.config.js. ` +
        `Use a region name such as 'America/Sao_Paulo'.`
      );
    }
  }

  return () => restoreTimeZone(previous);
}

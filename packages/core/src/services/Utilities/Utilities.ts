// ============================================================
// Utilities — GAS-compatible Utilities service (core)
// ============================================================
// GAS FIDELITY: Utilities is always available and needs no OAuth
// scope. Only formatDate is implemented; the other methods throw, so a
// script fails loud instead of reading undefined.
//
// Argument errors use Apps Script's messages, in the user's language
// as in GAS. gas-sim takes the machine's locale, as Session does:
// Portuguese for `pt*`, English otherwise.
// ============================================================

import { GasException } from '../GasException';
import { machineLocale } from '../Session/Session';
import { formatJavaDate, InvalidPatternError } from './formatDate';

interface Messages {
  invalidArgument(value: string): string;
  wrongType(name: string, type: string): string;
  signature(types: string, method: string): string;
}

const MESSAGES: Record<'en' | 'pt', Messages> = {
  en: {
    invalidArgument: (value) => `Invalid argument: ${value}`,
    wrongType: (name, type) => `Invalid argument: ${name}. Should be of type: ${type}`,
    signature: (types, method) =>
      `The parameters (${types}) don't match the method signature for ${method}.`,
  },
  pt: {
    invalidArgument: (value) => `Argumento inválido: ${value}`,
    wrongType: (name, type) =>
      `Argumento inválido: ${name}. Este argumento deveria ser do tipo: ${type}`,
    signature: (types, method) =>
      `Os parâmetros (${types}) não correspondem à assinatura de método para ${method}.`,
  },
};

function messagesFor(locale: string): Messages {
  return locale.startsWith('pt') ? MESSAGES.pt : MESSAGES.en;
}

function isDate(value: unknown): value is Date {
  return Object.prototype.toString.call(value) === '[object Date]';
}

/** How Apps Script names an argument's type in a signature error. */
function gasTypeName(value: unknown): string {
  if (typeof value === 'string') return 'String';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'Boolean';
  if (value === null || value === undefined) return 'null';
  return '(class)';
}

/** null, undefined and '' count as a missing argument. */
function isMissing(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

function notImplemented(method: string): () => never {
  return () => {
    throw new Error(`[gas-sim] Utilities.${method}() is not implemented yet.`);
  };
}

/** Utilities methods that gas-sim does not implement yet. */
const NOT_IMPLEMENTED = [
  'base64Decode', 'base64DecodeWebSafe', 'base64Encode', 'base64EncodeWebSafe',
  'computeDigest', 'computeHmacSha1Signature', 'computeHmacSha256Signature',
  'computeHmacSignature', 'computeRsaSha1Signature', 'computeRsaSha256Signature',
  'computeRsaSignature', 'formatString', 'getUuid', 'gzip', 'jsonParse', 'jsonStringify',
  'newBlob', 'parseCsv', 'parseDate', 'sleep', 'ungzip', 'unzip', 'zip',
] as const;

/**
 * Build the Utilities object injected into the sandbox.
 *
 * @param locale - Locale for error messages, in the GAS form (`pt_BR`).
 *   Defaults to the machine's.
 */
export function createUtilitiesFactory(locale: string = machineLocale()) {
  const messages = messagesFor(locale);

  const utilities: Record<string, unknown> = {
    /**
     * Format a date with a Java SimpleDateFormat pattern in a Java time
     * zone, in English. An unknown zone falls back to GMT, as in GAS.
     */
    formatDate(...args: unknown[]): string {
      const method = 'Utilities.formatDate';
      if (args.length < 3) {
        throw new GasException(messages.signature(args.map(gasTypeName).join(','), method));
      }
      const [date, timeZone, format] = args;
      if (typeof date === 'string' || typeof date === 'number' || typeof date === 'boolean') {
        const given = [date, timeZone, format].map(gasTypeName).join(',');
        throw new GasException(messages.signature(given, method));
      }
      if (!isDate(date)) throw new GasException(messages.wrongType('date', 'Date'));
      if (isMissing(timeZone)) throw new GasException(messages.wrongType('timeZone', 'String'));
      if (isMissing(format)) throw new GasException(messages.wrongType('format', 'String'));

      const pattern = String(format);
      // An Invalid Date reaches Java as the epoch.
      const time = date.getTime();
      const instant = Number.isNaN(time) ? 0 : time;
      try {
        return formatJavaDate(instant, String(timeZone), pattern);
      } catch (err) {
        if (err instanceof InvalidPatternError) {
          throw new GasException(messages.invalidArgument(pattern));
        }
        throw err;
      }
    },
  };

  for (const method of NOT_IMPLEMENTED) {
    utilities[method] = notImplemented(method);
  }
  return utilities as { formatDate(date: Date, timeZone: string, format: string): string } &
    Record<(typeof NOT_IMPLEMENTED)[number], () => never>;
}

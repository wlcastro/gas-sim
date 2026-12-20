#!/usr/bin/env node
// ============================================================
// Generates src/services/Utilities/javaTimeZoneData.ts
// ============================================================
// Utilities.formatDate in Apps Script runs on Java's SimpleDateFormat,
// so the zone IDs it accepts and the names `z` and `zzzz` print are
// Java's. Node's Intl differs (it prints `GMT+1` where Java prints
// `BST`), so gas-sim ships a table built from the same text files the
// JDK build reads: the tzdata and the CLDR XML in the OpenJDK
// repository, at a pinned tag. No JDK is needed.
//
// The tag is chosen to match Apps Script, as probed on 2026-12-20:
// tzdata 2025b or later, and a CLDR without a metazone for
// America/Coyhaique (Apps Script prints "Coyhaique Standard Time").
//
// The script follows the JDK's own logic in:
//   make/jdk/src/classes/build/tools/cldrconverter/CLDRConverter.java
//   make/jdk/src/classes/build/tools/cldrconverter/Bundle.java
//   src/java.base/share/classes/sun/util/cldr/CLDRTimeZoneNameProviderImpl.java
//
// Usage: node scripts/generate-java-time-zones.mjs   (needs network)
// ============================================================

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const JDK_TAG = 'jdk-25-ga';
/** The JDK picks each zone's metazone as of its build date. */
const BUILD_DATE = '2025-07-15 00:00';

const RAW = `https://raw.githubusercontent.com/openjdk/jdk/${JDK_TAG}`;
const TZDATA = `${RAW}/src/java.base/share/data/tzdata`;
const CLDR = `${RAW}/make/data/cldr/common`;

/** Files that make up Java's zone IDs (GendataTZDB.gmk). */
const TZDB_FILES = ['africa', 'antarctica', 'asia', 'australasia', 'europe', 'northamerica',
  'southamerica', 'backward', 'etcetera', 'gmt', 'jdk11_backward'];
/** Files the CLDR converter reads for TZDB short names. */
const SHORT_NAME_FILES = new Set(['africa', 'antarctica', 'asia', 'australasia', 'backward',
  'etcetera', 'europe', 'northamerica', 'southamerica']);
/** Left out of tzdb.dat by TzdbZoneRulesProvider; EST, HST and MST come back as SHORT_IDS. */
const EXCLUDED_ZONES = new Set(['EST', 'HST', 'MST', 'GMT+0', 'GMT-0', 'ROC']);

const NO_INHERITANCE = '∅∅∅';

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

// ---------------------------------------------------------------- tzdata

function parseTzdata(files) {
  const zones = new Map();      // zone -> { format, rule, lines }
  const links = new Map();      // alias -> target
  const subst = new Map();      // `${rule}|std` -> letters
  const shortNames = new Map(); // zone -> `${format}|${rule}` (SHORT_NAME_FILES only)

  for (const [name, text] of files) {
    let zone = null;
    let format = null;
    let rule = null;
    let inVanguard = false;
    const flush = () => {
      if (zone !== null && SHORT_NAME_FILES.has(name)) shortNames.set(zone, `${format}|${rule}`);
    };
    for (let line of text.split('\n')) {
      if (line.startsWith('# Vanguard section')) { inVanguard = true; continue; }
      if (inVanguard && line.startsWith('# Rearguard section')) { inVanguard = false; continue; }
      if (/^\s*$/.test(line) || /^[ \t]*#/.test(line)) continue;
      line = line.replace(/[ \t]*#.*/, '');
      const t = line.split(/[ \t]+/);
      const flip = (f) => {
        if (!inVanguard) return f;
        const parts = f.split('/');
        return parts.length === 2 ? `${parts[1]}/${parts[0]}` : f;
      };
      if (t[0] === 'Zone') {
        flush();
        zone = t[1];
        rule = t[3];
        format = flip(t[4]);
        if (!EXCLUDED_ZONES.has(zone)) zones.set(zone, { lines: 1, lastRule: rule });
      } else if (t[0] === 'Rule') {
        flush();
        zone = null;
        subst.set(`${t[1]}|${t[8] === '0' ? 'std' : 'dst'}`, t[9].replace('-', ''));
      } else if (t[0] === 'Link') {
        flush();
        zone = null;
        if (!EXCLUDED_ZONES.has(t[2])) links.set(t[2], t[1]);
      } else if (zone !== null && t[0] === '') {
        rule = t[2];
        format = flip(t[3]);
        const z = zones.get(zone);
        if (z) { z.lines += 1; z.lastRule = rule; }
      }
    }
    flush();
  }
  return { zones, links, subst, shortNames };
}

// ---------------------------------------------------------------- CLDR XML

function attr(tag, name) {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
}

/** Names from a <zone> or <metazone> body: [stdL, stdS, dstL, dstS, genL, genS]. */
function parseNames(body) {
  const names = [null, null, null, null, null, null];
  for (const [width, base] of [['long', 0], ['short', 1]]) {
    const block = new RegExp(`<${width}>([\\s\\S]*?)</${width}>`).exec(body)?.[1];
    if (!block) continue;
    for (const [type, offset] of [['standard', 0], ['daylight', 2], ['generic', 4]]) {
      const m = new RegExp(`<${type}>([^<]*)</${type}>`).exec(block);
      if (m) names[base + offset] = m[1];
    }
  }
  return names;
}

function parseLocale(xml) {
  const zones = new Map();
  const metazones = new Map();
  const cities = new Map();
  for (const m of xml.matchAll(/<(zone|metazone) type="([^"]+)">([\s\S]*?)<\/\1>/g)) {
    const [, kind, type, body] = m;
    const names = parseNames(body);
    if (names.some((n) => n !== null)) (kind === 'zone' ? zones : metazones).set(type, names);
    const city = /<exemplarCity>([^<]*)<\/exemplarCity>/.exec(body);
    if (kind === 'zone' && city) cities.set(type, city[1]);
  }
  return { zones, metazones, cities };
}

function parseMetaZones(xml, now) {
  const map = new Map();
  for (const m of xml.matchAll(/<timezone type="([^"]+)">([\s\S]*?)<\/timezone>/g)) {
    for (const u of m[2].matchAll(/<usesMetazone[^>]*>/g)) {
      const from = attr(u[0], 'from') ?? '0000-01-01 00:00';
      const to = attr(u[0], 'to') ?? '9999-12-31 23:59';
      if (from < now && to > now) map.set(m[1], attr(u[0], 'mzone'));
    }
  }
  return map;
}

function parseZoneAliases(xml) {
  const map = new Map();
  for (const m of xml.matchAll(/<zoneAlias [^>]*>/g)) {
    map.set(attr(m[0], 'type'), attr(m[0], 'replacement'));
  }
  return map;
}

/** CLDR's canonical map, alias -> primary, from bcp47/timezone.xml. */
function parseCanonical(xml) {
  const map = new Map();
  for (const m of xml.matchAll(/<type [^>]*alias="([^"]+)"[^>]*>/g)) {
    const ids = m[1].split(/\s+/);
    for (const id of ids.slice(1)) map.set(id, ids[0]);
  }
  return map;
}

function parseShortIds(java) {
  const map = new Map();
  for (const m of java.matchAll(/entry\("([A-Z]{3})", "([^"]+)"\)/g)) map.set(m[1], m[2]);
  return map;
}

// ---------------------------------------------------------------- Java order

/** Java's String.hashCode, spread as HashMap.hash() does. */
function javaHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  return h ^ (h >>> 16);
}

/**
 * Iteration order of `new HashSet<>(first)` after `addAll(second)`, as
 * CLDRConverter.getAvailableZoneIds() builds it: by bucket, then by
 * insertion order within a bucket.
 */
function javaHashSetOrder(first, second) {
  const tableSizeFor = (c) => 2 ** Math.ceil(Math.log2(Math.max(c, 1)));
  let capacity = tableSizeFor(Math.max(Math.floor(first.length / 0.75) + 1, 16));
  const seen = new Set();
  const order = [];
  for (const id of [...first, ...second]) {
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    if (order.length > capacity * 0.75) capacity *= 2;
  }
  const bucket = (id) => javaHash(id) & (capacity - 1);
  return order
    .map((id, i) => [bucket(id), i, id])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([, , id]) => id);
}

// ---------------------------------------------------------------- converter

async function main() {
  const tzFiles = new Map();
  for (const f of TZDB_FILES) tzFiles.set(f, await get(`${TZDATA}/${f}`));
  const tzVersion = (await get(`${TZDATA}/VERSION`)).trim().split('\n').pop().trim();
  const en = parseLocale(await get(`${CLDR}/main/en.xml`));
  const root = parseLocale(await get(`${CLDR}/main/root.xml`));
  const metaOf = parseMetaZones(await get(`${CLDR}/supplemental/metaZones.xml`), BUILD_DATE);
  const supplMeta = parseZoneAliases(await get(`${CLDR}/supplemental/supplementalMetadata.xml`));
  const canonical = parseCanonical(await get(`${CLDR}/bcp47/timezone.xml`));
  const shortIds = parseShortIds(
    await get(`${RAW}/src/java.base/share/classes/java/time/ZoneId.java`)
  );
  const cldrVersion = /CLDR\)\s*v([\d.]+)/.exec(
    await get(`${RAW}/src/java.base/share/legal/cldr.md`)
  )?.[1] ?? '?';

  const tz = parseTzdata(tzFiles);

  // Java's zone IDs: tzdb regions and links, plus SHORT_IDS.
  const javaIds = new Set([...tz.zones.keys(), ...tz.links.keys(), ...shortIds.keys()]);

  /** Follow tzdb links to the zone that holds the rules. */
  const resolveLink = (id) => {
    let k = id;
    let link = null;
    while (tz.links.has(k)) k = link = tz.links.get(k);
    return link;
  };
  const rulesZone = (id) => {
    const viaShort = shortIds.get(id);
    const base = viaShort ?? id;
    return resolveLink(base) ?? base;
  };

  const convertGMTName = (f) => (/^%z$|^[+-]\d{2}(\d{2})?$/.test(f) ? null : f);

  /** fillTZDBShortNames: fill empty short slots from the tzdata FORMAT. */
  const fillShortNames = (tzid, names) => {
    const val = tz.shortNames.get(tzid) ?? tz.shortNames.get(resolveLink(tzid));
    if (!val) return;
    const [format, rule] = val.split('|');
    for (const i of [1, 3, 5]) {
      if (names[i] !== null && names[i] !== '') continue;
      if (format.includes('%s')) {
        const letters = i === 1 ? tz.subst.get(`${rule}|std`) : i === 3 ? tz.subst.get(`${rule}|dst`) : '';
        names[i] = format.replace('%s', letters ?? '');
      } else if (format.includes('/')) {
        const [std, dst] = format.split('/');
        names[i] = convertGMTName(i === 3 ? dst : std);
      } else {
        names[i] = convertGMTName(format);
      }
    }
  };

  /** Bundle.java: a zone's own names, with the gaps filled from its metazone. */
  const zoneLevel = (locale, id) => {
    const own = locale.zones.get(id);
    if (!own) return null;
    const names = [...own];
    const meta = metaOf.get(id);
    const metaNames = meta ? locale.metazones.get(meta) : undefined;
    if (metaNames) names.forEach((n, i) => { if (n === null) names[i] = metaNames[i]; });
    return names;
  };

  /** CLDRConverter.extractZoneNames for one locale. */
  const extractZoneNames = (locale, isRoot) => {
    const names = new Map();     // tzid -> names array or { meta }
    const metaNames = new Map(); // meta -> names array
    // A metazone takes its short names from the first of its zones that
    // Java visits, so visit them in Java's HashSet order.
    const ids = javaHashSetOrder([...javaIds].sort(), [...metaOf.keys()]);
    const conflicts = new Map();
    const firstOf = new Map();
    for (const tzid of ids) {
      const tzKey = supplMeta.get(tzid) ?? tzid;
      let tzLink = resolveLink(tzKey);
      if (tzLink === null) {
        for (const [alias, target] of tz.links) {
          if (target === tzKey) { tzLink = alias; break; }
        }
      }
      let data = zoneLevel(locale, tzKey);
      if (data === null && tzLink !== null) data = zoneLevel(locale, tzLink);
      if (data !== null) {
        if (tzid === 'Etc/UTC' && !locale.zones.has('UTC')) {
          names.set('Etc/UTC', data);
          names.set('UTC', data);
        } else {
          const copy = [...data];
          fillShortNames(tzid, copy);
          names.set(tzid, copy);
        }
        continue;
      }
      let meta = metaOf.get(tzKey);
      if (meta === undefined && tzLink !== null) meta = metaOf.get(tzLink);
      if (meta !== undefined && locale.metazones.has(meta)) {
        const candidate = [...locale.metazones.get(meta)];
        fillShortNames(tzid, candidate);
        if (!metaNames.has(meta)) {
          metaNames.set(meta, candidate);
        } else if (candidate.join('|') !== metaNames.get(meta).join('|')) {
          conflicts.set(meta, [...(conflicts.get(meta) ?? []), `${tzid}: ${candidate[1]}/${candidate[3]}`]);
        }
        if (!firstOf.has(meta)) {
          firstOf.set(meta, `${tzid}: ${candidate[1]}/${candidate[3]}`);
        }
        names.set(tzid, { meta });
        if (tzLink !== null && javaIds.has(tzLink)) names.set(tzLink, { meta });
      } else if (isRoot && tz.shortNames.has(tzid)) {
        const arr = [null, null, null, null, null, null];
        fillShortNames(tzid, arr);
        names.set(tzid, arr);
      }
    }
    if (!names.has('UTC')) names.set('UTC', [null, null, null, null, null, null]);
    for (const [shortId, target] of shortIds) {
      if (!names.has(shortId) && names.has(target)) names.set(shortId, names.get(target));
    }
    const lookup = (id) => {
      const v = names.get(id);
      if (v === undefined) return null;
      return Array.isArray(v) ? [...v] : [...metaNames.get(v.meta)];
    };
    return { lookup, conflicts, firstOf };
  };

  const enNames = extractZoneNames(en, false);
  const rootNames = extractZoneNames(root, true);

  // ------------------------------------------------ runtime fallbacks
  // CLDRTimeZoneNameProviderImpl: the slot order there is
  // [id, stdL, stdS, dstL, dstS, genL, genS]; here it is without the id.

  const isFixed = (id) => {
    const z = tz.zones.get(rulesZone(id));
    return z === undefined || (z.lines === 1 && z.lastRule === '-');
  };
  const canonicalOf = (id) => canonical.get(id) ?? null;
  const exemplarCity = (id) => en.cities.get(id) ?? root.cities.get(id) ?? null;
  const GMT = null; // left to the runtime: GMT±hh:mm from the instant's offset

  const regionFallback = (id, i) => {
    if (i % 2 === 1) return null; // short names have no region form
    const canon = canonicalOf(id) ?? id;
    let city = exemplarCity(canon);
    if (city === null && !canon.startsWith('Etc') && !canon.startsWith('SystemV')) {
      const slash = canon.lastIndexOf('/');
      if (slash > 0) city = canon.slice(slash + 1).replaceAll('_', ' ');
    }
    if (city === null) return null;
    return i === 0 ? `${city} Standard Time` : i === 2 ? `${city} Daylight Time` : `${city} Time`;
  };

  const exists = (names, i) => names[i] !== null && names[i] !== '';

  const deriveFallbackName = (id, names, i, noDST, depth) => {
    if (exists(names, i)) {
      if (names[i] === NO_INHERITANCE) names[i] = GMT;
      return;
    }
    // Parent locale (root): only short names are copied.
    const parent = rootNames.lookup(id);
    if (parent !== null && exists(parent, i) && i % 2 === 1) {
      names[i] = parent[i];
      return;
    }
    const canon = canonicalOf(id);
    if (canon !== null && depth < 3) {
      names[i] = displayNames(canon, depth + 1)?.[i] ?? GMT;
      return;
    }
    if (noDST) {
      const gen = 4 + (i % 2);
      const std = i % 2;
      if (exists(names, gen) && !names[gen].startsWith('GMT')) { names[i] = names[gen]; return; }
      if (exists(names, std) && !names[std].startsWith('GMT')) { names[i] = names[std]; return; }
    }
    const region = regionFallback(id, i);
    names[i] = region ?? GMT;
  };

  function displayNames(id, depth = 0) {
    let names = enNames.lookup(id);
    if (names === null) {
      const canon = canonicalOf(id);
      if (canon !== null) names = enNames.lookup(canon);
    }
    if (names === null) {
      if (!javaIds.has(id)) return null;
      names = [null, null, null, null, null, null];
    }
    const noDST = isFixed(id);
    for (let i = 0; i < 6; i++) deriveFallbackName(id, names, i, noDST, depth);
    return names;
  }

  // ------------------------------------------------ output

  for (const [meta, list] of enNames.conflicts) {
    console.warn(`metazone ${meta}: zones disagree on short names; ${enNames.firstOf.get(meta)} wins over ${list.slice(0, 3).join(', ')}`);
  }

  const tuples = [];
  const tupleIndex = new Map();
  const zonesOut = {};
  for (const id of [...javaIds].sort()) {
    // Intl has no SystemV zones (Java keeps them from jdk11_backward), so
    // gas-sim leaves them out: they fall back to GMT.
    if (rulesZone(id).startsWith('SystemV/')) continue;
    const n = displayNames(id);
    // [stdLong, stdShort, dstLong, dstShort]; '' = GMT±hh:mm at run time
    const tuple = [n[0], n[1], n[2], n[3]].map((s) => s ?? '');
    const key = JSON.stringify(tuple);
    if (!tupleIndex.has(key)) { tupleIndex.set(key, tuples.length); tuples.push(tuple); }
    zonesOut[id] = [rulesZone(id), tupleIndex.get(key)];
  }

  const out = [
    '// ============================================================',
    '// GENERATED by scripts/generate-java-time-zones.mjs. Do not edit.',
    '// ============================================================',
    `// Source: OpenJDK ${JDK_TAG} (${tzVersion}, CLDR ${cldrVersion}).`,
    '// Zone IDs that java.util.TimeZone accepts, and the English names',
    "// SimpleDateFormat prints for `z` and `zzzz`. Time zone data from the",
    '// IANA tz database (public domain); names from Unicode CLDR,',
    '// Copyright © Unicode, Inc., under the Unicode License v3.',
    '// ============================================================',
    '',
    `export const JAVA_TIME_ZONE_DATA_SOURCE = ${JSON.stringify(`OpenJDK ${JDK_TAG}, ${tzVersion}, CLDR ${cldrVersion}`)};`,
    '',
    '/** [standard long, standard short, daylight long, daylight short]; empty = GMT±hh:mm. */',
    'export const JAVA_ZONE_NAMES: ReadonlyArray<readonly [string, string, string, string]> = [',
    ...tuples.map((t) => `  ${JSON.stringify(t)},`),
    '];',
    '',
    '/** Java zone ID -> [IANA zone that holds its rules, index in JAVA_ZONE_NAMES]. */',
    'export const JAVA_ZONES: Readonly<Record<string, readonly [string, number]>> = {',
    ...Object.entries(zonesOut).map(([id, v]) => `  ${JSON.stringify(id)}: ${JSON.stringify(v)},`),
    '};',
    '',
  ].join('\n');

  const here = dirname(fileURLToPath(import.meta.url));
  const target = join(here, '..', 'src', 'services', 'Utilities', 'javaTimeZoneData.ts');
  writeFileSync(target, out);
  console.log(`wrote ${target}: ${Object.keys(zonesOut).length} zones, ${tuples.length} name sets`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

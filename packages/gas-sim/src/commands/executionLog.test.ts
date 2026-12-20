import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTime,
  renderExecutionLog,
  resolveLogStyle,
  visibleWidth,
  wrapText,
  type RenderOptions,
  type ViewEntry,
} from './executionLog';

const at = (s: number) => new Date(2026, 0, 1, 22, 40, s);

const ENTRIES: ViewEntry[] = [
  { time: at(2), level: 'Notice', message: 'Execution started' },
  { time: at(2), level: 'Info', message: 'Updated A1 with: Hello ✅ ação' },
  { time: at(3), level: 'Warning', message: 'careful\nsecond line' },
  {
    time: at(3),
    level: 'Error',
    message: 'ReferenceError: range is not defined',
    frames: [{ functionName: 'myFunction', file: 'Code.js', line: 4 }],
  },
];

function render(style: RenderOptions['style'], extra: Partial<RenderOptions> = {}): string {
  return renderExecutionLog(ENTRIES, {
    style,
    color: false,
    width: 80,
    title: 'gas-sim run myFunction',
    summary: [{ text: 'Failed after 12ms', tone: 'failure' }],
    ...extra,
  });
}

// ---------- resolveLogStyle ----------

test('resolveLogStyle: flag, then env, then plain off a terminal, then config, then box', () => {
  assert.equal(resolveLogStyle({ flag: 'rail', env: 'bar', config: 'lines', isTTY: false }), 'rail');
  assert.equal(resolveLogStyle({ env: 'bar', config: 'lines', isTTY: false }), 'bar');
  assert.equal(resolveLogStyle({ config: 'lines', isTTY: false }), 'plain');
  assert.equal(resolveLogStyle({ config: 'lines', isTTY: true }), 'lines');
  assert.equal(resolveLogStyle({ isTTY: true }), 'box');
});

test('resolveLogStyle accepts any case and rejects unknown names with the valid list', () => {
  assert.equal(resolveLogStyle({ flag: 'BOX', isTTY: true }), 'box');
  assert.throws(
    () => resolveLogStyle({ env: 'fancy', isTTY: true }),
    /Invalid log style "fancy" in GAS_SIM_LOG_STYLE\. Use one of: box, lines, bar, rail, plain\./,
  );
});

// ---------- width and wrapping ----------

test('visibleWidth ignores ANSI codes and counts emoji and CJK as two columns', () => {
  assert.equal(visibleWidth('\x1b[31mabc\x1b[39m'), 3);
  assert.equal(visibleWidth('ação'), 4);
  assert.equal(visibleWidth('ok ✅'), 5);
  assert.equal(visibleWidth('日本'), 4);
});

test('wrapText breaks at spaces, keeps newlines and cuts words longer than the line', () => {
  assert.deepEqual(wrapText('aa bb cc', 5), ['aa bb', 'cc']);
  assert.deepEqual(wrapText('one\ntwo', 10), ['one', 'two']);
  assert.deepEqual(wrapText('abcdefgh', 3), ['abc', 'def', 'gh']);
});

test('formatTime shows local hours, minutes and seconds', () => {
  assert.equal(formatTime(new Date(2026, 0, 1, 9, 5, 7)), '09:05:07');
});

// ---------- styles ----------

test('plain: one entry per line, no frame, no color, long messages not wrapped', () => {
  const long = 'x'.repeat(200);
  const out = renderExecutionLog(
    [{ time: at(2), level: 'Info', message: long }],
    { style: 'plain', color: true, width: 80, title: 't', summary: [] },
  );
  assert.ok(out.includes(`22:40:02  Info     ${long}`));
  assert.ok(!out.includes('\x1b['));

  assert.equal(
    render('plain'),
    [
      'gas-sim run myFunction',
      '',
      '22:40:02  Notice   Execution started',
      '22:40:02  Info     Updated A1 with: Hello ✅ ação',
      '22:40:03  Warning  careful',
      '                   second line',
      '22:40:03  Error    ReferenceError: range is not defined',
      '                   myFunction @ Code.js:4',
      '',
      'Failed after 12ms',
    ].join('\n'),
  );
});

test('box: every line has the same visible width, even with emoji and accents', () => {
  const lines = render('box').split('\n').filter((l) => /^[┌│├└]/.test(l));
  assert.ok(lines.length > 0);
  for (const line of lines) assert.equal(visibleWidth(line), 80, line);
  assert.match(render('box'), /│ +myFunction {2}@ {2}Code\.js:4 +│/);
});

test('box: wraps long messages inside the frame', () => {
  const out = renderExecutionLog(
    [{ time: at(2), level: 'Info', message: 'word '.repeat(40).trim() }],
    { style: 'box', color: false, width: 60, title: 't', summary: [] },
  );
  const body = out.split('\n').filter((l) => l.startsWith('│'));
  assert.ok(body.length > 1);
  for (const line of body) assert.equal(visibleWidth(line), 60);
});

test('lines: separators between entries, none after the last', () => {
  const body = render('lines').split('\n');
  const separators = body.filter((l) => /^ ─+$/.test(l));
  assert.equal(separators.length, ENTRIES.length - 1);
  assert.doesNotMatch(body.join('\n'), /[│┌└]/);
});

test('bar: marks Notice, Warning and Error lines, not Info', () => {
  const out = render('bar');
  assert.match(out, /^▌ 22:40:02 {2}Notice/m);
  assert.match(out, /^ {2}22:40:02 {2}Info/m);
  assert.match(out, /^▌ 22:40:03 {2}Warning/m);
  assert.match(out, /^▌ 22:40:03 {2}Error/m);
});

test('rail: title on top, one marker per entry, summary at the bottom', () => {
  const out = render('rail').split('\n');
  assert.equal(out[0], '┌  gas-sim run myFunction');
  assert.equal(out.filter((l) => l.startsWith('◇')).length, ENTRIES.length);
  assert.equal(out.at(-1), '└  Failed after 12ms');
});

test('colors follow the GAS levels when color is on', () => {
  const out = render('lines', { color: true });
  assert.ok(out.includes('\x1b[34m22:40:02')); // Notice: blue
  assert.ok(out.includes('\x1b[31mReferenceError')); // Error: red
  // Warning: orange (256 colors), or its nearest basic color
  assert.match(out, /\[(38;5;208|9[0-7]|3[0-7])mcareful/);
  assert.ok(out.includes('\x1b[4m')); // frame underlined like a link
});

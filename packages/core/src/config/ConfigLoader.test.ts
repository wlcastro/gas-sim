// ============================================================
// Tests: ConfigLoader — logStyle, timeZone and libraries
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, resolveLibraries, LOG_STYLES } from './ConfigLoader';

function withConfig(body: string, fn: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-config-'));
  try {
    fs.writeFileSync(path.join(dir, 'gas.config.js'), body);
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('loadConfig — logStyle', () => {
  it('leaves logStyle undefined when it is not set', () => {
    withConfig('module.exports = { services: [] };', (dir) => {
      assert.equal(loadConfig(dir).logStyle, undefined);
    });
  });

  it('accepts every known style', () => {
    for (const style of LOG_STYLES) {
      withConfig(`module.exports = { services: [], logStyle: '${style}' };`, (dir) => {
        assert.equal(loadConfig(dir).logStyle, style);
      });
    }
  });

  it('rejects an unknown style and lists the valid ones', () => {
    withConfig("module.exports = { services: [], logStyle: 'fancy' };", (dir) => {
      assert.throws(
        () => loadConfig(dir),
        /config\.logStyle must be one of: box, lines, bar, rail, plain/
      );
    });
  });
});

function libConfig(entry: string): string {
  return `module.exports = { services: [], libraries: { MyLib: ${entry} } };`;
}

describe('loadConfig — libraries', () => {
  it('accepts a path string', () => {
    withConfig(libConfig("'./libs/my-lib'"), (dir) => {
      assert.deepEqual(loadConfig(dir).libraries, { MyLib: './libs/my-lib' });
    });
  });

  it('accepts an object with only a path', () => {
    withConfig(libConfig("{ path: './libs/my-lib' }"), (dir) => {
      assert.deepEqual(loadConfig(dir).libraries, { MyLib: { path: './libs/my-lib' } });
    });
  });

  it('accepts scriptId with a numeric, string or stable version', () => {
    for (const version of ['3', "'12'", "'stable'"]) {
      withConfig(
        libConfig(`{ path: './lib', scriptId: '1AbC', version: ${version} }`),
        (dir) => {
          assert.doesNotThrow(() => loadConfig(dir));
        }
      );
    }
  });

  it('accepts developmentMode together with version', () => {
    withConfig(
      libConfig("{ path: './lib', scriptId: '1AbC', version: 2, developmentMode: true }"),
      (dir) => {
        assert.doesNotThrow(() => loadConfig(dir));
      }
    );
  });

  const rejected: Array<[string, string, RegExp]> = [
    ['a number', '42', /Library "MyLib" must be a path string or an object/],
    ['an array', "['./lib']", /Library "MyLib" must be a path string or an object/],
    ['null', 'null', /Library "MyLib" must be a path string or an object/],
    ['an object without path', "{ scriptId: '1AbC', version: 1 }", /"path" must be a non-empty string/],
    ['an empty path', "{ path: '  ' }", /"path" must be a non-empty string/],
    ['an unknown key', "{ path: './lib', scriptID: '1AbC' }", /unknown key "scriptID"\. Valid keys: path, scriptId, version, developmentMode/],
    ['an empty scriptId', "{ path: './lib', scriptId: '', version: 1 }", /"scriptId" must be a non-empty string/],
    ['a non-string scriptId', "{ path: './lib', scriptId: 7, version: 1 }", /"scriptId" must be a non-empty string/],
    ['version 0', "{ path: './lib', scriptId: '1AbC', version: 0 }", /"version" must be a positive integer or 'stable'/],
    ['a fractional version', "{ path: './lib', scriptId: '1AbC', version: 1.5 }", /"version" must be a positive integer or 'stable'/],
    ['a non-numeric version string', "{ path: './lib', scriptId: '1AbC', version: 'latest' }", /"version" must be a positive integer or 'stable'/],
    ['a non-boolean developmentMode', "{ path: './lib', scriptId: '1AbC', version: 1, developmentMode: 'yes' }", /"developmentMode" must be true or false/],
    ['scriptId without version', "{ path: './lib', scriptId: '1AbC' }", /"version" is required with "scriptId"/],
    ['version without scriptId', "{ path: './lib', version: 1 }", /"version" and "developmentMode" need a "scriptId"/],
    ['developmentMode without scriptId', "{ path: './lib', developmentMode: true }", /"version" and "developmentMode" need a "scriptId"/],
  ];

  for (const [label, entry, message] of rejected) {
    it(`rejects ${label}`, () => {
      withConfig(libConfig(entry), (dir) => {
        assert.throws(() => loadConfig(dir), message);
      });
    });
  }
});

describe('resolveLibraries', () => {
  it('returns an empty object when there are no libraries', () => {
    assert.deepEqual(resolveLibraries({}), {});
  });

  it('turns a path string into { path }', () => {
    assert.deepEqual(
      resolveLibraries({ libraries: { Utils: './libs/utils' } }),
      { Utils: { path: './libs/utils' } }
    );
  });

  it('keeps the published-library fields and writes version as a string', () => {
    assert.deepEqual(
      resolveLibraries({
        libraries: {
          MyLib: { path: './lib', scriptId: '1AbC', version: 3, developmentMode: true },
          Stable: { path: './stable', scriptId: '1XyZ', version: 'stable' },
        },
      }),
      {
        MyLib: { path: './lib', scriptId: '1AbC', version: '3', developmentMode: true },
        Stable: { path: './stable', scriptId: '1XyZ', version: 'stable' },
      }
    );
  });
});

describe('loadConfig — playground', () => {
  it('leaves playground undefined when it is not set', () => {
    withConfig('module.exports = { services: [] };', (dir) => {
      assert.equal(loadConfig(dir).playground, undefined);
    });
  });

  it('accepts a path string', () => {
    withConfig("module.exports = { services: [], playground: './playground' };", (dir) => {
      assert.equal(loadConfig(dir).playground, './playground');
    });
  });

  it('rejects a value that is not a string', () => {
    withConfig('module.exports = { services: [], playground: true };', (dir) => {
      assert.throws(() => loadConfig(dir), /config\.playground must be a non-empty string path/);
    });
  });

  it('rejects an empty string', () => {
    withConfig("module.exports = { services: [], playground: '  ' };", (dir) => {
      assert.throws(() => loadConfig(dir), /config\.playground must be a non-empty string path/);
    });
  });
});

describe('loadConfig — timeZone', () => {
  it('leaves timeZone undefined when it is not set', () => {
    withConfig('module.exports = { services: [] };', (dir) => {
      assert.equal(loadConfig(dir).timeZone, undefined);
    });
  });

  it('accepts an IANA time zone', () => {
    withConfig("module.exports = { services: [], timeZone: 'America/Sao_Paulo' };", (dir) => {
      assert.equal(loadConfig(dir).timeZone, 'America/Sao_Paulo');
    });
  });

  for (const [label, value] of [['an unknown zone', "'Mars/Olympus'"], ['an empty string', "''"], ['a number', '3'], ['an offset', "'+03:00'"], ['a lowercase name', "'america/sao_paulo'"]]) {
    it(`rejects ${label}`, () => {
      withConfig(`module.exports = { services: [], timeZone: ${value} };`, (dir) => {
        assert.throws(() => loadConfig(dir), /config\.timeZone must be an IANA time zone/);
      });
    });
  }
});

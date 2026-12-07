// @vitest-environment node
// mise.toml pins the local toolchain, while CI, Netlify and .node-version each
// name versions of their own. These checks keep them from drifting apart, and
// keep every mise task that wraps an npm script pointing at one that exists.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');

const mise = read('mise.toml');
const ci = read('.github/workflows/ci.yml');
const scripts = Object.keys(JSON.parse(read('package.json')).scripts);

function tomlSection(name: string): string {
  const start = mise.indexOf(`[${name}]`);
  expect(start, `mise.toml has a [${name}] table`).toBeGreaterThanOrEqual(0);
  const rest = mise.slice(start + name.length + 2);
  const next = rest.search(/^\[/m);
  return next === -1 ? rest : rest.slice(0, next);
}

function tool(name: string): string {
  const match = tomlSection('tools').match(new RegExp(`^${name}\\s*=\\s*"([^"]+)"`, 'm'));
  expect(match, `mise.toml pins ${name}`).not.toBeNull();
  return match![1];
}

function ciValues(key: string): string[] {
  return [...ci.matchAll(new RegExp(`^\\s*${key}:\\s*'?"?([^'"\\s]+)`, 'gm'))].map((m) => m[1]);
}

describe('mise.toml tool versions', () => {
  it('pins the same Node version as .node-version', () => {
    expect(tool('node')).toBe(read('.node-version').trim());
  });

  it('pins a Node release in the major line CI and Netlify use', () => {
    const major = tool('node').split('.')[0];
    expect(new Set(ciValues('node-version'))).toEqual(new Set([major]));
    expect(read('netlify.toml')).toMatch(new RegExp(`NODE_VERSION = "${major}"`));
  });

  it('pins the same Python version as CI', () => {
    expect(ciValues('python-version')).toEqual([tool('python')]);
  });

  it('pins the same Trivy CLI version as the CI scan', () => {
    expect(ciValues('version').map((v) => v.replace(/^v/, ''))).toContain(tool('trivy'));
  });
});

describe('mise tasks', () => {
  it('only wrap npm scripts that exist in package.json', () => {
    const wrapped = [...mise.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]);
    expect(wrapped.length).toBeGreaterThan(0);
    expect(wrapped.filter((name) => !scripts.includes(name))).toEqual([]);
  });
});

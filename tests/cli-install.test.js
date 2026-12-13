const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { runCli, tmpDir, rmDir } = require('./helpers');

test('install a non-existent skill exits non-zero and prints no success', () => {
  const cwd = tmpDir();
  try {
    const r = runCli(['install', 'this-skill-does-not-exist'], { cwd });
    assert.strictEqual(r.code, 1);
    assert.ok(!/Installation complete/.test(r.stdout + r.stderr));
  } finally {
    rmDir(cwd);
  }
});

test('install a real skill copies it and reports success', () => {
  const cwd = tmpDir();
  try {
    const r = runCli(['install', 'python-pro'], { cwd });
    assert.strictEqual(r.code, 0);
    assert.ok(fs.existsSync(path.join(cwd, '.agent', 'skills', 'python-pro', 'SKILL.md')));
    assert.ok(/Installation complete/.test(r.stdout));
  } finally {
    rmDir(cwd);
  }
});

test('re-installing without --force skips and does not overwrite', () => {
  const cwd = tmpDir();
  try {
    runCli(['install', 'python-pro'], { cwd });
    const marker = path.join(cwd, '.agent', 'skills', 'python-pro', 'LOCAL_EDIT.txt');
    fs.writeFileSync(marker, 'mine');
    const r = runCli(['install', 'python-pro'], { cwd });
    assert.strictEqual(r.code, 0);
    assert.ok(/[Ss]kipped/.test(r.stdout + r.stderr));
    assert.ok(fs.existsSync(marker), 'local edit must survive a skip');
  } finally {
    rmDir(cwd);
  }
});

test('--force overwrites an existing install', () => {
  const cwd = tmpDir();
  try {
    runCli(['install', 'python-pro'], { cwd });
    const marker = path.join(cwd, '.agent', 'skills', 'python-pro', 'LOCAL_EDIT.txt');
    fs.writeFileSync(marker, 'mine');
    const r = runCli(['install', 'python-pro', '--force'], { cwd });
    assert.strictEqual(r.code, 0);
    assert.ok(!fs.existsSync(marker), 'force overwrite removes stray local files');
  } finally {
    rmDir(cwd);
  }
});

test('install --bundle installs curated bundle skills and rejects unknown or prototype names', () => {
  const cwd = tmpDir();
  try {
    const ok = runCli(['install', '--bundle', 'k8s-core'], { cwd });
    assert.strictEqual(ok.code, 0, ok.stderr);
    for (const id of ['kubernetes-architect', 'helm-chart-scaffolding', 'k8s-manifest-generator']) {
      assert.ok(fs.existsSync(path.join(cwd, '.agent', 'skills', id, 'SKILL.md')), `expected ${id}`);
    }

    for (const bad of ['nonexistent', 'constructor', '__proto__']) {
      const r = runCli(['install', '--bundle', bad], { cwd });
      assert.strictEqual(r.code, 1);
      assert.match(r.stderr, /not found/i);
      assert.doesNotMatch(r.stderr, /has no skills/i);
      assert.match(r.stdout, /Available bundles:/);
    }
  } finally {
    rmDir(cwd);
  }
});

test('install --tag installs matching skills and fails on unmatched tags', () => {
  const cwd = tmpDir();
  try {
    const ok = runCli(['install', '--tag', 'go'], { cwd });
    assert.strictEqual(ok.code, 0, ok.stderr);
    assert.ok(fs.existsSync(path.join(cwd, '.agent', 'skills', 'golang-pro', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(cwd, '.agent', 'skills', 'go-concurrency-patterns', 'SKILL.md')));

    const miss = runCli(['install', '--tag', 'definitely-nonexistent-tag'], { cwd });
    assert.strictEqual(miss.code, 1);
    assert.match(miss.stderr, /No skills found for tags:/);
  } finally {
    rmDir(cwd);
  }
});

test('install rejects excess positional arguments instead of silently ignoring them', () => {
  const cwd = tmpDir();
  try {
    const r = runCli(['install', 'bash-pro', 'python-pro'], { cwd });
    assert.notStrictEqual(r.code, 0);
    assert.match(r.stderr, /too many arguments/i);
    assert.strictEqual(fs.existsSync(path.join(cwd, '.agent', 'skills', 'bash-pro')), false);
    assert.strictEqual(fs.existsSync(path.join(cwd, '.agent', 'skills', 'python-pro')), false);
  } finally {
    rmDir(cwd);
  }
});

test('install rejects mutually exclusive input selectors', () => {
  const cwd = tmpDir();
  try {
    const r = runCli(['install', 'bash-pro', '--bundle', 'k8s-core'], { cwd });
    assert.strictEqual(r.code, 1);
    assert.match(r.stderr, /Choose only one/);
  } finally {
    rmDir(cwd);
  }
});

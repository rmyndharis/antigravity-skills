const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { runCli, tmpDir, rmDir } = require('./helpers');

test('AG_SKILLS_DIR overrides the install destination', () => {
  const dest = tmpDir();
  const cwd = tmpDir();
  try {
    const r = runCli(['install', 'python-pro'], { cwd, env: { AG_SKILLS_DIR: dest } });
    assert.strictEqual(r.code, 0);
    assert.ok(fs.existsSync(path.join(dest, 'python-pro', 'SKILL.md')));
    assert.ok(!fs.existsSync(path.join(cwd, '.agent', 'skills', 'python-pro')));
  } finally {
    rmDir(dest);
    rmDir(cwd);
  }
});

test('installed lists from AG_SKILLS_DIR', () => {
  const dest = tmpDir();
  const cwd = tmpDir();
  try {
    runCli(['install', 'python-pro'], { cwd, env: { AG_SKILLS_DIR: dest } });
    const r = runCli(['installed'], { cwd, env: { AG_SKILLS_DIR: dest } });
    assert.ok(/python-pro/.test(r.stdout));
  } finally {
    rmDir(dest);
    rmDir(cwd);
  }
});

test('doctor reports the AG_SKILLS_DIR override when set', () => {
  const dest = tmpDir();
  try {
    const r = runCli(['doctor'], { env: { AG_SKILLS_DIR: dest } });
    assert.ok(/AG_SKILLS_DIR override/.test(r.stdout));
    assert.ok(r.stdout.includes(dest));
  } finally {
    rmDir(dest);
  }
});

test('--global installs where Antigravity reads global skills and points to the legacy directory', () => {
  const home = tmpDir();
  const cwd = tmpDir();
  const env = { HOME: home, USERPROFILE: home };
  try {
    assert.strictEqual(runCli(['install', 'python-pro', '--global'], { cwd, env }).code, 0);
    assert.ok(fs.existsSync(path.join(home, '.gemini', 'config', 'skills', 'python-pro', 'SKILL.md')));
    assert.doesNotMatch(runCli(['installed', '--global'], { cwd, env }).stdout, /earlier versions/);

    fs.mkdirSync(path.join(home, '.gemini', 'antigravity', 'skills'), { recursive: true });
    const installed = runCli(['installed', '--global'], { cwd, env });
    assert.match(installed.stdout, /earlier versions remain in .*antigravity/);
    assert.match(installed.stdout, /python-pro/);
    assert.match(runCli(['doctor'], { cwd, env }).stdout, /Legacy global dir/);
  } finally {
    rmDir(home);
    rmDir(cwd);
  }
});

test('resolveTargetDir expands a leading ~ in AG_SKILLS_DIR', () => {
  const os = require('node:os');
  const { resolveTargetDir } = require('../bin/cli.js');
  const saved = process.env.AG_SKILLS_DIR;
  try {
    process.env.AG_SKILLS_DIR = '~/agskills-tilde-test';
    assert.strictEqual(resolveTargetDir(false), path.join(os.homedir(), 'agskills-tilde-test'));
  } finally {
    if (saved === undefined) delete process.env.AG_SKILLS_DIR;
    else process.env.AG_SKILLS_DIR = saved;
  }
});

test('installed shows an override header when AG_SKILLS_DIR is set', () => {
  const dest = tmpDir();
  const cwd = tmpDir();
  try {
    runCli(['install', 'python-pro'], { cwd, env: { AG_SKILLS_DIR: dest } });
    const r = runCli(['installed'], { cwd, env: { AG_SKILLS_DIR: dest } });
    assert.ok(/override/i.test(r.stdout), 'installed header should indicate the AG_SKILLS_DIR override');
  } finally {
    rmDir(dest);
    rmDir(cwd);
  }
});

test('installed lists only visible real directories', () => {
  const dest = tmpDir();
  try {
    fs.mkdirSync(path.join(dest, 'sample'));
    fs.mkdirSync(path.join(dest, '.hidden'));
    fs.writeFileSync(path.join(dest, 'notes.txt'), 'notes');
    fs.symlinkSync(path.join(dest, 'sample'), path.join(dest, 'linked'), 'junction');
    const r = runCli(['installed'], { env: { AG_SKILLS_DIR: dest } });
    assert.strictEqual(r.code, 0);
    assert.match(r.stdout, /- sample/);
    assert.doesNotMatch(r.stdout, /notes.txt|\.hidden|linked/);
  } finally {
    rmDir(dest);
  }
});

test('runCli isolates inherited AG_SKILLS_DIR while permitting explicit overrides', () => {
  const dest = tmpDir();
  const cwd = tmpDir();
  const saved = process.env.AG_SKILLS_DIR;
  try {
    fs.mkdirSync(path.join(dest, 'golang-pro'));
    const sentinel = path.join(dest, 'golang-pro', 'SKILL.md');
    fs.writeFileSync(sentinel, 'local instructions');
    process.env.AG_SKILLS_DIR = dest;
    const r = runCli(['install', 'python-pro'], { cwd });
    assert.strictEqual(r.code, 0);
    assert.ok(fs.existsSync(path.join(cwd, '.agent', 'skills', 'python-pro', 'SKILL.md')));
    assert.strictEqual(runCli(['update', 'golang-pro'], { cwd }).code, 1);
    assert.strictEqual(fs.readFileSync(sentinel, 'utf8'), 'local instructions');
    assert.deepStrictEqual(fs.readdirSync(dest), ['golang-pro']);
    assert.match(runCli(['installed'], { cwd, env: { AG_SKILLS_DIR: dest } }).stdout, /golang-pro/);
  } finally {
    if (saved === undefined) delete process.env.AG_SKILLS_DIR;
    else process.env.AG_SKILLS_DIR = saved;
    rmDir(dest);
    rmDir(cwd);
  }
});

test('doctor distinguishes non-directory files and styles NOT WRITABLE in red, not green', () => {
  const root = tmpDir();
  const filePath = path.join(root, 'not-a-dir');
  fs.writeFileSync(filePath, 'plain file');
  const roDir = path.join(root, 'readonly');
  fs.mkdirSync(roDir);
  try {
    const fileRes = runCli(['doctor'], { env: { AG_SKILLS_DIR: filePath } });
    assert.strictEqual(fileRes.code, 0);
    assert.match(fileRes.stdout, /AG_SKILLS_DIR override:.*NOT A DIRECTORY/);
    assert.doesNotMatch(fileRes.stdout, /AG_SKILLS_DIR override:.*MISSING/);

    if (process.platform !== 'win32' && (!process.getuid || process.getuid() !== 0)) {
      fs.chmodSync(roDir, 0o555);
      const roRes = runCli(['doctor'], { env: { AG_SKILLS_DIR: roDir, FORCE_COLOR: '1' } });
      assert.strictEqual(roRes.code, 0);
      assert.match(roRes.stdout, /AG_SKILLS_DIR override:.*\x1b\[31mNOT WRITABLE\x1b\[39m/);
      assert.doesNotMatch(roRes.stdout, /\x1b\[32mNOT WRITABLE/);
    }
  } finally {
    if (process.platform !== 'win32') {
      try { fs.chmodSync(roDir, 0o755); } catch {}
    }
    rmDir(root);
  }
});

test('checkJsonArtifact detects missing, corrupt, invalid-shape, and valid JSON files', () => {
  const { checkJsonArtifact, catalogRepairHint } = require('../bin/cli.js');
  const dir = tmpDir();
  try {
    const missing = checkJsonArtifact(path.join(dir, 'missing.json'));
    assert.strictEqual(missing.ok, false);
    assert.match(missing.label, /MISSING/);

    const corruptPath = path.join(dir, 'corrupt.json');
    fs.writeFileSync(corruptPath, '{ bad json');
    const corrupt = checkJsonArtifact(corruptPath);
    assert.strictEqual(corrupt.ok, false);
    assert.match(corrupt.label, /INVALID/);

    const badShapePath = path.join(dir, 'bad-shape.json');
    fs.writeFileSync(badShapePath, '{"skills":"not-an-array"}');
    const badShape = checkJsonArtifact(badShapePath, d => Array.isArray(d.skills));
    assert.strictEqual(badShape.ok, false);
    assert.match(badShape.label, /INVALID/);

    const goodPath = path.join(dir, 'good.json');
    fs.writeFileSync(goodPath, '{"skills":[]}');
    const good = checkJsonArtifact(goodPath, d => Array.isArray(d.skills));
    assert.strictEqual(good.ok, true);
    assert.match(good.label, /OK/);

    assert.match(catalogRepairHint(dir), /Reinstall @rmyndharis\/antigravity-skills/);
    assert.match(catalogRepairHint(path.resolve(__dirname, '..')), /npm run build:catalog/);
  } finally {
    rmDir(dir);
  }
});

test('list exits non-zero when vault directory is missing and doctor reports corrupt JSON', () => {
  const { spawnSync } = require('node:child_process');
  const root = tmpDir();
  const repoRoot = path.resolve(__dirname, '..');
  try {
    for (const rel of ['bin/cli.js', 'lib/install-skill.js', 'lib/skill-utils.js', 'package.json']) {
      const dest = path.join(root, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(repoRoot, rel), dest);
    }
    fs.writeFileSync(path.join(root, 'catalog.json'), '{ corrupt');
    const env = { ...process.env, AG_SKILLS_DIR: '', FORCE_COLOR: '0', NODE_PATH: path.join(repoRoot, 'node_modules') };

    const listRes = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'list'], { env, encoding: 'utf8' });
    assert.strictEqual(listRes.status, 1);
    assert.match(listRes.stderr, /Error listing skills:/);

    const docRes = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'doctor'], { env, encoding: 'utf8' });
    assert.strictEqual(docRes.status, 0);
    assert.match(docRes.stdout, /Vault directory:.*MISSING/);
    assert.match(docRes.stdout, /catalog\.json: INVALID/);
    assert.match(docRes.stdout, /bundles\.json: MISSING/);
    assert.match(docRes.stdout, /Reinstall @rmyndharis\/antigravity-skills/);

    const searchRes = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'search', 'python'], { env, encoding: 'utf8' });
    assert.strictEqual(searchRes.status, 1);
    assert.match(searchRes.stderr, /Error searching skills:/);
    assert.doesNotMatch(searchRes.stderr, /\bat\s+listSkillIds\b/);

    const statsRes = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'stats'], { env, encoding: 'utf8' });
    assert.strictEqual(statsRes.status, 1);
    assert.match(statsRes.stderr, /Error loading catalog stats:/);
    assert.doesNotMatch(statsRes.stderr, /\bat\s+listSkillIds\b/);

    // Valid skills dir + corrupt catalog + malformed bundles.common falls back cleanly.
    const demoSkill = path.join(root, 'skills', 'demo-skill');
    fs.mkdirSync(demoSkill, { recursive: true });
    fs.writeFileSync(path.join(demoSkill, 'SKILL.md'), '---\nname: demo-skill\ndescription: Demo.\n---\n# Demo\n');
    fs.writeFileSync(path.join(root, 'bundles.json'), '{"bundles":{},"common":"not-an-array"}');

    const fallbackSearch = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'search', 'demo'], { env, encoding: 'utf8' });
    assert.strictEqual(fallbackSearch.status, 0, fallbackSearch.stderr);
    assert.match(fallbackSearch.stderr, /catalog\.json is invalid; using fallback metadata/);
    assert.match(fallbackSearch.stdout, /- demo-skill/);

    const fallbackStats = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'stats'], { env, encoding: 'utf8' });
    assert.strictEqual(fallbackStats.status, 0, fallbackStats.stderr);
    assert.match(fallbackStats.stderr, /catalog\.json is invalid; stats are based on minimal metadata/);
    assert.match(fallbackStats.stdout, /Total skills: 1/);

    // Broken symlink is reported as NOT A DIRECTORY, not MISSING.
    if (process.platform !== 'win32') {
      const brokenLink = path.join(root, 'broken-link');
      fs.symlinkSync(path.join(root, 'does-not-exist'), brokenLink);
      const brokenRes = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'doctor'], {
        env: { ...env, AG_SKILLS_DIR: brokenLink },
        encoding: 'utf8',
      });
      assert.strictEqual(brokenRes.status, 0);
      assert.match(brokenRes.stdout, /AG_SKILLS_DIR override:.*NOT A DIRECTORY/);
      assert.doesNotMatch(brokenRes.stdout, /AG_SKILLS_DIR override:.*MISSING/);
    }

    // Invalid JSON shapes in bundles.json and aliases.json warn instead of degrading silently.
    fs.writeFileSync(path.join(root, 'bundles.json'), '{"bundles":[]}');
    fs.writeFileSync(path.join(root, 'aliases.json'), '{"aliases":[]}');
    const badBundleRes = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'install', '--bundle', 'core-dev'], {
      env: { ...env, AG_SKILLS_DIR: path.join(root, 'out') },
      encoding: 'utf8',
    });
    assert.strictEqual(badBundleRes.status, 1);
    assert.match(badBundleRes.stderr, /bundles\.json.*invalid format/i);
    assert.match(badBundleRes.stderr, /aliases\.json.*invalid format/i);

    // Unreadable vault directory reports NOT READABLE without crashing.
    if (process.platform !== 'win32' && (!process.getuid || process.getuid() !== 0)) {
      const skillsDir = path.join(root, 'skills');
      fs.chmodSync(skillsDir, 0o000);
      try {
        const unreadRes = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'doctor'], { env, encoding: 'utf8' });
        assert.strictEqual(unreadRes.status, 0, unreadRes.stderr);
        assert.match(unreadRes.stdout, /Vault directory:.*NOT READABLE/);
      } finally {
        fs.chmodSync(skillsDir, 0o755);
      }

      // Unsearchable parent directory reports NOT ACCESSIBLE rather than NOT A DIRECTORY.
      const lockedParent = path.join(root, 'locked-parent');
      const hiddenTarget = path.join(lockedParent, 'skills');
      fs.mkdirSync(hiddenTarget, { recursive: true });
      fs.chmodSync(lockedParent, 0o000);
      try {
        const accessRes = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), 'doctor'], {
          env: { ...env, AG_SKILLS_DIR: hiddenTarget, FORCE_COLOR: '1' },
          encoding: 'utf8',
        });
        assert.strictEqual(accessRes.status, 0, accessRes.stderr);
        assert.match(accessRes.stdout, /AG_SKILLS_DIR override:.*\x1b\[31mNOT ACCESSIBLE\x1b\[39m/);
        assert.doesNotMatch(accessRes.stdout, /AG_SKILLS_DIR override:.*NOT A DIRECTORY/);
      } finally {
        fs.chmodSync(lockedParent, 0o755);
      }
    }
  } finally {
    rmDir(root);
  }
});

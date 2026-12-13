const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir, rmDir } = require('./helpers');
const { stripCodeFences, findHelperReferences } = require('../lib/skill-utils');
const { normalizeSkill } = require('../scripts/normalize-frontmatter');

const ROOT = path.resolve(__dirname, '..');
const BODY = '\n## Use this skill when\nA task.\n## Do not use this skill when\nAnother task.\n## Instructions\nFollow the steps.\n';

function fixture(t, content) {
  const root = tmpDir();
  t.after(() => rmDir(root));
  for (const file of ['scripts/validate-skills.js', 'lib/skill-utils.js', 'lib/skill-schema.js']) {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(ROOT, file), dest);
  }
  const skill = path.join(root, 'skills', 'sample');
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(path.join(skill, 'SKILL.md'), content);
  return { root, skill, run() {
    const env = { ...process.env, STRICT: '1', NODE_PATH: path.join(ROOT, 'node_modules') };
    delete env.WRITE_BASELINE;
    delete env.WRITE_BASELINE_YES;
    return spawnSync(process.execPath, [path.join(root, 'scripts', 'validate-skills.js')], { env, encoding: 'utf8' });
  } };
}

test('a skill without name uses its folder name and passes strict validation', t => {
  const f = fixture(t, '---\ndescription: A complete description.\n---\n' + BODY);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
});

test('required headings inside fenced examples do not satisfy strict validation', t => {
  const f = fixture(t, '---\nname: sample\ndescription: Example.\n---\n````markdown\n```\n' + BODY + '\n```\n````\n');
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing "Instructions"/);
});

test('helper links are validated in entrypoints and nested playbooks', t => {
  const f = fixture(t, '---\nname: sample\ndescription: Example.\n---\n' + BODY + '\n- [Guide](references/missing.md)\n');
  fs.mkdirSync(path.join(f.skill, 'resources'));
  fs.writeFileSync(path.join(f.skill, 'resources', 'playbook.md'), '- **assets/missing.json**\n- `scripts/missing.py`\n');
  const result = f.run();
  assert.equal(result.status, 1);
  for (const ref of ['references/missing.md', 'assets/missing.json', 'scripts/missing.py']) assert.ok(result.stderr.includes(ref), result.stderr);
});

test('existing root-relative helpers pass and fenced illustrative paths are ignored', t => {
  const f = fixture(t, '---\nname: sample\ndescription: Example.\n---\n' + BODY + '\n- [Guide](resources/guide.md#setup)\n');
  fs.mkdirSync(path.join(f.skill, 'resources'));
  fs.mkdirSync(path.join(f.skill, 'assets'));
  fs.writeFileSync(path.join(f.skill, 'assets', 'example.json'), '{}');
  fs.writeFileSync(path.join(f.skill, 'resources', 'guide.md'), '- **assets/example.json**\n~~~markdown\n- `scripts/illustration.py`\n~~~\n');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
});

test('commands, encoded links and inline code preserve valid Markdown content', t => {
  const f = fixture(t, '---\nname: sample\ndescription: Example.\n---\n```inline code```\n'
    + BODY.replace(/^## (.+)$/gm, '  ## $1 ##')
    + '\nRun `scripts/check.sh --strict`. Read [setup](resources/setup%20guide.md#setup).\n');
  fs.mkdirSync(path.join(f.skill, 'scripts'));
  fs.mkdirSync(path.join(f.skill, 'resources'));
  fs.writeFileSync(path.join(f.skill, 'scripts', 'check.sh'), 'exit 0\n');
  fs.writeFileSync(path.join(f.skill, 'resources', 'setup guide.md'), '# Setup\n');
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
});

test('helper references cannot traverse outside their skill', t => {
  const f = fixture(t, '---\nname: sample\ndescription: Example.\n---\n' + BODY + '\n- `assets/../../outside.md`\n');
  fs.writeFileSync(path.join(f.root, 'skills', 'outside.md'), 'outside');
  assert.equal(f.run().status, 1);
  fs.writeFileSync(path.join(f.skill, 'SKILL.md'), '---\ndescription: Example.\n---\n' + BODY
    + '\n[Outside](assets/%2e%2e/%2e%2e/outside.md)\n');
  assert.equal(f.run().status, 1);
});

test('fence parsing respects delimiter type, length and unclosed blocks', () => {
  assert.equal(stripCodeFences('before\n````md\n```\nnot prose\n```\n````\nafter'), 'before\n\n\n\n\n\nafter');
  assert.deepEqual(findHelperReferences('```\n`assets/example.json`\n~~~\n`assets/still-code.json`'), []);
  assert.deepEqual(findHelperReferences('See [guide](https://example.com/assets/example.json).'), []);
});

test('normalizing invalid frontmatter leaves the original bytes unchanged', t => {
  const f = fixture(t, '---\nname: [broken\ntools: Read\n---\nOriginal body.\n');
  const file = path.join(f.skill, 'SKILL.md');
  const before = fs.readFileSync(file);
  assert.throws(() => normalizeSkill('sample', path.join(f.root, 'skills')), /Cannot normalize/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('persona and proactive-activation descriptions fail validation', t => {
  for (const [description, message] of [
    ['You are an expert code reviewer.', /not address the agent/],
    ['Review code for defects. Use PROACTIVELY for code quality.', /proactive activation/],
  ]) {
    const result = fixture(t, `---\nname: sample\ndescription: ${description}\n---\n` + BODY).run();
    assert.equal(result.status, 1, description);
    assert.match(result.stderr, message);
  }
});

test('Claude Code-only syntax fails validation in entrypoints and playbooks', t => {
  const f = fixture(t, '---\nname: sample\ndescription: Example.\n---\n' + BODY + '\nTarget: $ARGUMENTS\n');
  fs.mkdirSync(path.join(f.skill, 'resources'));
  fs.writeFileSync(path.join(f.skill, 'resources', 'playbook.md'), '- Use Task tool with subagent_type="debugger"\n');
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Claude Code-only syntax.*SKILL\.md/);
  assert.match(result.stderr, /Claude Code-only syntax.*playbook\.md/);
});

test('[Extended thinking:] notes fail validation in entrypoints and playbooks', t => {
  const f = fixture(t, '---\nname: sample\ndescription: Example.\n---\n[Extended thinking: Internal note.]\n' + BODY);
  fs.mkdirSync(path.join(f.skill, 'resources'));
  fs.writeFileSync(path.join(f.skill, 'resources', 'playbook.md'), '[Extended thinking: Playbook note.]\n');
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Claude Code-only syntax.*SKILL\.md/);
  assert.match(result.stderr, /Claude Code-only syntax.*playbook\.md/);
});

test('validator keeps $ARGUMENTS and Task tool case-sensitive while rejecting [Extended thinking:] case-insensitively', t => {
  const ok = fixture(
    t,
    '---\nname: sample\ndescription: Document $arguments handling cleanly.\n---\n'
      + BODY
      + '\nUse a task tool such as Make or Just.\n```php\n$arguments = ["a", "b"];\n```\n',
  );
  assert.equal(ok.run().status, 0, 'lowercase $arguments and "task tool" must not fail validation');

  const badCase = fixture(t, '---\nname: sample\ndescription: Example.\n---\n[extended thinking: Lowercase note.]\n' + BODY);
  assert.equal(badCase.run().status, 1);
});

test('folder names longer than 64 characters fail validation even when name is omitted', t => {
  const longId = 'a'.repeat(65);
  const f = fixture(t, '---\ndescription: Valid description.\n---\n' + BODY);
  const longDir = path.join(f.root, 'skills', longId);
  fs.renameSync(f.skill, longDir);
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Folder name must be <= 64 characters/);
});

test('normalizeSkill normalizes legacy fields, coerces non-string metadata, and is idempotent', t => {
  const f = fixture(
    t,
    '---\nname: sample\ndescription: Valid description.\ntools: [Read, Bash]\ntags: [python, api]\nauthor: team\nconstructor: custom\nmetadata:\n  count: 42\n  tags: [api, web]\n---\n' + BODY,
  );
  const skillsDir = path.join(f.root, 'skills');
  assert.equal(normalizeSkill('sample', skillsDir), true);

  const afterFirst = fs.readFileSync(path.join(f.skill, 'SKILL.md'), 'utf8');
  assert.match(afterFirst, /allowed-tools: Read Bash/);
  assert.match(afterFirst, /count: "42"|count: '42'/);
  assert.match(afterFirst, /tags: api, web, python/);
  assert.match(afterFirst, /author: team/);
  assert.match(afterFirst, /constructor: custom/);
  assert.doesNotMatch(afterFirst, /native code/);
  assert.match(afterFirst, /---\n\n## Use this skill when/, 'blank line after closing frontmatter must be preserved');
  assert.equal(f.run().status, 0, 'normalized skill should pass strict validation');

  // Re-running on an already-normalized skill with metadata and allowed-tools must be a no-op.
  assert.equal(normalizeSkill('sample', skillsDir), false);
  assert.equal(fs.readFileSync(path.join(f.skill, 'SKILL.md'), 'utf8'), afterFirst);
});

test('validate-chart.sh uses client dry-run and exits non-zero when dependency checks fail', { skip: process.platform === 'win32' }, t => {
  const root = tmpDir();
  t.after(() => rmDir(root));
  const binDir = path.join(root, 'bin');
  const chartDir = path.join(root, 'chart');
  const logFile = path.join(root, 'helm.log');
  fs.mkdirSync(binDir);
  fs.mkdirSync(path.join(chartDir, 'templates'), { recursive: true });
  fs.writeFileSync(path.join(chartDir, 'Chart.yaml'), 'name: demo\nversion: 1.0.0\nappVersion: "1.0.0"\ndependencies:\n  - name: dep\n');
  fs.writeFileSync(path.join(chartDir, 'values.yaml'), 'replicaCount: 1\n');

  const helmStub = path.join(binDir, 'helm');
  fs.writeFileSync(
    helmStub,
    `#!/bin/sh\necho "$@" >> "${logFile}"\nif [ "$1" = "dependency" ] && [ "$FAIL_DEPS" = "1" ]; then exit 1; fi\nexit 0\n`,
    { mode: 0o755 },
  );

  const script = path.join(ROOT, 'skills', 'helm-chart-scaffolding', 'scripts', 'validate-chart.sh');
  const env = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };

  const failRes = spawnSync('bash', [script, chartDir], { env: { ...env, FAIL_DEPS: '1' }, encoding: 'utf8' });
  assert.equal(failRes.status, 1);
  assert.doesNotMatch(failRes.stdout, /All validations passed/);

  const okRes = spawnSync('bash', [script, chartDir], { env, encoding: 'utf8' });
  assert.equal(okRes.status, 0, okRes.stderr);
  assert.match(okRes.stdout, /All validations passed/);
  assert.match(fs.readFileSync(logFile, 'utf8'), /install test-release .* --dry-run=client --debug/);
});

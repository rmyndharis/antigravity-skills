const test = require('node:test');
const assert = require('node:assert');
const { scoreSkill } = require('../bin/cli.js');
const { tokenize, unique } = require('../lib/skill-utils');
const { runCli } = require('./helpers');

function score(skill, query) {
  return scoreSkill(skill, unique(tokenize(query)));
}

test('scoreSkill matches via the triggers field', () => {
  const skill = {
    id: 'some-skill',
    name: 'Some Skill',
    description: 'Generic helper.',
    tags: [],
    triggers: ['kubernetes', 'helm'],
  };
  assert.ok(score(skill, 'kubernetes') > 0, 'trigger token should contribute to score');
});

test('scoreSkill is safe for a skill with no tags and no triggers', () => {
  const skill = { id: 'workflow-patterns', name: 'workflow-patterns', description: 'Patterns.' };
  assert.doesNotThrow(() => score(skill, 'patterns'));
});

test('scoreSkill matches whole words, not fragments of longer words', () => {
  const airflow = { id: 'airflow-dag-patterns', name: 'airflow-dag-patterns', description: 'Build Apache Airflow DAGs.', tags: ['airflow'] };
  const django = { id: 'django-pro', name: 'django-pro', description: 'Master Django with async views.', tags: ['django'] };
  const golang = { id: 'golang-pro', name: 'golang-pro', description: 'Master Go concurrency.', tags: ['golang'] };
  assert.strictEqual(score(airflow, 'ai'), 0);
  assert.strictEqual(score(django, 'go'), 0);
  assert.ok(score(golang, 'go') > 0);
  assert.strictEqual(score(golang, '++'), 0);
});

test('scoreSkill matches word prefixes only for tokens of four or more characters', () => {
  const skill = { id: 'k8s-manifest-generator', name: 'k8s-manifest-generator', description: 'Create Kubernetes manifests.', tags: [] };
  assert.ok(score(skill, 'kube') > 0);
  assert.strictEqual(score(skill, 'kub'), 0);
});

test('search CLI supports single-word, multi-word, limit, and no-match queries', () => {
  const k8s = runCli(['search', 'kubernetes', '--limit', '3']);
  assert.strictEqual(k8s.code, 0, k8s.stderr);
  assert.match(k8s.stdout, /Search results \(3\)/);

  const multi = runCli(['search', 'python', 'packaging', '--limit', '1']);
  assert.strictEqual(multi.code, 0, multi.stderr);
  assert.match(multi.stdout, /- python-packaging/);

  const miss = runCli(['search', 'xyzzyplugh']);
  assert.strictEqual(miss.code, 0, miss.stderr);
  assert.match(miss.stdout, /No matching skills found/);
});

test('list and stats CLI commands report catalog inventory and reject excess arguments', () => {
  const list = runCli(['list']);
  assert.strictEqual(list.code, 0, list.stderr);
  assert.match(list.stdout, /- python-pro/);
  assert.match(list.stdout, /Total: \d+ skills/);

  const listExtra = runCli(['list', 'unexpected']);
  assert.notStrictEqual(listExtra.code, 0);
  assert.match(listExtra.stderr, /too many arguments/i);

  const stats = runCli(['stats']);
  assert.strictEqual(stats.code, 0, stats.stderr);
  assert.match(stats.stdout, /Total skills: \d+/);
  assert.match(stats.stdout, /Category counts:/);
  assert.match(stats.stdout, /- development:/);
});

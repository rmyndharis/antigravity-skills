const fs = require('fs');
const path = require('path');
const yaml = require('yaml');
const { listSkillIds, parseFrontmatter, isPlainObject } = require('../lib/skill-utils');
const { ALLOWED_FIELDS, FIELD_ORDER } = require('../lib/skill-schema');

const ROOT = path.resolve(__dirname, '..');
const SKILLS_DIR = path.join(ROOT, 'skills');

function coerceToString(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    const simple = value.every(item => ['string', 'number', 'boolean'].includes(typeof item));
    return simple ? value.map(item => String(item).trim()).filter(Boolean).join(', ') : JSON.stringify(value);
  }
  if (isPlainObject(value)) {
    return JSON.stringify(value);
  }
  return String(value).trim();
}

// NOTE: metadata list values are comma-joined; individual tags must not contain commas.
function appendMetadata(metadata, key, value) {
  const nextValue = coerceToString(value);
  if (!nextValue) return;
  const currentValue = Object.hasOwn(metadata, key) ? coerceToString(metadata[key]) : '';
  if (!currentValue) {
    metadata[key] = nextValue;
    return;
  }
  const existing = currentValue.split(',').map(part => part.trim()).filter(Boolean);
  const incoming = nextValue.split(',').map(part => part.trim()).filter(Boolean);
  const toAdd = incoming.filter(token => !existing.includes(token));
  metadata[key] = toAdd.length ? [...existing, ...toAdd].join(', ') : currentValue;
}

function collectAllowedTools(value, toolSet) {
  if (!value) return;
  if (typeof value === 'string') {
    value
      .split(/[\s,]+/)
      .map(token => token.trim())
      .filter(Boolean)
      .forEach(token => toolSet.add(token));
    return;
  }
  if (Array.isArray(value)) {
    value
      .map(token => String(token).trim())
      .filter(Boolean)
      .forEach(token => toolSet.add(token));
  }
}

function normalizeSkill(skillId, skillsDir = SKILLS_DIR) {
  const skillPath = path.join(skillsDir, skillId, 'SKILL.md');
  const content = fs.readFileSync(skillPath, 'utf8');
  const { data, body, hasFrontmatter, errors } = parseFrontmatter(content);

  if (errors.length) throw new Error(`Cannot normalize ${skillId}: ${errors.join('; ')}`);
  if (!hasFrontmatter) return false;

  let modified = false;
  const updated = { ...data };
  const metadata = {};
  if (isPlainObject(updated.metadata)) {
    for (const [key, value] of Object.entries(updated.metadata)) {
      if (typeof value === 'string') {
        metadata[key] = value;
      } else {
        const coerced = coerceToString(value);
        if (coerced) metadata[key] = coerced;
        modified = true;
      }
    }
  } else if (updated.metadata !== undefined) {
    appendMetadata(metadata, 'legacy_metadata', updated.metadata);
    modified = true;
  }

  const allowedTools = new Set();
  collectAllowedTools(updated['allowed-tools'], allowedTools);
  collectAllowedTools(updated.tools, allowedTools);
  collectAllowedTools(updated.tool_access, allowedTools);

  if (updated.tools !== undefined) {
    delete updated.tools;
    modified = true;
  }
  if (updated.tool_access !== undefined) {
    delete updated.tool_access;
    modified = true;
  }

  for (const key of Object.keys(updated)) {
    if (ALLOWED_FIELDS.has(key)) continue;
    if (key === 'tags') {
      appendMetadata(metadata, 'tags', updated[key]);
    } else {
      appendMetadata(metadata, key, updated[key]);
    }
    delete updated[key];
    modified = true;
  }

  if (allowedTools.size) {
    const nextAllowedTools = Array.from(allowedTools).join(' ');
    if (updated['allowed-tools'] !== nextAllowedTools) {
      updated['allowed-tools'] = nextAllowedTools;
      modified = true;
    }
  } else if (updated['allowed-tools'] !== undefined) {
    delete updated['allowed-tools'];
    modified = true;
  }

  if (Object.keys(metadata).length) {
    updated.metadata = metadata;
  } else if (updated.metadata !== undefined) {
    delete updated.metadata;
    modified = true;
  }

  if (!modified) return false;

  const ordered = {};
  for (const key of FIELD_ORDER) {
    if (updated[key] !== undefined) {
      ordered[key] = updated[key];
    }
  }

  const fm = yaml.stringify(ordered).trimEnd();
  const next = `---\n${fm}\n---\n${body}`;
  fs.writeFileSync(skillPath, next);
  return true;
}

function run() {
  const skillIds = listSkillIds(SKILLS_DIR);
  let updatedCount = 0;
  for (const skillId of skillIds) {
    if (normalizeSkill(skillId)) updatedCount += 1;
  }
  console.log(`Normalized frontmatter for ${updatedCount} skills.`);
}

if (require.main === module) {
  run();
}

module.exports = { run, normalizeSkill };

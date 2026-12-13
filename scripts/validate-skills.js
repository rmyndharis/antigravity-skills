const fs = require('fs');
const path = require('path');
const { listSkillIds, parseFrontmatter, isPlainObject, stripCodeFences, findHelperReferences } = require('../lib/skill-utils');
const { ALLOWED_FIELDS, LIMITS, NAME_PATTERN } = require('../lib/skill-schema');

const ROOT = path.resolve(__dirname, '..');
const SKILLS_DIR = path.join(ROOT, 'skills');
const BASELINE_PATH = path.join(ROOT, 'validation-baseline.json');

const errors = [];
const warnings = [];
const missingUseSection = [];
const missingDoNotUseSection = [];
const missingInstructionsSection = [];
const longFiles = [];
const unknownFieldSkills = [];
const isStrict = process.argv.includes('--strict')
  || process.env.STRICT === '1'
  || process.env.STRICT === 'true';
const writeBaseline = process.argv.includes('--write-baseline')
  || process.env.WRITE_BASELINE === '1'
  || process.env.WRITE_BASELINE === 'true';
const confirmWriteBaseline = process.argv.includes('--yes')
  || process.env.WRITE_BASELINE_YES === '1';

function validateStringField(fieldName, value, { min = 1, max = Infinity } = {}) {
  if (typeof value !== 'string') {
    return `${fieldName} must be a string.`;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return `${fieldName} cannot be empty.`;
  }
  if (trimmed.length < min) {
    return `${fieldName} must be at least ${min} characters.`;
  }
  if (trimmed.length > max) {
    return `${fieldName} must be <= ${max} characters.`;
  }
  return null;
}

function addError(message) {
  errors.push(message);
}

function addWarning(message) {
  warnings.push(message);
}

function loadBaseline() {
  if (!fs.existsSync(BASELINE_PATH)) {
    return {
      useSection: [],
      doNotUseSection: [],
      instructionsSection: [],
      longFile: [],
    };
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    return {
      useSection: Array.isArray(parsed.useSection) ? parsed.useSection : [],
      doNotUseSection: Array.isArray(parsed.doNotUseSection) ? parsed.doNotUseSection : [],
      instructionsSection: Array.isArray(parsed.instructionsSection) ? parsed.instructionsSection : [],
      longFile: Array.isArray(parsed.longFile) ? parsed.longFile : [],
    };
  } catch (err) {
    addWarning('Failed to parse validation-baseline.json; strict mode may fail.');
    return { useSection: [], doNotUseSection: [], instructionsSection: [], longFile: [] };
  }
}

function addStrictSectionErrors(label, missing, baselineSet) {
  if (!isStrict) return;
  const strictMissing = missing.filter(skillId => !baselineSet.has(skillId));
  if (strictMissing.length) {
    addError(`Missing "${label}" section (strict): ${strictMissing.length} skills (examples: ${strictMissing.slice(0, 5).join(', ')})`);
  }
}

const skillIds = listSkillIds(SKILLS_DIR);

// listSkillIds intentionally skips dirs without SKILL.md; flag them here so the
// validator still catches a skill directory that forgot its SKILL.md.
const rootEntries = fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
  .filter(entry => !entry.name.startsWith('.'));
for (const entry of rootEntries.filter(entry => entry.isSymbolicLink())) {
  addError(`Skill directories must not be symbolic links: ${entry.name}`);
}
const allDirs = rootEntries.filter(entry => entry.isDirectory()).map(entry => entry.name);
const skillIdSet = new Set(skillIds);
for (const dir of allDirs) {
  if (!skillIdSet.has(dir)) {
    addError(`Missing SKILL.md: ${dir}`);
  }
}

const baseline = loadBaseline();
const baselineUse = new Set(baseline.useSection || []);
const baselineDoNotUse = new Set(baseline.doNotUseSection || []);
const baselineInstructions = new Set(baseline.instructionsSection || []);
const baselineLongFile = new Set(baseline.longFile || []);

for (const skillId of skillIds) {
  const skillPath = path.join(SKILLS_DIR, skillId, 'SKILL.md');

  // Defensive TOCTOU guard only: listSkillIds now requires SKILL.md, and the raw-dir
  // scan above is the live missing-SKILL.md detector.
  if (!fs.existsSync(skillPath)) {
    addError(`Missing SKILL.md: ${skillId}`);
    continue;
  }

  const content = fs.readFileSync(skillPath, 'utf8');
  const { data, body, errors: fmErrors, hasFrontmatter } = parseFrontmatter(content);
  const prose = stripCodeFences(body);
  const lineCount = content.split(/\r?\n/).length;

  if (!hasFrontmatter) {
    addError(`Missing frontmatter: ${skillId}`);
  }

  if (fmErrors && fmErrors.length) {
    fmErrors.forEach(error => addError(`Frontmatter parse error (${skillId}): ${error}`));
  }

  if (!NAME_PATTERN.test(skillId)) {
    addError(`Folder name must match ${NAME_PATTERN}: ${skillId}`);
  }
  if (skillId.length > LIMITS.name) {
    addError(`Folder name must be <= ${LIMITS.name} characters: ${skillId}`);
  }

  if (data.name !== undefined) {
    const nameError = validateStringField('name', data.name, { min: 1, max: LIMITS.name });
    if (nameError) {
      addError(`${nameError} (${skillId})`);
    } else {
      const nameValue = String(data.name).trim();
      if (!NAME_PATTERN.test(nameValue)) {
        addError(`name must match ${NAME_PATTERN}: ${skillId}`);
      }
      if (nameValue !== skillId) {
        addError(`name must match folder name: ${skillId} -> ${nameValue}`);
      }
    }
  }

  const descError = data.description === undefined
    ? 'description is required.'
    : validateStringField('description', data.description, { min: 1, max: LIMITS.description });
  if (descError) {
    addError(`${descError} (${skillId})`);
  } else if (/\$ARGUMENTS/.test(data.description) || /\[Extended thinking:/i.test(data.description)) {
    addError(`description must describe the skill without command placeholders. (${skillId})`);
  } else if (/^\s*you are\b/i.test(data.description)) {
    addError(`description must say what the skill does and when to use it, not address the agent. (${skillId})`);
  } else if (/\bPROACTIVELY\b/.test(data.description)) {
    addError(`description must say when to use the skill instead of asking for proactive activation. (${skillId})`);
  }

  if (data.license !== undefined) {
    const licenseError = validateStringField('license', data.license, { min: 1, max: LIMITS.license });
    if (licenseError) {
      addError(`${licenseError} (${skillId})`);
    }
  }

  if (data.compatibility !== undefined) {
    const compatibilityError = validateStringField(
      'compatibility',
      data.compatibility,
      { min: 1, max: LIMITS.compatibility },
    );
    if (compatibilityError) {
      addError(`${compatibilityError} (${skillId})`);
    }
  }

  if (data['allowed-tools'] !== undefined) {
    if (typeof data['allowed-tools'] !== 'string') {
      addError(`allowed-tools must be a space-delimited string. (${skillId})`);
    } else if (!data['allowed-tools'].trim()) {
      addError(`allowed-tools cannot be empty. (${skillId})`);
    }
  }

  if (data.metadata !== undefined) {
    if (!isPlainObject(data.metadata)) {
      addError(`metadata must be a string map/object. (${skillId})`);
    } else {
      for (const [key, value] of Object.entries(data.metadata)) {
        if (typeof value !== 'string') {
          addError(`metadata.${key} must be a string. (${skillId})`);
        }
      }
    }
  }

  if (data && Object.keys(data).length) {
    const unknownFields = Object.keys(data).filter(key => !ALLOWED_FIELDS.has(key));
    if (unknownFields.length) {
      unknownFieldSkills.push(skillId);
      addError(`Unknown frontmatter fields (${skillId}): ${unknownFields.join(', ')}`);
    }
  }

  if (lineCount > LIMITS.skillLines) {
    longFiles.push(skillId);
  }

  if (!/^ {0,3}## Use this skill when(?:[ \t]+#+)?[ \t]*$/m.test(prose)) {
    missingUseSection.push(skillId);
  }

  if (!/^ {0,3}## Do not use(?: this skill when)?(?:[ \t]+#+)?[ \t]*$/m.test(prose)) {
    missingDoNotUseSection.push(skillId);
  }

  if (!/^ {0,3}## Instructions(?:[ \t]+#+)?[ \t]*$/m.test(prose)) {
    missingInstructionsSection.push(skillId);
  }

  const skillDir = path.join(SKILLS_DIR, skillId);
  function checkReferences(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        addError(`Skill files must not be symbolic links: ${path.relative(ROOT, file)}`);
      } else if (entry.isDirectory()) {
        checkReferences(file);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        const document = file === skillPath ? body : fs.readFileSync(file, 'utf8');
        // Claude Code substitutes $ARGUMENTS, provides a Task tool, and uses [Extended thinking:] notes; Antigravity does not.
        if (/\$ARGUMENTS|subagent_type|\bTask tool\b/.test(document) || /\[Extended thinking:/i.test(document)) {
          addError(`Claude Code-only syntax ($ARGUMENTS, Task tool, subagent_type, [Extended thinking:]) in ${path.relative(ROOT, file)}`);
        }
        for (const rel of findHelperReferences(document)) {
          const target = path.resolve(skillDir, rel);
          if (!target.startsWith(skillDir + path.sep) || !fs.existsSync(target)) {
            addError(`Referenced file not found or outside skill (${path.relative(ROOT, file)}): ${rel}`);
          }
        }
      }
    }
  }
  checkReferences(skillDir);
}

if (missingUseSection.length) {
  addWarning(`Missing "Use this skill when" section: ${missingUseSection.length} skills (examples: ${missingUseSection.slice(0, 5).join(', ')})`);
}

if (missingDoNotUseSection.length) {
  addWarning(`Missing "Do not use" section: ${missingDoNotUseSection.length} skills (examples: ${missingDoNotUseSection.slice(0, 5).join(', ')})`);
}

if (missingInstructionsSection.length) {
  addWarning(`Missing "Instructions" section: ${missingInstructionsSection.length} skills (examples: ${missingInstructionsSection.slice(0, 5).join(', ')})`);
}

if (longFiles.length) {
  addWarning(`SKILL.md over ${LIMITS.skillLines} lines: ${longFiles.length} skills (examples: ${longFiles.slice(0, 5).join(', ')})`);
}

if (unknownFieldSkills.length) {
  addWarning(`Unknown frontmatter fields detected: ${unknownFieldSkills.length} skills (examples: ${unknownFieldSkills.slice(0, 5).join(', ')})`);
}

addStrictSectionErrors('Use this skill when', missingUseSection, baselineUse);
addStrictSectionErrors('Do not use', missingDoNotUseSection, baselineDoNotUse);
addStrictSectionErrors('Instructions', missingInstructionsSection, baselineInstructions);
addStrictSectionErrors(`SKILL.md line count <= ${LIMITS.skillLines}`, longFiles, baselineLongFile);

if (writeBaseline) {
  const toGrandfather = {
    useSection: [...missingUseSection].sort(),
    doNotUseSection: [...missingDoNotUseSection].sort(),
    instructionsSection: [...missingInstructionsSection].sort(),
    longFile: [...longFiles].sort(),
  };
  const totalGrandfathered = Object.values(toGrandfather).reduce((sum, arr) => sum + arr.length, 0);

  console.warn('\n⚠ --write-baseline will grandfather the following soft violations,');
  console.warn('  silencing them in strict mode (CI). Review carefully:');
  for (const [key, arr] of Object.entries(toGrandfather)) {
    console.warn(`  - ${key}: ${arr.length}`);
  }

  if (!confirmWriteBaseline) {
    if (totalGrandfathered === 0) {
      console.warn('\nNothing to grandfather — no soft violations. Baseline not written.');
    } else {
      console.warn(`\nNot written. Re-run with --yes to grandfather ${totalGrandfathered} violation(s).`);
    }
  } else {
    const baselineData = { generatedAt: new Date().toISOString(), ...toGrandfather };
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(baselineData, null, 2));
    console.log(`Baseline written to ${BASELINE_PATH}`);
  }
}

if (warnings.length) {
  console.warn('Warnings:');
  for (const warning of warnings) {
    console.warn(`- ${warning}`);
  }
}

if (errors.length) {
  console.error('\nErrors:');
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log(`Validation passed for ${skillIds.length} skills.`);

#!/usr/bin/env node

const { Command } = require('commander');
const fs = require('fs-extra');
const path = require('path');
const chalk = require('chalk');
const os = require('os');
const { isPlainObject, listSkillIds, readSkill, tokenize, unique, truncate } = require('../lib/skill-utils');
const { installSkill } = require('../lib/install-skill');
const { version } = require('../package.json');

const program = new Command();

// Resolve paths
const PACKAGE_ROOT = path.resolve(__dirname, '..');
const SKILLS_SOURCE_DIR = path.join(PACKAGE_ROOT, 'skills');
const CATALOG_PATH = path.join(PACKAGE_ROOT, 'catalog.json');
const BUNDLES_PATH = path.join(PACKAGE_ROOT, 'bundles.json');
const ALIASES_PATH = path.join(PACKAGE_ROOT, 'aliases.json');

// Define destinations. The Antigravity App, CLI, and IDE all read global skills from ~/.gemini/config/skills.
const GLOBAL_SKILLS_DIR = path.join(os.homedir(), '.gemini', 'config', 'skills');
// Earlier versions installed global skills here; only the standalone IDE still reads it.
const LEGACY_GLOBAL_SKILLS_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'skills');
const LOCAL_SKILLS_DIR = path.join(process.cwd(), '.agent', 'skills');

// Allow overriding the install location for both scopes via an env var.
// The override is a destination only; the skill source stays guarded under SKILLS_SOURCE_DIR.
function resolveTargetDir(global) {
  if (process.env.AG_SKILLS_DIR) {
    const raw = process.env.AG_SKILLS_DIR.replace(/^~(?=$|[/\\])/, os.homedir());
    return path.resolve(raw);
  }
  return global ? GLOBAL_SKILLS_DIR : LOCAL_SKILLS_DIR;
}

function noteLegacyGlobalDir(global) {
  if (global && !process.env.AG_SKILLS_DIR && fs.existsSync(LEGACY_GLOBAL_SKILLS_DIR)) {
    console.log(chalk.gray(`Global skills installed by earlier versions remain in ${LEGACY_GLOBAL_SKILLS_DIR}. Set AG_SKILLS_DIR to that path to list or update them.`));
  }
}

program
  .name('ag-skills')
  .description('Manage Antigravity Skills')
  .version(version)
  .allowExcessArguments(false);

function loadJson(filePath, label) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (label) {
      console.warn(chalk.yellow(`Warning: ${label} is present but could not be parsed (${err.message}).`));
    }
    return null;
  }
}

function loadCatalog() {
  // No label: a corrupt catalog.json already warns via the _fallback path below; avoid a double warning.
  const catalogExists = fs.existsSync(CATALOG_PATH);
  const catalog = loadJson(CATALOG_PATH);
  if (isPlainObject(catalog) && Array.isArray(catalog.skills)) {
    return catalog;
  }

  const skillIds = listSkillIds(SKILLS_SOURCE_DIR);
  const skills = skillIds.map(skillId => {
    const skill = readSkill(SKILLS_SOURCE_DIR, skillId);
    const tags = unique([...(skill.tags || []), ...tokenize(skillId)]);
    return {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      tags,
      category: 'general',
    };
  });

  return {
    skills,
    total: skills.length,
    _fallback: true,
    _fallbackReason: catalogExists ? 'invalid' : 'missing',
  };
}

function warnCatalogFallback(catalog, suffix = 'using fallback metadata.') {
  if (!catalog._fallback) return;
  const detail = catalog._fallbackReason === 'invalid' ? 'is invalid' : 'not found';
  console.warn(chalk.yellow(`Warning: catalog.json ${detail}; ${suffix}`));
}

function loadBundles() {
  const bundles = loadJson(BUNDLES_PATH, 'bundles.json');
  if (bundles && isPlainObject(bundles.bundles)) {
    return {
      ...bundles,
      common: Array.isArray(bundles.common) ? bundles.common : [],
    };
  }
  if (bundles !== null) {
    console.warn(chalk.yellow('Warning: bundles.json is present but has an invalid format.'));
  }
  return { bundles: {}, common: [] };
}

function loadAliases() {
  const aliases = loadJson(ALIASES_PATH, 'aliases.json');
  if (aliases && isPlainObject(aliases.aliases)) return aliases.aliases;
  if (aliases !== null) {
    console.warn(chalk.yellow('Warning: aliases.json is present but has an invalid format.'));
  }
  return {};
}

function sanitizeSkillId(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized || !/^[a-z0-9-]+$/.test(normalized)) return null;
  return normalized;
}

function resolveSkillId(input, aliases) {
  const sanitized = sanitizeSkillId(input);
  if (!sanitized) return null;
  const resolved = Object.prototype.hasOwnProperty.call(aliases, sanitized)
    ? aliases[sanitized]
    : sanitized;
  return typeof resolved === 'string' ? sanitizeSkillId(resolved) : null;
}

function resolveSkillPath(skillId) {
  const resolved = path.resolve(SKILLS_SOURCE_DIR, skillId);
  if (!resolved.startsWith(SKILLS_SOURCE_DIR + path.sep)) return null;
  return resolved;
}

// Whole words keep short queries precise ("ai" no longer matches "airflow");
// tokens of four or more characters also match word prefixes ("kube" finds "kubernetes").
function hasWord(words, token) {
  return words.includes(token) || (token.length >= 4 && words.some(word => word.startsWith(token)));
}

function scoreSkill(skill, queryTokens) {
  if (!queryTokens.length) return 0;
  const tags = Array.isArray(skill.tags) ? skill.tags : [];
  const triggers = Array.isArray(skill.triggers) ? skill.triggers : [];
  const words = tokenize(`${skill.id} ${skill.name || ''} ${skill.description || ''} ${tags.join(' ')} ${triggers.join(' ')}`);
  const idWords = tokenize(skill.id);
  let score = ` ${words.join(' ')} `.includes(` ${queryTokens.join(' ')} `) ? 5 : 0;

  for (const token of queryTokens) {
    if (hasWord(idWords, token)) score += 3;
    if (hasWord(words, token)) score += 2;
  }

  return score;
}

function collectOption(value, previous) {
  const items = Array.isArray(previous) ? previous : [];
  const parts = String(value)
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
  return items.concat(parts);
}

function parseLimit(value) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) return 20;
  return parsed;
}

function checkDir(dirPath) {
  try {
    fs.lstatSync(dirPath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { exists: false, isDir: false, writable: false, accessible: true };
    }
    if (err.code === 'EACCES' || err.code === 'EPERM') {
      return { exists: true, isDir: false, writable: false, accessible: false };
    }
    return { exists: true, isDir: false, writable: false, accessible: true };
  }

  let stat;
  try {
    stat = fs.statSync(dirPath);
  } catch (err) {
    if (err.code === 'EACCES' || err.code === 'EPERM') {
      return { exists: true, isDir: false, writable: false, accessible: false };
    }
    return { exists: true, isDir: false, writable: false, accessible: true };
  }

  if (!stat.isDirectory()) {
    return { exists: true, isDir: false, writable: false, accessible: true };
  }

  try {
    fs.accessSync(dirPath, fs.constants.W_OK);
    return { exists: true, isDir: true, writable: true, accessible: true };
  } catch {
    return { exists: true, isDir: true, writable: false, accessible: true };
  }
}

function formatDirStatus(status) {
  if (!status.exists) return chalk.red('MISSING');
  if (status.accessible === false) return chalk.red('NOT ACCESSIBLE');
  if (!status.isDir) return chalk.red('NOT A DIRECTORY');
  if (!status.writable) return chalk.red('NOT WRITABLE');
  return chalk.green('OK');
}

function checkJsonArtifact(filePath, isValid) {
  if (!fs.existsSync(filePath)) {
    return { ok: false, label: chalk.red('MISSING') };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (isValid && !isValid(parsed)) {
      return { ok: false, label: chalk.red('INVALID') };
    }
    return { ok: true, label: chalk.green('OK') };
  } catch {
    return { ok: false, label: chalk.red('INVALID') };
  }
}

function catalogRepairHint(rootDir = PACKAGE_ROOT) {
  if (fs.existsSync(path.join(rootDir, 'scripts', 'build-catalog.js'))) {
    return 'Run npm run build:catalog from the repository root to regenerate catalog files.';
  }
  return 'Reinstall @rmyndharis/antigravity-skills to restore catalog metadata.';
}

async function listInstalledSkills(targetDir) {
  const entries = await fs.readdir(targetDir, { withFileTypes: true });
  return entries
    .filter(entry => !entry.name.startsWith('.') && entry.isDirectory())
    .map(entry => entry.name)
    .sort();
}

program
  .command('list')
  .description('List all available skills in the vault')
  .action(() => {
    try {
      const skills = listSkillIds(SKILLS_SOURCE_DIR);
      console.log(chalk.bold('\nAvailable Skills:\n'));
      skills.forEach(skill => {
        console.log(`- ${chalk.cyan(skill)}`);
      });
      console.log(chalk.green(`\nTotal: ${skills.length} skills`));
    } catch (err) {
      console.error(chalk.red('Error listing skills:'), err.message);
      process.exitCode = 1;
    }
  });

program
  .command('search <query...>')
  .description('Search skills by name, description, and tags')
  .option('-l, --limit <number>', 'Limit results', parseLimit, 20)
  .action((queryParts, options) => {
    const queryText = queryParts.join(' ').toLowerCase().trim();
    if (!queryText) {
      console.error(chalk.red('Error: Please provide a search query.'));
      process.exit(1);
    }

    let catalog;
    try {
      catalog = loadCatalog();
    } catch (err) {
      console.error(chalk.red('Error searching skills:'), err.message);
      process.exitCode = 1;
      return;
    }

    warnCatalogFallback(catalog);

    const queryTokens = unique(tokenize(queryText));
    const results = (catalog.skills || [])
      .filter(skill => skill && typeof skill.id === 'string')
      .map(skill => ({
        skill,
        score: scoreSkill(skill, queryTokens),
      }))
      .filter(result => result.score > 0)
      .sort((a, b) => b.score - a.score || a.skill.id.localeCompare(b.skill.id))
      .slice(0, options.limit || 20);

    if (!results.length) {
      console.log(chalk.yellow('No matching skills found.'));
      return;
    }

    console.log(chalk.bold(`\nSearch results (${results.length}):\n`));
    for (const result of results) {
      const description = truncate(result.skill.description || '', 100);
      const tags = (Array.isArray(result.skill.tags) ? result.skill.tags : []).slice(0, 6).join(', ');
      console.log(`- ${chalk.cyan(result.skill.id)}${description ? ` - ${description}` : ''}`);
      if (tags) {
        console.log(`  ${chalk.gray(`tags: ${tags}`)}`);
      }
    }
  });

program
  .command('install [skillName]')
  .description('Install a skill to your workspace or globally')
  .option('-g, --global', 'Install to the global skills directory (~/.gemini/config/skills)')
  .option('-a, --all', 'Install ALL skills')
  .option('-t, --tag <tag>', 'Install skills by tag (repeatable)', collectOption, [])
  .option('-b, --bundle <bundle>', 'Install a curated bundle')
  .option('-f, --force', 'Overwrite skills that are already installed')
  .action(async (skillName, options) => {
    const targetDir = resolveTargetDir(options.global);
    const aliases = loadAliases();
    const hasSkillName = typeof skillName === 'string' && skillName.trim().length > 0;
    const bundleName = options.bundle ? options.bundle.toLowerCase().trim() : '';
    const hasBundle = Boolean(bundleName);
    const hasTags = Array.isArray(options.tag) && options.tag.length > 0;
    const hasAll = Boolean(options.all);
    const selectedInputs = [hasSkillName, hasAll, hasBundle, hasTags].filter(Boolean);

    if (selectedInputs.length === 0) {
      console.error(chalk.red('Error: Please specify a skill name or use --all/--tag/--bundle'));
      process.exit(1);
    }

    if (selectedInputs.length > 1) {
      console.error(chalk.red('Error: Choose only one of skill name, --all, --tag, or --bundle'));
      process.exit(1);
    }

    try {
      console.log(chalk.gray(`Target directory: ${targetDir}`));

      let skillsToInstall = [];

      if (hasAll) {
        console.warn(chalk.yellow('Warning: Installing all skills increases token usage and activation noise.'));
        skillsToInstall = listSkillIds(SKILLS_SOURCE_DIR);
      } else if (hasBundle) {
        const bundles = loadBundles();
        const bundle = Object.hasOwn(bundles.bundles, bundleName)
          ? bundles.bundles[bundleName]
          : null;
        if (!bundle) {
          console.error(chalk.red(`Bundle '${bundleName}' not found.`));
          const available = Object.keys(bundles.bundles).sort();
          if (available.length) {
            console.log(chalk.gray(`Available bundles: ${available.join(', ')}`));
          } else {
            console.log(chalk.gray(catalogRepairHint()));
          }
          process.exit(1);
        }
        if (!Array.isArray(bundle.skills) || bundle.skills.length === 0) {
          console.error(chalk.red(`Bundle '${bundleName}' has no skills.`));
          process.exit(1);
        }
        skillsToInstall = bundle.skills;
      } else if (hasTags) {
        const catalog = loadCatalog();
        warnCatalogFallback(catalog);
        const tagSet = new Set(options.tag.map(tag => tag.toLowerCase().trim()).filter(Boolean));
        skillsToInstall = (catalog.skills || [])
          .filter(skill => skill && Array.isArray(skill.tags) && skill.tags.some(tag => tagSet.has(String(tag).toLowerCase())))
          .map(skill => skill.id);

        if (!skillsToInstall.length) {
          console.error(chalk.red(`No skills found for tags: ${Array.from(tagSet).join(', ')}`));
          process.exit(1);
        }
      } else if (hasSkillName) {
        const resolved = resolveSkillId(skillName.trim(), aliases);
        if (!resolved) {
          console.error(chalk.red(`Invalid skill name: '${skillName}'`));
          process.exit(1);
        }
        skillsToInstall = [resolved];
      }

      skillsToInstall = unique(skillsToInstall);
      if (!skillsToInstall.length) {
        console.log(chalk.yellow('No skills to install.'));
        return;
      }

      let installedCount = 0;
      let skippedCount = 0;
      let failedCount = 0;

      for (const skill of skillsToInstall) {
        const safeSkill = sanitizeSkillId(skill);
        if (!safeSkill) {
          console.error(chalk.red(`Invalid skill name: '${skill}'`));
          failedCount += 1;
          continue;
        }
        const sourcePath = resolveSkillPath(safeSkill);
        if (!sourcePath || !await fs.pathExists(sourcePath)) {
          console.error(chalk.red(`Skill '${safeSkill}' not found in vault.`));
          failedCount += 1;
          continue;
        }

        const destPath = path.join(targetDir, safeSkill);
        try {
          if (await installSkill(sourcePath, destPath, options.force)) {
            console.log(`${chalk.green('✔ Installed:')} ${safeSkill}`);
            installedCount += 1;
          } else {
            console.warn(chalk.yellow(`Skipped (already installed): ${safeSkill}`));
            skippedCount += 1;
          }
        } catch (err) {
          console.error(chalk.red(`Failed to install '${safeSkill}':`), err.message);
          failedCount += 1;
        }
      }

      console.log('');
      console.log(`Installed: ${installedCount}, skipped: ${skippedCount}, failed: ${failedCount}`);

      if (installedCount > 0) {
        if (!failedCount) console.log(chalk.bold.green('Installation complete!'));
        console.log('Restart your agent session to see changes.');
        if (skippedCount > 0) {
          console.log(chalk.gray('Use --force to overwrite already-installed skills.'));
        }
        if (failedCount > 0) {
          console.error(chalk.red(`${failedCount} requested skill(s) could not be installed.`));
          process.exitCode = 1;
        }
      } else if (failedCount > 0) {
        console.error(chalk.red('No skills were installed.'));
        process.exitCode = 1;
      } else {
        console.log(chalk.yellow('Nothing to do: all requested skills are already installed.'));
      }
    } catch (err) {
      console.error(chalk.red('Installation failed:'), err.message);
      process.exit(1);
    }
  });

program
  .command('installed')
  .description('List skills installed in your workspace')
  .option('-g, --global', 'List globally installed skills')
  .action(async (options) => {
    const targetDir = resolveTargetDir(options.global);
    noteLegacyGlobalDir(options.global);

    try {
      if (!await fs.pathExists(targetDir)) {
        console.log(chalk.yellow(`No skills directory found at: ${targetDir}`));
        return;
      }

      const filteredSkills = await listInstalledSkills(targetDir);

      if (filteredSkills.length === 0) {
        console.log(chalk.yellow('No skills installed.'));
        return;
      }

      const scopeLabel = process.env.AG_SKILLS_DIR
        ? 'AG_SKILLS_DIR override'
        : (options.global ? 'Global' : 'Local');
      console.log(chalk.bold(`\nInstalled Skills (${scopeLabel}):\n`));
      filteredSkills.forEach(skill => {
        console.log(`- ${chalk.green(skill)}`);
      });
      console.log(chalk.gray(`\nLocation: ${targetDir}`));
    } catch (err) {
      console.error(chalk.red('Error listing installed skills:'), err.message);
      process.exitCode = 1;
    }
  });

program
  .command('update [skillName]')
  .description('Update installed skills from the vault')
  .option('-g, --global', 'Update globally installed skills')
  .action(async (skillName, options) => {
    const targetDir = resolveTargetDir(options.global);
    noteLegacyGlobalDir(options.global);
    const aliases = loadAliases();

    try {
      if (!await fs.pathExists(targetDir)) {
        console.error(chalk.red(`No installation found at: ${targetDir}`));
        process.exitCode = 1;
        return;
      }

      let skillsToUpdate = [];
      if (skillName) {
        const resolved = resolveSkillId(skillName, aliases);
        if (!resolved) {
          console.error(chalk.red(`Invalid skill name: '${skillName}'`));
          process.exitCode = 1;
          return;
        }
        if ((await listInstalledSkills(targetDir)).includes(resolved)) {
          skillsToUpdate.push(resolved);
        } else {
          console.error(chalk.red(`Skill '${skillName}' is not installed.`));
          process.exitCode = 1;
          return;
        }
      } else {
        skillsToUpdate = await listInstalledSkills(targetDir);
      }

      if (skillsToUpdate.length === 0) {
        console.log(chalk.yellow('No skills to update.'));
        return;
      }

      console.log(chalk.bold(`Updating ${skillsToUpdate.length} skills...\n`));

      let updatedCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      for (const skill of skillsToUpdate) {
        const safeSkill = sanitizeSkillId(skill);
        if (!safeSkill || safeSkill !== skill) {
          console.warn(chalk.yellow(`Warning: invalid skill name '${skill}'. Skipping.`));
          skippedCount += 1;
          continue;
        }

        const sourcePath = resolveSkillPath(safeSkill);
        const destPath = path.join(targetDir, safeSkill);

        if (!sourcePath || !await fs.pathExists(sourcePath)) {
          console.warn(chalk.yellow(`⚠ Warning: Skill '${safeSkill}' no longer exists in vault. Skipping.`));
          if (skillName) failedCount += 1;
          else skippedCount += 1;
          continue;
        }

        try {
          await installSkill(sourcePath, destPath, true);
          console.log(`${chalk.green('✔ Updated:')} ${safeSkill}`);
          updatedCount += 1;
        } catch (err) {
          console.error(chalk.red(`Failed to update '${safeSkill}':`), err.message);
          failedCount += 1;
        }
      }

      console.log(`\nUpdated: ${updatedCount}, skipped: ${skippedCount}, failed: ${failedCount}`);
      if (failedCount) process.exitCode = 1;
      else if (updatedCount && !skippedCount) console.log(chalk.bold.green('Update complete!'));
      else if (!updatedCount) console.log(chalk.yellow('No skills were updated.'));
    } catch (err) {
      console.error(chalk.red('Update failed:'), err.message);
      process.exit(1);
    }
  });

program
  .command('doctor')
  .description('Check install paths and catalog metadata')
  .action(() => {
    const vaultStatus = checkDir(SKILLS_SOURCE_DIR);
    const localStatus = checkDir(LOCAL_SKILLS_DIR);
    const globalStatus = checkDir(GLOBAL_SKILLS_DIR);

    console.log(chalk.bold('\nEnvironment Check:\n'));

    if (vaultStatus.exists && vaultStatus.isDir) {
      try {
        const count = listSkillIds(SKILLS_SOURCE_DIR).length;
        console.log(`Vault directory: ${SKILLS_SOURCE_DIR} (${chalk.green('OK')}, ${count} skills)`);
      } catch (err) {
        console.log(`Vault directory: ${SKILLS_SOURCE_DIR} (${chalk.red('NOT READABLE')}: ${err.message})`);
      }
    } else if (vaultStatus.accessible === false) {
      console.log(`Vault directory: ${SKILLS_SOURCE_DIR} (${chalk.red('NOT READABLE')})`);
    } else if (vaultStatus.exists) {
      console.log(`Vault directory: ${SKILLS_SOURCE_DIR} (${chalk.red('NOT A DIRECTORY')})`);
    } else {
      console.log(`Vault directory: ${SKILLS_SOURCE_DIR} (${chalk.red('MISSING')})`);
    }

    const catalogStatus = checkJsonArtifact(CATALOG_PATH, data => isPlainObject(data) && Array.isArray(data.skills));
    console.log(`catalog.json: ${catalogStatus.label}`);

    const bundlesStatus = checkJsonArtifact(BUNDLES_PATH, data => isPlainObject(data) && isPlainObject(data.bundles));
    console.log(`bundles.json: ${bundlesStatus.label}`);

    const aliasesStatus = checkJsonArtifact(ALIASES_PATH, data => isPlainObject(data) && isPlainObject(data.aliases));
    console.log(`aliases.json: ${aliasesStatus.label}`);

    console.log('');
    console.log(`Local skills dir: ${LOCAL_SKILLS_DIR} (${formatDirStatus(localStatus)})`);
    if (!localStatus.exists) {
      console.log(chalk.gray(`Create with: mkdir -p ${LOCAL_SKILLS_DIR}`));
    }

    console.log(`Global skills dir: ${GLOBAL_SKILLS_DIR} (${formatDirStatus(globalStatus)})`);
    if (!globalStatus.exists) {
      console.log(chalk.gray(`Create with: mkdir -p ${GLOBAL_SKILLS_DIR}`));
    }
    if (fs.existsSync(LEGACY_GLOBAL_SKILLS_DIR)) {
      console.log(`Legacy global dir: ${LEGACY_GLOBAL_SKILLS_DIR} (read only by the standalone IDE; manage it with AG_SKILLS_DIR)`);
    }

    if (process.env.AG_SKILLS_DIR) {
      const overrideDir = resolveTargetDir(false);
      const overrideStatus = checkDir(overrideDir);
      console.log(`AG_SKILLS_DIR override: ${overrideDir} (${formatDirStatus(overrideStatus)})`);
      console.log(chalk.gray('Active install/update target (overrides local/global).'));
    }

    if (!catalogStatus.ok || !bundlesStatus.ok || !aliasesStatus.ok) {
      console.log('');
      console.log(chalk.gray(catalogRepairHint()));
    }
  });

program
  .command('stats')
  .description('Show catalog statistics')
  .action(() => {
    let catalog;
    try {
      catalog = loadCatalog();
    } catch (err) {
      console.error(chalk.red('Error loading catalog stats:'), err.message);
      process.exitCode = 1;
      return;
    }

    const bundles = loadBundles();
    const total = catalog.total || (catalog.skills || []).length;

    warnCatalogFallback(catalog, 'stats are based on minimal metadata.');

    const categoryCounts = new Map();
    for (const skill of catalog.skills || []) {
      const category = (skill && skill.category) || 'general';
      categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
    }

    const sortedCategories = Array.from(categoryCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

    console.log(chalk.bold('\nCatalog Stats:\n'));
    console.log(`Total skills: ${total}`);
    console.log('');

    console.log('Category counts:');
    sortedCategories.forEach(([category, count]) => {
      console.log(`- ${category}: ${count}`);
    });

    if (Array.isArray(bundles.common) && bundles.common.length) {
      console.log('');
      console.log(`Common skills (curated): ${bundles.common.join(', ')}`);
    }
  });

function main() {
  program.parse(process.argv);
}

if (require.main === module) {
  main();
} else {
  module.exports = {
    loadJson,
    sanitizeSkillId,
    resolveSkillId,
    resolveSkillPath,
    resolveTargetDir,
    checkDir,
    formatDirStatus,
    checkJsonArtifact,
    catalogRepairHint,
    scoreSkill,
    truncate,
    parseLimit,
    collectOption,
  };
}

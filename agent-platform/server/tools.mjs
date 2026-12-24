/**
 * email_agent tool handler registry.
 * Each handler: async (input, config) => outputJson. `config` is the
 * `emailAgent` section of agent-config.yml (paths/regions/branchAuthor/baseBranch).
 * Keep handlers small and composable — this is the single place new
 * email_agent tools get registered as they're implemented one by one.
 */
import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync } from 'fs';
import * as git from './git.mjs';
import * as fsx from './fs.mjs';
import * as doc from './doc.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolve the correct venusMc DB config for a given region.
 * Looks up {region}-presit.venusMc in mysql-environments.json first,
 * then falls back to shared.venusMc, then to normalConfig.mcDbConfig.
 */
function resolveMcDbConfig(region, normalConfig) {
  const regionKey = `${region.toLowerCase()}-presit`;
  try {
    const envPath = path.resolve(__dirname, '../config/mysql-environments.json');
    const envConfig = JSON.parse(readFileSync(envPath, 'utf8'));
    const regionDb = envConfig?.environments?.[regionKey]?.venusMc;
    if (regionDb) {
      return {
        host: regionDb.host,
        port: regionDb.port || 3306,
        database: regionDb.database,
        username: regionDb.username,
        password: regionDb.password,
      };
    }
    const sharedDb = envConfig?.shared?.venusMc;
    if (sharedDb) {
      return {
        host: sharedDb.host,
        port: sharedDb.port || 3306,
        database: sharedDb.database,
        username: sharedDb.username,
        password: sharedDb.password,
      };
    }
  } catch (_) { /* fall through to mcDbConfig */ }
  return normalConfig.mcDbConfig;
}

function resolvePathTemplate(template, { region, templateCode }) {
  let resolved = template;
  if (region) resolved = resolved.replaceAll('{REGION}', region);
  if (templateCode) resolved = resolved.replaceAll('{templateCode}', templateCode);
  return resolved;
}

const PATH_KEYS = ['emailRootPath', 'attachmentRootPath', 'templateBasePath', 'templateRenderPath'];

export const toolHandlers = {
  /** Resolve a configured path template (emailRootPath/attachmentRootPath/...) to an absolute path. */
  async 'path-resolver'(input, config) {
    const { region, templateCode, pathKey } = input;
    if (!PATH_KEYS.includes(pathKey)) {
      throw new Error(`Unknown pathKey "${pathKey}". Expected one of: ${PATH_KEYS.join(', ')}`);
    }
    if (region && !config.regions.includes(region)) {
      throw new Error(`Unknown region "${region}". Expected one of: ${config.regions.join(', ')}`);
    }
    const relative = resolvePathTemplate(config[pathKey], { region, templateCode });
    const resolvedPath = path.join(config.emailTemplatePath, relative);
    return { resolvedPath, relative };
  },

  /** Read a text file's content. */
  async 'fs-read-file'(input) {
    return fsx.readFile(input.path);
  },

  /** Create/overwrite a text file (parent dirs auto-created). */
  async 'fs-write-file'(input) {
    return fsx.writeFile(input.path, input.content ?? '');
  },

  /** Copy a baseTemplate file's content to a new destination path. */
  async 'fs-copy-template'(input) {
    return fsx.copyFile(input.srcPath, input.destPath);
  },

  /** List a directory (used by attachment-structure-split and friends). */
  async 'fs-list-dir'(input) {
    return { entries: await fsx.listDir(input.path) };
  },

  /** Parse a requirement Word (.docx) document into structured sections. */
  async 'word-parse'(input) {
    return doc.wordParse(input.wordPath);
  },

  /** Line-level diff between two text blobs, classified as content vs format. */
  async 'html-diff-compare'(input) {
    return doc.htmlDiff(input.contentA, input.contentB);
  },

  /** checkout master -> pull -> checkout/create the working branch. */
  async 'git-sync-branch'(input, config) {
    const repoPath = config.emailTemplatePath;
    const { branchType, jiraNo, author, shortMsg, branch, confirmNewBranch } = input;

    if (branch) {
      if (await git.branchExists(repoPath, branch)) {
        await git.checkout(repoPath, branch);
        return { currentBranch: branch, created: false, reused: true };
      }
      await git.checkout(repoPath, config.baseBranch);
      await git.pull(repoPath);
      await git.checkoutNewBranch(repoPath, branch, config.baseBranch);
      return { currentBranch: branch, created: true, reused: false };
    }

    const computedBranch = `${branchType}/${jiraNo}_${author || config.branchAuthor}_${shortMsg}`;

    // If a branch for this jiraNo already exists, reuse it (one branch per jiraNo)
    if (jiraNo) {
      const existing = await git.listBranchesContaining(repoPath, jiraNo);
      if (existing.length > 0) {
        // Prefer exact match, otherwise use the first existing branch
        const reuseBranch = existing.includes(computedBranch)
          ? computedBranch
          : existing[0];
        await git.checkout(repoPath, reuseBranch);
        return { currentBranch: reuseBranch, created: false, reused: true };
      }
    }

    await git.checkout(repoPath, config.baseBranch);
    await git.pull(repoPath);
    await git.checkoutNewBranch(repoPath, computedBranch, config.baseBranch);
    return { currentBranch: computedBranch, created: true, reused: false };
  },

  /** git status --porcelain + diff --stat for the working tree. */
  async 'git-diff-status'(_input, config) {
    const repoPath = config.emailTemplatePath;
    const [changedFiles, diffStat, currentBranch] = await Promise.all([
      git.statusPorcelain(repoPath),
      git.diffStat(repoPath),
      git.getCurrentBranch(repoPath),
    ]);
    return { currentBranch, changedFiles, diffStat };
  },

  /** git add -A && git commit -m <message>. */
  async 'git-commit'(input, config) {
    const repoPath = config.emailTemplatePath;
    await git.addAll(repoPath);
    return git.commit(repoPath, input.message);
  },

  /**
   * Scan multiple repositories for git status, branch info, and recent commits.
   * Used by the story agent's review workflow to check which repos have changes.
   *
   * Input:
   *   repos: array of { path: string, baseBranch?: string } — repo paths to scan.
   *     baseBranch defaults to 'presit' if not specified.
   *   includeDiff: boolean (optional, default false) — include full diff output.
   *
   * Output:
   *   results: array of per-repo status objects.
   */
  async 'git-multi-repo-status'(input) {
    const { repos = [], includeDiff = false, jiraNo } = input;
    const results = [];

    for (const repo of repos) {
      const repoPath = repo.path;
      const baseBranch = repo.baseBranch || 'presit';
      try {
        const [currentBranch, changedFiles, diffStat, recentLog] = await Promise.all([
          git.getCurrentBranch(repoPath).catch(() => 'unknown'),
          git.statusPorcelain(repoPath).catch(() => []),
          git.diffStat(repoPath).catch(() => ''),
          git.recentCommits(repoPath, 5).catch(() => []),
        ]);

        const repoResult = {
          path: repoPath,
          currentBranch,
          baseBranch,
          hasChanges: changedFiles.length > 0,
          changedFiles,
          diffStat,
          recentCommits: recentLog,
        };

        if (includeDiff && changedFiles.length > 0) {
          const diff = await git.diffUncommitted(repoPath).catch(() => '');
          repoResult.diff = diff;
        }

        // If on a non-base branch, get diff against base
        if (currentBranch !== baseBranch && currentBranch !== 'unknown') {
          const againstBase = await git.diffAgainstBase(repoPath, baseBranch).catch(() => ({ diff: '', commits: [] }));
          repoResult.commitsAgainstBase = againstBase.commits;
          if (includeDiff) {
            repoResult.diffAgainstBase = againstBase.diff;
          }
        }

        // If jiraNo is provided, search for related commits on the base branch
        // This handles the case where the feature branch is already merged or
        // doesn't exist locally — we find commits by jiraNo in the commit message.
        if (jiraNo) {
          const jiraSearch = await git.searchCommitsByJira(repoPath, baseBranch, jiraNo).catch(() => ({ diff: '', commits: [], changedFiles: [] }));
          if (jiraSearch.commits.length > 0) {
            repoResult.jiraCommits = jiraSearch.commits;
            repoResult.jiraChangedFiles = jiraSearch.changedFiles;
            if (includeDiff) {
              // Truncate diff to avoid overwhelming the LLM context.
              // The full file contents should be read via fs-read-file instead.
              const MAX_DIFF_LENGTH = 50000;
              const fullDiff = jiraSearch.diff;
              repoResult.jiraDiff = fullDiff.length > MAX_DIFF_LENGTH
                ? fullDiff.substring(0, MAX_DIFF_LENGTH) + `\n... [truncated, ${fullDiff.length - MAX_DIFF_LENGTH} more chars. Use fs-read-file to read individual files]`
                : fullDiff;
              repoResult.jiraDiffTruncated = fullDiff.length > MAX_DIFF_LENGTH;
            }
          }
        }

        results.push(repoResult);
      } catch (err) {
        results.push({
          path: repoPath,
          error: err.message || 'Unknown error',
          hasChanges: false,
          changedFiles: [],
          diffStat: '',
          recentCommits: [],
        });
      }
    }

    return { results };
  },

  // ========== Normal Agent (i18n) tool handlers ==========

  /**
   * Sync the venus-misc repo: checkout base branch (presit), pull latest,
   * then create/checkout the working branch named {branchType}/{jiraNo}_Frank_{msg}.
   * Safety: refuses to operate on protected branches.
   */
  async 'git-sync-branch-venus'(input, config) {
    const normalConfig = config.normalAgent || {};
    const repoPath = normalConfig.venusMiscPath;
    if (!repoPath) throw new Error('normalAgent.venusMiscPath is not configured');

    const { branchType, jiraNo, msg } = input;
    if (!branchType || !jiraNo || !msg) {
      throw new Error('branchType, jiraNo, and msg are all required');
    }

    const author = normalConfig.branchAuthor || 'Frank';
    const baseBranch = normalConfig.baseBranch || 'presit';
    const protectedBranches = normalConfig.protectedBranches || ['presit', 'sit', 'uat', 'master', 'nb-uat'];
    const computedBranch = `${branchType}/${jiraNo}_${author}_${msg}`;

    // Safety: refuse if computed branch matches a protected branch
    if (protectedBranches.includes(computedBranch)) {
      throw new Error(`Refusing to operate on protected branch "${computedBranch}".`);
    }

    // If branch already exists, reuse it
    if (await git.branchExists(repoPath, computedBranch)) {
      await git.checkout(repoPath, computedBranch);
      return { currentBranch: computedBranch, created: false, reused: true };
    }

    // Checkout base, pull, create new branch
    await git.checkout(repoPath, baseBranch);
    await git.pull(repoPath);
    await git.checkoutNewBranch(repoPath, computedBranch, baseBranch);
    return { currentBranch: computedBranch, created: true, reused: false };
  },

  /**
   * Prepare an i18n Excel file. If excelPath is provided, validates and returns it.
   * Otherwise, reads the template, writes i18n data, and saves to a temp file.
   */
  async 'excel-prepare'(input, config) {
    const normalConfig = config.normalAgent || {};
    const { excelPath, typeCode, dictCode, dictName, language, order } = input;

    // If excelPath is provided, just validate it exists
    if (excelPath) {
      const exists = await fsx.pathExists(excelPath);
      if (!exists) throw new Error(`Excel file not found: ${excelPath}`);
      return { excelPath, skipped: true };
    }

    // Validate required fields
    if (!typeCode || !dictCode || !dictName) {
      throw new Error('typeCode, dictCode, and dictName are required when excelPath is not provided');
    }

    const lang = language || 'en-US';
    const templatePath = normalConfig.excelTemplatePath;
    if (!templatePath) throw new Error('normalAgent.excelTemplatePath is not configured');

    // Read the template Excel file
    const templateExists = await fsx.pathExists(templatePath);
    if (!templateExists) throw new Error(`Excel template not found: ${templatePath}`);

    // Use a temp output path
    const os = await import('os');
    const path = await import('path');
    const tmpDir = os.tmpdir();
    const outputPath = path.join(tmpDir, `i18n_${typeCode}_${dictCode}_${Date.now()}.xlsx`);

    // Build the data row
    const row = [typeCode, dictCode, dictName, '', lang, order || ''];
    const headers = ['type_code', 'dict_code', 'dict_name', 'dict_comment', 'language', 'order_no'];

    // Use the XLSX library to write the Excel file
    try {
      const XLSX = await import('xlsx');
      // Read the template to get the sheet name
      const templateData = await fs.readFile(templatePath);
      // Write new workbook with the data
      const wsData = [headers, row];
      const ws = XLSX.utils.aoa_to_sheet(wsData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'venus_misc.misc_dict');
      XLSX.writeFile(wb, outputPath);

      return { excelPath: outputPath, skipped: false };
    } catch (err) {
      // Fallback: if xlsx is not available, write as a simple file and note the limitation
      throw new Error(`Failed to prepare Excel file: ${err.message}. Ensure the 'xlsx' npm package is installed.`);
    }
  },

  /**
   * Upload an Excel file to the liquibase-ui service.
   * This corresponds to the uploadExcel operation in the i18n store.
   */
  async 'liquibase-upload'(input, config) {
    const normalConfig = config.normalAgent || {};
    const { excelPath } = input;
    if (!excelPath) throw new Error('excelPath is required');

    const exists = await fsx.pathExists(excelPath);
    if (!exists) throw new Error(`Excel file not found: ${excelPath}`);

    const liquibaseUiUrl = normalConfig.liquibaseUiUrl || 'https://10.22.171.61';

    // Read the Excel file and parse it (same logic as uploadExcel in i18n.js)
    try {
      const XLSX = await import('xlsx');
      const fs = await import('fs/promises');
      const _ = await import('lodash');

      const fileBuffer = await fs.readFile(excelPath);
      const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
      const { SheetNames, Sheets } = workbook;

      const data = SheetNames.map(name => {
        const sheetContents = Sheets[name];
        const json = XLSX.utils.sheet_to_json(sheetContents, { raw: false });
        return {
          sheetName: name,
          data: json.map(row => {
            const trimmedRow = {};
            Object.keys(row).forEach(key => {
              const value = row[key];
              trimmedRow[key] = typeof value === 'string' ? value.trim() : value;
            });
            return trimmedRow;
          }),
        };
      });

      const miscData = _.default.find(data, item => item.sheetName === 'venus_misc.misc_dict');
      if (!miscData) {
        throw new Error('Sheet "venus_misc.misc_dict" not found in the Excel file');
      }

      const dataSource = miscData.data;
      const dataFilter = dataSource.filter(item => {
        return !!item.dict_code && !!item.type_code;
      });

      return {
        success: true,
        sheetName: 'venus_misc.misc_dict',
        rowCount: dataFilter.length,
        dataSource: dataFilter,
      };
    } catch (err) {
      throw new Error(`Failed to upload/parse Excel: ${err.message}`);
    }
  },

  /**
   * Generate liquidbase XML by calling the liquibase-ui API, then save the
   * downloaded file to the venus-misc changelog directory.
   */
  async 'liquibase-generate'(input, config) {
    const normalConfig = config.normalAgent || {};
    const { author, context: ctx, changelogDir } = input;

    const changelogPath = changelogDir || normalConfig.changelogDir;
    if (!changelogPath) throw new Error('changelogDir is required');

    const liquibaseUiUrl = normalConfig.liquibaseUiUrl || 'https://10.22.171.61';
    const apiUrl = `${liquibaseUiUrl}/api/common/generate_insert_liquibase`;

    // We need the dataSource from a previous upload step.
    // In the current architecture, the LLM orchestrates the flow and passes data between steps.
    // The dataSource should be passed via input from the previous step's output.
    const { dataSource } = input;
    if (!dataSource || !Array.isArray(dataSource) || dataSource.length === 0) {
      throw new Error('dataSource is required — it should come from the liquibase-upload step output');
    }

    const dbConfig = [
      { Field: 'id' }, { Field: 'type_code' }, { Field: 'dict_code' },
      { Field: 'dict_name' }, { Field: 'dict_comment' }, { Field: 'language' },
      { Field: 'order_no' }, { Field: 'is_delete' }, { Field: 'create_by' },
      { Field: 'create_time' }, { Field: 'update_by' }, { Field: 'update_time' },
    ];

    const columns = dbConfig.map(item => item.Field);
    const requestBody = {
      dataSource,
      columns,
      tableName: 'misc_dict',
      author: author || 'liquibase_ui_editor',
      context: ctx || '',
      uniqueColumns: ['type_code', 'dict_code', 'language'],
      hasUniqueColumn: true,
    };

    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Liquibase API returned ${response.status}: ${errorText}`);
      }

      // The API returns the liquidbase XML content
      const result = await response.json();
      const liquibaseXml = result.liquibase || result;

      if (!liquibaseXml) {
        throw new Error('No liquidbase content returned from API');
      }

      // Generate a filename matching the convention: YYYYMMDD-NN-operation-tableNameHHmmssSSS.xml
      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
      const timeStr = now.toISOString().slice(11, 19).replace(/:/g, '');
      const fileName = `${dateStr}-01-insertData-misc_dict${timeStr}.xml`;
      const filePath = `${changelogPath}/${fileName}`;

      // Write the liquidbase file
      const fs = await import('fs/promises');
      await fs.mkdir(changelogPath, { recursive: true });
      await fs.writeFile(filePath, typeof liquibaseXml === 'string' ? liquibaseXml : JSON.stringify(liquibaseXml), 'utf8');

      return {
        success: true,
        filePath,
        fileName,
      };
    } catch (err) {
      throw new Error(`Failed to generate liquidbase: ${err.message}`);
    }
  },

  /**
   * Stage all changes in venus-misc, commit with message '{jiraNo} frank_addMisc{msg}_ai',
   * and push the current branch. Never force push. Refuses protected branches.
   */
  async 'git-commit-push-venus'(input, config) {
    const normalConfig = config.normalAgent || {};
    const repoPath = normalConfig.venusMiscPath;
    if (!repoPath) throw new Error('normalAgent.venusMiscPath is not configured');

    const { jiraNo, msg } = input;
    if (!jiraNo || !msg) throw new Error('jiraNo and msg are required');

    const protectedBranches = normalConfig.protectedBranches || ['presit', 'sit', 'uat', 'master', 'nb-uat'];
    const currentBranch = await git.getCurrentBranch(repoPath);

    // Safety: refuse to operate on protected branches
    if (protectedBranches.includes(currentBranch)) {
      throw new Error(`Refusing to commit/push on protected branch "${currentBranch}".`);
    }

    // Commit — auto-index based on existing commits on this branch
    const baseBranch = normalConfig.baseBranch || 'presit';
    const existingCount = await git.countBranchCommits(repoPath, baseBranch);
    const commitIndex = String(existingCount + 1).padStart(2, '0');
    const commitMessage = `${jiraNo} frank_addMisc${msg}_ai_${commitIndex}`;
    const commitResult = await (async () => {
      await git.addAll(repoPath);
      return git.commit(repoPath, commitMessage);
    })();

    // Push (never force push)
    let pushResult;
    try {
      await git.push(repoPath, currentBranch);
      pushResult = { pushed: true };
    } catch (err) {
      // If push fails because remote already has the branch, don't force
      if (/rejected|non-fast-forward/i.test(err.message)) {
        throw new Error(
          `Push rejected: the remote branch "${currentBranch}" already has commits. ` +
          'Never force push to avoid overwriting protected branches. ' +
          'Please resolve manually or use a different branch name.'
        );
      }
      throw err;
    }

    return {
      committed: commitResult.committed,
      sha: commitResult.sha || null,
      pushed: pushResult.pushed,
      branch: currentBranch,
      remoteUrl: await git.remoteUrl(repoPath),
    };
  },

  /**
   * Push the current branch. Defaults to a dry-run (push:false) so nothing
   * reaches the remote unless explicitly requested. Always refuses to push
   * the configured baseBranch (master).
   */
  async 'git-push-branch'(input, config) {
    const repoPath = config.emailTemplatePath;
    const push = input.push === true;
    const currentBranch = await git.getCurrentBranch(repoPath);
    const targetBranch = input.branch || currentBranch;
    if (targetBranch === config.baseBranch) {
      throw new Error(`Refusing to push the base branch "${config.baseBranch}" directly.`);
    }
    if (targetBranch !== currentBranch) {
      throw new Error(
        `Requested branch "${targetBranch}" is not the checked-out branch "${currentBranch}".`
      );
    }
    if (!push) {
      return { pushed: false, dryRun: true, remoteUrl: await git.remoteUrl(repoPath) };
    }
    await git.push(repoPath, targetBranch);
    return { pushed: true, dryRun: false, remoteUrl: await git.remoteUrl(repoPath) };
  },

  // ========== Normal Agent (update-template) tool handlers ==========

  /**
   * Generic branch checkout tool. Syncs any repo: checkout base branch, pull latest,
   * then create/checkout a new working branch named {branchType}/{jiraNo}_{author}_{msg}.
   * Safety: refuses to operate on protected branches.
   */
  async 'branch-checkout'(input, config) {
    const normalConfig = config.normalAgent || {};
    const { repoKey, repoPath: inputRepoPath, baseBranch: inputBaseBranch, branchType, jiraNo, msg, author, protectedBranches } = input;

    // Resolve repoPath from repoKey (preferred) or use explicit repoPath
    let repoPath;
    if (repoKey === 'venus-misc') {
      repoPath = normalConfig.venusMiscPath;
    } else if (repoKey === 'venus-message-center') {
      repoPath = normalConfig.venusMessageCenterPath;
    } else if (inputRepoPath) {
      repoPath = inputRepoPath;
    }
    if (!repoPath) throw new Error('repoPath is required — provide repoKey (venus-misc or venus-message-center) or an explicit repoPath');

    // Resolve baseBranch from input or config default
    const baseBranch = inputBaseBranch || normalConfig.baseBranch || 'presit';
    if (!branchType || !jiraNo || !msg) {
      throw new Error('branchType, jiraNo, and msg are all required');
    }

    const computedBranch = `${branchType}/${jiraNo}_${author || 'Frank'}_${msg}`;
    const protectedList = protectedBranches || normalConfig.protectedBranches || ['presit', 'sit', 'uat', 'master', 'nb-uat'];

    // Safety: refuse if computed branch matches a protected branch
    if (protectedList.includes(computedBranch)) {
      throw new Error(`Refusing to operate on protected branch "${computedBranch}".`);
    }

    // If a branch for this jiraNo already exists, reuse it (one branch per jiraNo)
    const existingBranches = await git.listBranchesContaining(repoPath, `${branchType}/${jiraNo}_`);
    if (existingBranches.length > 0) {
      // Prefer exact match, otherwise use the first existing branch
      const reuseBranch = existingBranches.includes(computedBranch)
        ? computedBranch
        : existingBranches[0];
      await git.checkout(repoPath, reuseBranch);
      return { currentBranch: reuseBranch, created: false, reused: true };
    }

    // Checkout base, pull, create new branch
    await git.checkout(repoPath, baseBranch);
    await git.pull(repoPath);
    await git.checkoutNewBranch(repoPath, computedBranch, baseBranch);
    return { currentBranch: computedBranch, created: true, reused: false };
  },

  /**
   * Query the venus_mc.mc_crpd_template_config table for target_file_full_name
   * by template_code(s). Supports single templateCode or comma-separated templateCodes.
   * Uses the region-specific presit DB config resolved from mysql-environments.json.
   */
  async 'db-query-template-config'(input, config) {
    const normalConfig = config.normalAgent || {};
    const { templateCode, templateCodes, region } = input;

    // Support single templateCode, array of templateCodes, or comma-separated string
    const codes = (() => {
      if (templateCodes) {
        return Array.isArray(templateCodes) ? templateCodes : templateCodes.split(',').map(s => s.trim()).filter(Boolean);
      }
      if (templateCode) {
        return Array.isArray(templateCode) ? templateCode : [templateCode];
      }
      return [];
    })();
    if (codes.length === 0) throw new Error('templateCode or templateCodes is required');

    const dbConfig = region ? resolveMcDbConfig(region, normalConfig) : normalConfig.mcDbConfig;
    if (!dbConfig) throw new Error('normalAgent.mcDbConfig is not configured');

    try {
      const mysql = await import('mysql2/promise');
      const connection = await mysql.createConnection({
        host: dbConfig.host,
        port: dbConfig.port || 3306,
        user: dbConfig.username,
        password: dbConfig.password,
        database: dbConfig.database,
      });

      const placeholders = codes.map(() => '?').join(',');
      const [rows] = await connection.execute(
        `SELECT template_code, target_file_full_name, template_type FROM mc_crpd_template_config WHERE template_code IN (${placeholders})`,
        codes
      );

      await connection.end();

      if (!rows || rows.length === 0) {
        throw new Error(`No records found for template_codes "${codes.join(', ')}" in mc_crpd_template_config`);
      }

      // Return array of results (one per template_code)
      const results = rows.map(row => ({
        templateCode: row.template_code,
        targetFileFullName: row.target_file_full_name,
        templateType: row.template_type,
      }));

      return { results, count: results.length };
    } catch (err) {
      throw new Error(`Failed to query template config: ${err.message}`);
    }
  },

  /**
   * Generate email template liquidbase XML directly.
   * Replicates the liquibase-ui's generateEmailLiquibase controller logic:
   * 1. Query mc_crpd_template_config for template_type (via db-query-template-config)
   * 2. Call emailTplService to fetch the template HTML/data
   * 3. Render the liquidbase XML and save to venus-message-center changelog
   *
   * This works standalone without needing the liquibase-ui service running.
   */
  async 'liquibase-email-template-update'(input, config) {
    const normalConfig = config.normalAgent || {};
    const { templateCode, type, region, author, targetFileFullName } = input;

    if (!templateCode) throw new Error('templateCode is required');
    if (!type) throw new Error('type is required (email or attachment)');
    if (!region) throw new Error('region is required');
    if (!author) throw new Error('author is required');
    if (!targetFileFullName) throw new Error('targetFileFullName is required');

    // Always use the configured changelog dir — never allow LLM to override
    const changelogPath = normalConfig.mcChangelogDir;
    if (!changelogPath) throw new Error('mcChangelogDir is not configured in agent-config.yml');

    const regionCode = region.toUpperCase();

    // Step 1: Query DB for template_type
    const dbConfig = resolveMcDbConfig(regionCode, normalConfig);
    if (!dbConfig) throw new Error('normalAgent.mcDbConfig is not configured');

    let templateType;
    try {
      const mysql = await import('mysql2/promise');
      const connection = await mysql.createConnection({
        host: dbConfig.host,
        port: dbConfig.port || 3306,
        user: dbConfig.username,
        password: dbConfig.password,
        database: dbConfig.database,
      });

      const [rows] = await connection.execute(
        'SELECT template_type FROM mc_crpd_template_config WHERE template_code = ?',
        [templateCode]
      );

      await connection.end();

      if (rows && rows.length > 0) {
        templateType = rows[0].template_type;
      } else {
        // If no existing record, infer from the type parameter
        templateType = type === 'email' ? 'text' : 'html';
      }
    } catch (err) {
      // If DB query fails, infer template_type from the type parameter
      templateType = type === 'email' ? 'text' : 'html';
    }

    // Step 2: Determine template_processor_bean
    const templateProcessorBean = (() => {
      switch (templateType) {
        case 'text': return 'textTemplateProcessor';
        case 'html': return regionCode !== 'MY' ? 'phHtmlPdfTemplateProcessor' : 'myHtmlPdfTemplateProcessor';
        case 'docx': return regionCode !== 'MY' ? 'phPdfTemplateProcessor' : 'myPdfTemplateProcessor';
        default: return 'textTemplateProcessor';
      }
    })();

    // Step 3: Call emailTplService to fetch template data
    const emailTplServiceUrl = normalConfig.emailTplServiceUrl || 'http://10.22.168.64:7002';
    let templateData;
    try {
      const tplResponse = await fetch(`${emailTplServiceUrl}/template`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template_code: templateCode,
          region_code: regionCode,
          template_type: templateType,
        }),
      });

      if (!tplResponse.ok) {
        throw new Error(`emailTplService returned ${tplResponse.status}`);
      }

      templateData = await tplResponse.text();
    } catch (err) {
      throw new Error(`Failed to fetch template data from emailTplService: ${err.message}`);
    }

    // Step 4: Generate IDs and timestamps (single Date instance for consistency)
    const { v4: uuidv4 } = await import('uuid');
    const id = uuidv4();
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const now = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

    // changeSet id format: ZZZyyyyMMddHHmmss (17 chars), same as trans_id (three-value consistency)
    const changeSetId = `ZZZ${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const transId = changeSetId;

    // Step 5: Build the liquidbase XML
    const xmlHeader = `<?xml version="1.1" encoding="UTF-8" standalone="no"?>
<databaseChangeLog xmlns="http://www.liquibase.org/xml/ns/dbchangelog"
                   xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
                   xsi:schemaLocation="http://www.liquibase.org/xml/ns/dbchangelog http://www.liquibase.org/xml/ns/dbchangelog/dbchangelog-3.6.xsd">`;

    const xmlFooter = '</databaseChangeLog>';

    // Escape XML special chars in template_data
    const escapedTemplateData = templateData
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

    const changeSet = `
    <changeSet author="${author}" id="${changeSetId}" context="${regionCode}">
      <preConditions onFail="HALT">
        <and>
          <sqlCheck expectedResult="0">
            SELECT COUNT(*) FROM mc_crpd_template_config WHERE template_code = '${templateCode}' and region_code = '${regionCode}' and trans_id >= '${changeSetId}';
          </sqlCheck>
        </and>
      </preConditions>
      <delete tableName="mc_crpd_template_config">
        <where>template_code = '${templateCode}' and region_code = '${regionCode}'</where>
      </delete>
      <insert tableName="mc_crpd_template_config">
        <column name="region_code" value="${regionCode}" />
        <column name="interface_id" value="${regionCode}_00001" />
        <column name="template_processor_bean" value="${templateProcessorBean}" />
        <column name="template_code" value="${templateCode}" />
        <column name="template_type" value="${templateType}" />
        <column name="creator" value="${author}" />
        <column name="id" value="${id}" />
        <column name="is_deleted" value="0" />
        <column name="gmt_create" value="${now}" />
        <column name="target_file_full_name" value="${targetFileFullName}" />
        <column name="trans_id" value="${transId}" />
        <column name="template_data" value="${escapedTemplateData}" />
        <column name="modifier" value="${author}" />
        <column name="gmt_modified" value="${now}" />
      </insert>
    </changeSet>`;

    const liquibaseXml = xmlHeader + changeSet + xmlFooter;

    // Step 6: Write the liquidbase file
    const dateStr = now.slice(0, 10).replace(/-/g, '');
    const timeStr = now.slice(11, 19).replace(/:/g, '');
    const fileName = `${dateStr}-01-updateData-mc_crpd_template_config${timeStr}.xml`;
    const filePath = `${changelogPath}/${fileName}`;

    const fs = await import('fs/promises');
    await fs.mkdir(changelogPath, { recursive: true });
    await fs.writeFile(filePath, liquibaseXml, 'utf8');

    return {
      success: true,
      filePath,
      fileName,
      templateCode,
      templateType,
      templateProcessorBean,
      regionCode,
      // Raw template data (NOT XML-escaped) for HTML preview in confirmation step
      templateDataHtml: templateData,
    };
  },

  /**
   * Stage all changes in venus-message-center and commit locally with message
   * '{jiraNo} frank_updateTemplate{msg}_ai_{index}'. Does NOT push.
   * If currently on a protected branch, auto-switches to the feature branch
   * for the given jiraNo (if one exists).
   */
  async 'git-commit-push-mc'(input, config) {
    const normalConfig = config.normalAgent || {};
    const repoPath = normalConfig.venusMessageCenterPath;
    if (!repoPath) throw new Error('normalAgent.venusMessageCenterPath is not configured');

    const { jiraNo, msg } = input;
    if (!jiraNo || !msg) throw new Error('jiraNo and msg are required');

    const protectedBranches = normalConfig.protectedBranches || ['presit', 'sit', 'uat', 'master', 'nb-uat'];
    let currentBranch = await git.getCurrentBranch(repoPath);

    // If on a protected branch, try to auto-switch to the feature branch for this jiraNo
    if (protectedBranches.includes(currentBranch)) {
      const existingBranches = await git.listBranchesContaining(repoPath, jiraNo);
      if (existingBranches.length > 0) {
        // Switch to the first matching feature branch
        const targetBranch = existingBranches[0];
        await git.checkout(repoPath, targetBranch);
        currentBranch = targetBranch;
      } else {
        throw new Error(
          `Refusing to commit on protected branch "${currentBranch}". ` +
          `No existing branch found for jiraNo "${jiraNo}". ` +
          `Please call branch-checkout first to create a feature branch.`
        );
      }
    }

    // Commit — auto-index based on existing commits on this branch
    const baseBranch = normalConfig.baseBranch || 'presit';
    const existingCount = await git.countBranchCommits(repoPath, baseBranch);
    const commitIndex = String(existingCount + 1).padStart(2, '0');
    const commitMessage = `${jiraNo} frank_updateTemplate${msg}_ai_${commitIndex}`;
    const commitResult = await (async () => {
      await git.addAll(repoPath);
      return git.commit(repoPath, commitMessage);
    })();

    return {
      committed: commitResult.committed,
      sha: commitResult.sha || null,
      branch: currentBranch,
      message: commitMessage,
      note: 'Committed locally only — no push performed.',
    };
  },
};

export async function runTool(toolId, input, config) {
  const handler = toolHandlers[toolId];
  if (!handler) {
    throw new Error(`Unknown email_agent tool id: ${toolId}`);
  }
  return handler(input, config);
}

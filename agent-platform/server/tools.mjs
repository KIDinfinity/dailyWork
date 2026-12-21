/**
 * email_agent tool handler registry.
 * Each handler: async (input, config) => outputJson. `config` is the
 * `emailAgent` section of agent-config.yml (paths/regions/branchAuthor/baseBranch).
 * Keep handlers small and composable — this is the single place new
 * email_agent tools get registered as they're implemented one by one.
 */
import path from 'path';
import * as git from './git.mjs';
import * as fsx from './fs.mjs';
import * as doc from './doc.mjs';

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
    if (await git.branchExists(repoPath, computedBranch)) {
      await git.checkout(repoPath, computedBranch);
      return { currentBranch: computedBranch, created: false, reused: true };
    }

    // Safety gate: if other branches already exist for this jiraNo but don't exactly
    // match the computed name, refuse to silently fork a brand-new branch from master —
    // that fragments work already in progress. Caller must either pass `branch` to reuse
    // one explicitly, or `confirmNewBranch:true` to acknowledge creating a new one anyway.
    if (jiraNo && !confirmNewBranch) {
      const existing = await git.listBranchesContaining(repoPath, jiraNo);
      if (existing.length > 0) {
        throw new Error(
          `Found ${existing.length} existing branch(es) for jiraNo "${jiraNo}" that don't match the computed name ` +
          `"${computedBranch}": ${existing.join(', ')}. Pass \`branch\` to reuse one of them, or ` +
          `\`confirmNewBranch: true\` to create a new branch from ${config.baseBranch} anyway.`
        );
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
    const { repos = [], includeDiff = false } = input;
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

    // Commit
    const commitMessage = `${jiraNo} frank_addMisc${msg}_ai`;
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

    const baseBranchName = `${branchType}/${jiraNo}_${author || 'Frank'}_${msg}`;
    const protectedList = protectedBranches || normalConfig.protectedBranches || ['presit', 'sit', 'uat', 'master', 'nb-uat'];

    // Check if any branch for this jiraNo already exists, and auto-version if needed
    const existingBranches = await git.listBranchesContaining(repoPath, `${branchType}/${jiraNo}_`);
    let computedBranch = baseBranchName;

    if (existingBranches.length > 0) {
      // Find the highest version suffix (v1, v2, v3...) across all matching branches
      let maxVersion = 0;
      const versionRegex = /_v(\d+)$/;
      for (const b of existingBranches) {
        const match = b.match(versionRegex);
        if (match) {
          const v = parseInt(match[1], 10);
          if (v > maxVersion) maxVersion = v;
        } else if (b === baseBranchName) {
          // The base branch (no version suffix) exists — treat as v0
          if (maxVersion < 1) maxVersion = 0;
        }
      }

      // If the exact base branch exists, increment version
      if (existingBranches.includes(baseBranchName) || maxVersion > 0) {
        const nextVersion = maxVersion + 1;
        computedBranch = `${baseBranchName}_v${nextVersion}`;
      }
    }

    // Safety: refuse if computed branch matches a protected branch
    if (protectedList.includes(computedBranch)) {
      throw new Error(`Refusing to operate on protected branch "${computedBranch}".`);
    }

    // If the computed branch already exists (shouldn't happen with versioning, but safety check)
    if (await git.branchExists(repoPath, computedBranch)) {
      await git.checkout(repoPath, computedBranch);
      return { currentBranch: computedBranch, created: false, reused: true };
    }

    // Checkout base, pull, create new branch
    await git.checkout(repoPath, baseBranch);
    await git.pull(repoPath);
    await git.checkoutNewBranch(repoPath, computedBranch, baseBranch);
    return { currentBranch: computedBranch, created: true, reused: false, baseBranchName };
  },

  /**
   * Query the venus_mc.mc_crpd_template_config table for target_file_full_name
   * by template_code. Uses the shared presit DB config from agent-config.yml.
   */
  async 'db-query-template-config'(input, config) {
    const normalConfig = config.normalAgent || {};
    const { templateCode } = input;
    if (!templateCode) throw new Error('templateCode is required');

    const dbConfig = normalConfig.mcDbConfig;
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

      const [rows] = await connection.execute(
        'SELECT template_code, target_file_full_name, template_type FROM mc_crpd_template_config WHERE template_code = ?',
        [templateCode]
      );

      await connection.end();

      if (!rows || rows.length === 0) {
        throw new Error(`No record found for template_code "${templateCode}" in mc_crpd_template_config`);
      }

      const row = rows[0];
      return {
        templateCode: row.template_code,
        targetFileFullName: row.target_file_full_name,
        templateType: row.template_type,
      };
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
    const { templateCode, type, region, author, targetFileFullName, changelogDir } = input;

    if (!templateCode) throw new Error('templateCode is required');
    if (!type) throw new Error('type is required (email or attachment)');
    if (!region) throw new Error('region is required');
    if (!author) throw new Error('author is required');
    if (!targetFileFullName) throw new Error('targetFileFullName is required');

    const changelogPath = changelogDir || normalConfig.mcChangelogDir;
    if (!changelogPath) throw new Error('changelogDir is required');

    const regionCode = region.toUpperCase();

    // Step 1: Query DB for template_type
    const dbConfig = normalConfig.mcDbConfig;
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

    // Step 4: Generate IDs and timestamps
    const { v4: uuidv4 } = await import('uuid');
    const transId = uuidv4();
    const id = uuidv4();
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const changeSetId = `${now.slice(0, 10).replace(/-/g, '')}-01`;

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
    };
  },

  /**
   * Stage all changes in venus-message-center, commit with message
   * '{jiraNo} frank_updateTemplate{msg}_ai', and push the current branch.
   * Never force push. Refuses protected branches.
   */
  async 'git-commit-push-mc'(input, config) {
    const normalConfig = config.normalAgent || {};
    const repoPath = normalConfig.venusMessageCenterPath;
    if (!repoPath) throw new Error('normalAgent.venusMessageCenterPath is not configured');

    const { jiraNo, msg } = input;
    if (!jiraNo || !msg) throw new Error('jiraNo and msg are required');

    const protectedBranches = normalConfig.protectedBranches || ['presit', 'sit', 'uat', 'master', 'nb-uat'];
    const currentBranch = await git.getCurrentBranch(repoPath);

    // Safety: refuse to operate on protected branches
    if (protectedBranches.includes(currentBranch)) {
      throw new Error(`Refusing to commit/push on protected branch "${currentBranch}".`);
    }

    // Commit
    const commitMessage = `${jiraNo} frank_updateTemplate${msg}_ai`;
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
};

export async function runTool(toolId, input, config) {
  const handler = toolHandlers[toolId];
  if (!handler) {
    throw new Error(`Unknown email_agent tool id: ${toolId}`);
  }
  return handler(input, config);
}

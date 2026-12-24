/**
 * Reusable git helpers used by the email_agent tool handlers.
 * All functions operate on a given `repoPath` via `git -C <repoPath> ...` so
 * they stay generic and reusable for any repo, not just email-template.
 */
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

async function git(repoPath, args) {
  try {
    const { stdout, stderr } = await execFileAsync('git', ['-C', repoPath, ...args]);
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err) {
    return {
      ok: false,
      stdout: (err.stdout || '').trim(),
      stderr: (err.stderr || err.message || '').trim(),
    };
  }
}

export async function getCurrentBranch(repoPath) {
  const res = await git(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!res.ok) throw new Error(`Failed to read current branch: ${res.stderr}`);
  return res.stdout;
}

export async function branchExists(repoPath, branch) {
  const local = await git(repoPath, ['rev-parse', '--verify', '--quiet', branch]);
  if (local.ok) return true;
  const remote = await git(repoPath, ['rev-parse', '--verify', '--quiet', `origin/${branch}`]);
  return remote.ok;
}

export async function checkout(repoPath, branch) {
  const res = await git(repoPath, ['checkout', branch]);
  if (!res.ok) throw new Error(`Failed to checkout ${branch}: ${res.stderr}`);
}

/** List local + remote branch names (deduped, "origin/" stripped) containing `substring`. */
export async function listBranchesContaining(repoPath, substring) {
  const res = await git(repoPath, ['branch', '-a', '--format=%(refname:short)']);
  if (!res.ok) return [];
  const names = res.stdout
    .split('\n')
    .map((n) => n.trim())
    .filter(Boolean)
    .map((n) => n.replace(/^origin\//, ''))
    .filter((n) => n !== 'HEAD' && n.includes(substring));
  return [...new Set(names)];
}

export async function checkoutNewBranch(repoPath, branch, fromRef) {
  const args = fromRef ? ['checkout', '-b', branch, fromRef] : ['checkout', '-b', branch];
  const res = await git(repoPath, args);
  if (!res.ok) throw new Error(`Failed to create branch ${branch}: ${res.stderr}`);
}

export async function pull(repoPath) {
  const res = await git(repoPath, ['pull']);
  if (!res.ok) throw new Error(`Failed to pull: ${res.stderr}`);
  return res.stdout;
}

export async function statusPorcelain(repoPath) {
  const res = await git(repoPath, ['status', '--porcelain']);
  if (!res.ok) throw new Error(`Failed to get git status: ${res.stderr}`);
  return res.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => ({ status: line.slice(0, 2).trim(), file: line.slice(3) }));
}

export async function diffStat(repoPath) {
  const res = await git(repoPath, ['diff', '--stat']);
  if (!res.ok) throw new Error(`Failed to get git diff --stat: ${res.stderr}`);
  return res.stdout;
}

export async function addAll(repoPath) {
  const res = await git(repoPath, ['add', '-A']);
  if (!res.ok) throw new Error(`Failed to git add: ${res.stderr}`);
}

export async function commit(repoPath, message) {
  const res = await git(repoPath, ['commit', '-m', message]);
  if (!res.ok) {
    // "nothing to commit" is not a hard failure for our workflow
    if (/nothing to commit/i.test(res.stdout + res.stderr)) {
      return { committed: false, sha: null, message: 'nothing to commit' };
    }
    throw new Error(`Failed to commit: ${res.stderr}`);
  }
  const sha = await git(repoPath, ['rev-parse', 'HEAD']);
  return { committed: true, sha: sha.ok ? sha.stdout : null };
}

export async function push(repoPath, branch) {
  const res = await git(repoPath, ['push', '--set-upstream', 'origin', branch]);
  if (!res.ok) throw new Error(`Failed to push ${branch}: ${res.stderr}`);
  return res.stdout;
}

export async function remoteUrl(repoPath) {
  const res = await git(repoPath, ['remote', 'get-url', 'origin']);
  return res.ok ? res.stdout : '';
}

/**
 * Get the latest N commit messages (one-liners) for a repo.
 * Returns empty array if the repo has no commits or doesn't exist.
 */
export async function recentCommits(repoPath, count = 10) {
  const res = await git(repoPath, ['log', `-${count}`, '--oneline', '--no-decorate']);
  if (!res.ok) return [];
  return res.stdout.split('\n').filter(Boolean);
}

/**
 * Get the diff of uncommitted changes (staged + unstaged) for a repo.
 */
export async function diffUncommitted(repoPath) {
  const res = await git(repoPath, ['diff', 'HEAD']);
  if (!res.ok) return '';
  return res.stdout;
}

/**
 * Count commits on the current branch since it diverged from the base branch.
 * Returns 0 if on the base branch itself or if no commits exist.
 */
export async function countBranchCommits(repoPath, baseBranch) {
  const mb = await git(repoPath, ['merge-base', baseBranch, 'HEAD']);
  if (!mb.ok) return 0;
  const res = await git(repoPath, ['rev-list', '--count', `${mb.stdout}..HEAD`]);
  if (!res.ok) return 0;
  return parseInt(res.stdout, 10) || 0;
}

/**
 * Get the diff between the current branch and its merge-base with the base branch.
 * This shows what commits are unique to the current branch.
 */
export async function diffAgainstBase(repoPath, baseBranch) {
  // Get merge-base first
  const mb = await git(repoPath, ['merge-base', baseBranch, 'HEAD']);
  if (!mb.ok) return { diff: '', commits: [] };

  const [diffRes, logRes] = await Promise.all([
    git(repoPath, ['diff', `${mb.stdout}..HEAD`]),
    git(repoPath, ['log', '--oneline', '--no-decorate', `${mb.stdout}..HEAD`]),
  ]);

  return {
    diff: diffRes.ok ? diffRes.stdout : '',
    commits: logRes.ok ? logRes.stdout.split('\n').filter(Boolean) : [],
  };
}

/**
 * Search for commits containing a jiraNo in their message on the base branch,
 * and return the combined diff of those commits.
 * This is useful for story-review: even if the feature branch is already merged
 * or doesn't exist locally, we can find the relevant commits on presit/master.
 *
 * Strategy:
 * 1. Fetch latest from origin to ensure we have all remote commits
 * 2. Search `git log origin/<baseBranch>` for commits whose message contains jiraNo
 * 3. For each matching commit, get the list of changed files
 * 4. Return the combined diff of all matching commits against their parents
 */
export async function searchCommitsByJira(repoPath, baseBranch, jiraNo) {
  // Fetch latest to ensure we have all remote commits
  await git(repoPath, ['fetch', 'origin', baseBranch]).catch(() => {});

  // Search commits on the base branch containing the jiraNo
  const logRes = await git(repoPath, [
    'log', `origin/${baseBranch}`,
    '--oneline', '--no-decorate',
    '--grep', jiraNo,
    '-i',  // case-insensitive
    '-20', // max 20 commits
  ]);

  if (!logRes.ok || !logRes.stdout) {
    return { diff: '', commits: [], changedFiles: [] };
  }

  const commits = logRes.stdout.split('\n').filter(Boolean);
  if (commits.length === 0) {
    return { diff: '', commits: [], changedFiles: [] };
  }

  // Get the SHAs from the log output (first word of each line)
  const shas = commits.map((line) => line.split(' ')[0]);

  // Get changed files for all matching commits
  const changedFilesRes = await git(repoPath, [
    'diff', '--name-only',
    `${shas[shas.length - 1]}~1..${shas[0]}`,
  ]);
  const changedFiles = changedFilesRes.ok
    ? changedFilesRes.stdout.split('\n').filter(Boolean)
    : [];

  // Get the combined diff
  const diffRes = await git(repoPath, [
    'diff',
    `${shas[shas.length - 1]}~1..${shas[0]}`,
  ]);

  return {
    diff: diffRes.ok ? diffRes.stdout : '',
    commits,
    changedFiles,
  };
}

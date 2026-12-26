#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    profile: 'production',
    notes: '',
    buildId: '',
    ref: '',
    repo: process.env.GITHUB_REPOSITORY || '',
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--profile' && argv[i + 1]) {
      opts.profile = argv[++i];
    } else if ((arg === '--notes' || arg === '--message' || arg === '-m') && argv[i + 1]) {
      opts.notes = argv[++i];
    } else if (arg === '--build-id' && argv[i + 1]) {
      opts.buildId = argv[++i];
    } else if (arg === '--ref' && argv[i + 1]) {
      opts.ref = argv[++i];
    } else if (arg === '--repo' && argv[i + 1]) {
      opts.repo = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: npm run release:android -- [options]

Options:
  --profile <name>    EAS build profile in eas.json (default: production)
  --notes <text>      Optional release notes included on the GitHub Release
  --build-id <id>     Dispatch release workflow for an existing EAS build ID
  --ref <branch>      Git branch/ref containing .github/workflows/release-apk.yml
  --repo <owner/repo> Override GitHub repository (defaults to git origin)
  --dry-run           Validate configuration and auth without starting a build
`);
      process.exit(0);
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return opts;
}

function readJson(relPath) {
  const fullPath = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing required file: ${relPath}`);
  }
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function runCommand(cmd, args, { allowFailure = false, inheritStderr = true } = {}) {
  const isWinCmdShim = process.platform === 'win32' && (cmd === 'npx' || cmd === 'npm');
  const res = spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    shell: isWinCmdShim,
    stdio: ['ignore', 'pipe', inheritStderr ? 'inherit' : 'pipe'],
  });
  if (res.error) {
    if (allowFailure) return { status: -1, stdout: '', stderr: String(res.error) };
    throw res.error;
  }
  if (!allowFailure && res.status !== 0) {
    throw new Error(`Command failed (${cmd} ${args.join(' ')}), exit code ${res.status}`);
  }
  return res;
}

function parseJsonFromCliOutput(rawText) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    throw new Error('EAS CLI returned empty JSON output.');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    const objIdx = trimmed.indexOf('{');
    const arrIdx = trimmed.indexOf('[');
    const startIdx =
      objIdx >= 0 && arrIdx >= 0 ? Math.min(objIdx, arrIdx) : Math.max(objIdx, arrIdx);
    if (startIdx >= 0) {
      return JSON.parse(trimmed.slice(startIdx));
    }
    throw new Error(`Unable to parse JSON from EAS CLI output:\n${trimmed.slice(0, 400)}`);
  }
}

function detectGitHubRepo(explicitRepo) {
  if (explicitRepo) {
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(explicitRepo)) {
      throw new Error(`Invalid --repo format "${explicitRepo}". Expected owner/repo.`);
    }
    return explicitRepo;
  }
  const res = runCommand('git', ['remote', 'get-url', 'origin'], { allowFailure: true });
  const remoteUrl = (res.stdout || '').trim();
  const match = /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(
    remoteUrl
  );
  if (!match) {
    throw new Error(
      `Could not parse GitHub owner/repo from git origin ("${remoteUrl}"). Pass --repo owner/repo.`
    );
  }
  return `${match[1]}/${match[2]}`;
}

function detectGitRef(explicitRef) {
  if (explicitRef) return explicitRef;
  const res = runCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { allowFailure: true });
  const branch = (res.stdout || '').trim();
  if (!branch || branch === 'HEAD') return 'main';
  return branch;
}

function checkGitHubDispatcherAvailable() {
  const ghVersion = runCommand('gh', ['--version'], {
    allowFailure: true,
    inheritStderr: false,
  });
  if (ghVersion.status === 0) {
    const authRes = runCommand('gh', ['auth', 'status'], {
      allowFailure: true,
      inheritStderr: false,
    });
    if (authRes.status === 0) {
      return { mode: 'gh' };
    }
  }
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token && token.trim().length > 0) {
    return { mode: 'rest', token: token.trim() };
  }
  throw new Error(
    'GitHub authentication required before starting build.\n' +
      'Either install & sign in with GitHub CLI (`gh auth login`) or set `GITHUB_TOKEN` with `repo` + `actions:write` scope.'
  );
}

async function dispatchWorkflow({ dispatcher, repo, ref, inputs }) {
  if (dispatcher.mode === 'gh') {
    runCommand('gh', [
      'workflow',
      'run',
      'release-apk.yml',
      '--repo',
      repo,
      '--ref',
      ref,
      '-f',
      `build_id=${inputs.build_id}`,
      '-f',
      `artifact_url=${inputs.artifact_url}`,
      '-f',
      `app_version=${inputs.app_version}`,
      '-f',
      `version_code=${inputs.version_code}`,
      '-f',
      `release_notes=${inputs.release_notes}`,
    ]);
    return;
  }

  const endpoint = `https://api.github.com/repos/${repo}/actions/workflows/release-apk.yml/dispatches`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${dispatcher.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'imax-release-android-script',
    },
    body: JSON.stringify({ ref, inputs }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub workflow dispatch failed (HTTP ${res.status}): ${text}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const easConfig = readJson('eas.json');
  const appConfig = readJson('app.json');
  const profileConfig = easConfig?.build?.[opts.profile];

  if (!profileConfig) {
    throw new Error(`Profile "${opts.profile}" does not exist in eas.json.`);
  }
  if (profileConfig?.android?.buildType !== 'apk') {
    throw new Error(
      `EAS profile "${opts.profile}" must have android.buildType set to "apk".`
    );
  }

  const repo = detectGitHubRepo(opts.repo);
  const ref = detectGitRef(opts.ref);
  const workflowPath = path.join(ROOT_DIR, '.github', 'workflows', 'release-apk.yml');
  if (!fs.existsSync(workflowPath)) {
    throw new Error('Missing .github/workflows/release-apk.yml.');
  }

  if (opts.dryRun) {
    console.log('Dry-run validation passed:');
    console.log(`- App: ${appConfig?.expo?.name || 'imax'} (${appConfig?.expo?.android?.package})`);
    console.log(`- EAS profile: ${opts.profile} (buildType=${profileConfig.android.buildType}, channel=${profileConfig.channel || opts.profile})`);
    console.log(`- Target GitHub repo: ${repo} (ref=${ref})`);
    try {
      const dispatcher = checkGitHubDispatcherAvailable();
      console.log(`- GitHub dispatcher: ${dispatcher.mode}`);
    } catch (err) {
      console.log(`- GitHub dispatcher warning: ${err.message}`);
    }
    return;
  }

  const dispatcher = checkGitHubDispatcherAvailable();

  let buildId = opts.buildId.trim();
  if (!buildId) {
    console.log(`Starting EAS Android APK build (profile: ${opts.profile})...`);
    const buildRes = runCommand('npx', [
      'eas-cli',
      'build',
      '--platform',
      'android',
      '--profile',
      opts.profile,
      '--wait',
      '--json',
      '--non-interactive',
    ]);
    const parsedBuild = parseJsonFromCliOutput(buildRes.stdout);
    const buildObj = Array.isArray(parsedBuild) ? parsedBuild[0] : parsedBuild;
    if (!buildObj?.id) {
      throw new Error('EAS build did not return a build ID.');
    }
    if (buildObj.status !== 'FINISHED') {
      throw new Error(
        `EAS build ${buildObj.id} did not finish cleanly (status: ${buildObj.status}). Aborting release.`
      );
    }
    buildId = String(buildObj.id);
  }

  console.log(`Fetching exact metadata for EAS build ${buildId}...`);
  const viewRes = runCommand('npx', ['eas-cli', 'build:view', buildId, '--json']);
  const buildMeta = parseJsonFromCliOutput(viewRes.stdout);

  if (buildMeta?.id !== buildId) {
    throw new Error(`Unexpected build ID mismatch (${buildMeta?.id} !== ${buildId}).`);
  }
  if (buildMeta?.status !== 'FINISHED') {
    throw new Error(
      `Build ${buildId} has status "${buildMeta?.status}" (expected "FINISHED"). Aborting release.`
    );
  }
  if (buildMeta?.platform && String(buildMeta.platform).toUpperCase() !== 'ANDROID') {
    throw new Error(`Build ${buildId} is not an Android build (${buildMeta.platform}).`);
  }

  const artifactUrl = String(
    buildMeta?.artifacts?.buildUrl || buildMeta?.artifacts?.applicationArchiveUrl || ''
  ).trim();
  if (!/^https:\/\/.+\.apk(\?|$)/i.test(artifactUrl)) {
    throw new Error(`Build ${buildId} did not produce a valid APK artifact URL: "${artifactUrl}"`);
  }

  const appVersion = String(buildMeta?.appVersion || appConfig?.expo?.version || '').trim();
  const versionCodeRaw = String(buildMeta?.appBuildVersion || '').trim();
  const versionCode = Number.parseInt(versionCodeRaw, 10);
  if (!appVersion) {
    throw new Error(`Build ${buildId} is missing appVersion.`);
  }
  if (!Number.isInteger(versionCode) || versionCode <= 0 || String(versionCode) !== versionCodeRaw) {
    throw new Error(`Build ${buildId} has invalid Android versionCode: "${versionCodeRaw}".`);
  }

  console.log(
    `Dispatching release-apk.yml for ${repo} (tag: android-${versionCode}, version: ${appVersion}, build: ${buildId})...`
  );
  await dispatchWorkflow({
    dispatcher,
    repo,
    ref,
    inputs: {
      build_id: buildId,
      artifact_url: artifactUrl,
      app_version: appVersion,
      version_code: String(versionCode),
      release_notes: opts.notes || '',
    },
  });

  console.log(
    `Dispatched GitHub Actions release workflow for android-${versionCode}.\nCheck progress at: https://github.com/${repo}/actions`
  );
}

main().catch((err) => {
  console.error(`\n[release:android] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});

#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const DEP_MANIFEST_BASENAMES = new Set([
  'package.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'package-lock.json',
  'bun.lock',
  'bun.lockb',
  'Cargo.toml',
  'Cargo.lock',
  'go.mod',
  'go.sum',
  'pyproject.toml',
  'requirements.txt',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts'
])

const STOP_WORDS = new Set([
  'fix',
  'feat',
  'chore',
  'build',
  'deps',
  'ci',
  'docs',
  'refactor',
  'test',
  'upgrade',
  'update',
  'bump',
  'from',
  'to',
  'for',
  'with',
  'and',
  'the',
  'after',
  'compatibility',
  'issue',
  'pr',
  'main'
])

function isDependencyManifest(filePath) {
  return DEP_MANIFEST_BASENAMES.has(path.posix.basename(filePath))
}

function extractScopeTokens(text) {
  if (!text) {
    return []
  }

  const tokens = text
    .toLowerCase()
    .replaceAll(/[^a-z0-9@/_.-]+/g, ' ')
    .split(/\s+/)
    .map(token => token.replaceAll(/^[^a-z0-9@]+|[^a-z0-9]+$/g, ''))
    .filter(token => token.length >= 3 && !STOP_WORDS.has(token) && !/^\d+(\.\d+)*$/.test(token))

  return [...new Set(tokens)]
}

export function findOverlappingPrs({ openPrs, changedFiles, title = '', branch = '' }) {
  const normalizedChanged = new Set(changedFiles.map(file => file.trim()).filter(Boolean))
  const titleTokens = new Set(extractScopeTokens(title))
  const changedHasDeps = [...normalizedChanged].some(isDependencyManifest)

  const matches = []

  for (const pr of openPrs) {
    if (branch && pr.headRefName === branch) {
      continue
    }

    const prFiles = (pr.files || []).map(file => (typeof file === 'string' ? file : file.path)).filter(Boolean)
    const overlappingFiles = prFiles.filter(file => normalizedChanged.has(file))

    const prTokens = extractScopeTokens(pr.title)
    const matchingTokens = prTokens.filter(token => titleTokens.has(token))

    const touchesDeps = changedHasDeps && prFiles.some(isDependencyManifest)

    if (overlappingFiles.length > 0 || (touchesDeps && matchingTokens.length > 0)) {
      matches.push({
        number: pr.number,
        title: pr.title,
        headRefName: pr.headRefName,
        url: pr.url || '',
        overlappingFiles,
        matchingTokens
      })
    }
  }

  return matches
}

function runCommand(cmd, args, cwd) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()
}

function parseArgs(argv) {
  const options = {
    cwd: process.cwd(),
    repo: '',
    base: 'main',
    strict: false,
    selfTest: false,
    title: '',
    files: null
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--strict') {
      options.strict = true
    } else if (arg === '--self-test') {
      options.selfTest = true
    } else if (arg === '--cwd' && argv[i + 1]) {
      options.cwd = path.resolve(argv[i + 1])
      i += 1
    } else if (arg === '--repo' && argv[i + 1]) {
      options.repo = argv[i + 1]
      i += 1
    } else if (arg === '--base' && argv[i + 1]) {
      options.base = argv[i + 1]
      i += 1
    } else if (arg === '--title' && argv[i + 1]) {
      options.title = argv[i + 1]
      i += 1
    } else if (arg === '--files' && argv[i + 1]) {
      options.files = argv[i + 1].split(',').map(s => s.trim()).filter(Boolean)
      i += 1
    }
  }

  return options
}

function runSelfTest() {
  const openPrs = [
    {
      number: 163,
      title: 'fix(deps): upgrade nuxt to ^4.7.1 for vite 8.4.4 compatibility',
      headRefName: 'fix/lint-after-vite-bump',
      url: 'https://github.com/example/repo/pull/163',
      files: [{ path: 'package.json' }, { path: 'yarn.lock' }]
    },
    {
      number: 170,
      title: 'docs: update README quickstart',
      headRefName: 'docs/readme-update',
      url: 'https://github.com/example/repo/pull/170',
      files: [{ path: 'README.md' }]
    },
    {
      number: 180,
      title: 'build(deps): bump serde from 1.0.0 to 1.0.1',
      headRefName: 'dependabot/cargo/serde-1.0.1',
      url: 'https://github.com/example/repo/pull/180',
      files: [{ path: 'Cargo.lock' }]
    }
  ]

  const dupByFile = findOverlappingPrs({
    openPrs,
    changedFiles: ['yarn.lock'],
    title: 'fix(ci): upgrade nuxt to 4.7.1 for vite 8.4.4 compatibility',
    branch: 'fix/issue-164-ci-unctx-external'
  })
  assert.equal(dupByFile.length, 1)
  assert.equal(dupByFile[0].number, 163)
  assert.deepEqual(dupByFile[0].overlappingFiles, ['yarn.lock'])
  assert.ok(dupByFile[0].matchingTokens.includes('nuxt'))

  const dupByManifestToken = findOverlappingPrs({
    openPrs,
    changedFiles: ['Cargo.toml'],
    title: 'fix(deps): update serde to 1.0.1',
    branch: 'fix/serde-update'
  })
  assert.equal(dupByManifestToken.length, 1)
  assert.equal(dupByManifestToken[0].number, 180)
  assert.ok(dupByManifestToken[0].matchingTokens.includes('serde'))

  const selfPr = findOverlappingPrs({
    openPrs,
    changedFiles: ['README.md'],
    branch: 'docs/readme-update'
  })
  assert.equal(selfPr.length, 0)

  const disjoint = findOverlappingPrs({
    openPrs,
    changedFiles: ['AGENTS.md'],
    title: 'fix: add PR dedup check',
    branch: 'fix/issue-166-pr-dedup-check'
  })
  assert.equal(disjoint.length, 0)

  console.info('[check-open-prs] OK self-test passed (4/4 cases)')
}

function main() {
  const options = parseArgs(process.argv.slice(2))

  if (options.selfTest) {
    runSelfTest()
    return
  }

  const branch = options.files ? '' : runCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD'], options.cwd)
  const changedFiles = options.files ?? (() => {
    const diffOut = runCommand('git', ['diff', '--name-only', `origin/${options.base}...HEAD`], options.cwd)
    return diffOut ? diffOut.split('\n').filter(Boolean) : []
  })()

  if (changedFiles.length === 0) {
    console.info(`[check-open-prs] No changed files relative to origin/${options.base}.`)
    return
  }

  const ghArgs = [
    'pr',
    'list',
    '--state',
    'open',
    '--base',
    options.base,
    '--json',
    'number,title,headRefName,files,url'
  ]
  if (options.repo) {
    ghArgs.push('--repo', options.repo)
  }

  const rawPrs = runCommand('gh', ghArgs, options.cwd)
  const openPrs = JSON.parse(rawPrs || '[]')
  const overlaps = findOverlappingPrs({
    openPrs,
    changedFiles,
    title: options.title,
    branch
  })

  if (overlaps.length === 0) {
    console.info(`[check-open-prs] OK: no overlapping open PRs targeting ${options.base}.`)
    return
  }

  console.warn(`[check-open-prs] Found ${overlaps.length} overlapping open PR(s) targeting ${options.base}:`)
  for (const match of overlaps) {
    const details = [
      match.overlappingFiles.length > 0 ? `files: ${match.overlappingFiles.join(', ')}` : '',
      match.matchingTokens.length > 0 ? `tokens: ${match.matchingTokens.join(', ')}` : ''
    ].filter(Boolean).join('; ')
    console.warn(`  - #${match.number} (${match.headRefName}): ${match.title} [${details}] ${match.url}`)
  }
  console.warn('[check-open-prs] Reuse/update an existing PR or close it as superseded before opening a duplicate.')

  if (options.strict) {
    process.exitCode = 1
  }
}

main()

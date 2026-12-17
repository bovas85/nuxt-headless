import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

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

  const matches = []

  for (const pr of openPrs) {
    if (branch && pr.headRefName === branch) {
      continue
    }

    const prFiles = (pr.files || []).map(file => (typeof file === 'string' ? file : file.path)).filter(Boolean)
    const overlappingFiles = prFiles.filter(file => normalizedChanged.has(file))

    const prTokens = extractScopeTokens(pr.title)
    const matchingTokens = prTokens.filter(token => titleTokens.has(token))

    const touchesDeps = (normalizedChanged.has('package.json') || normalizedChanged.has('yarn.lock'))
      && (prFiles.includes('package.json') || prFiles.includes('yarn.lock'))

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

function runCommand(cmd, args) {
  return execFileSync(cmd, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()
}

function parseArgs(argv) {
  const options = {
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
      url: 'https://github.com/bovas85/nuxt-headless/pull/163',
      files: [{ path: 'package.json' }, { path: 'yarn.lock' }]
    },
    {
      number: 170,
      title: 'docs: update README quickstart',
      headRefName: 'docs/readme-update',
      url: 'https://github.com/bovas85/nuxt-headless/pull/170',
      files: [{ path: 'README.md' }]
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

  console.info('[check-open-prs] OK self-test passed (3/3 cases)')
}

function main() {
  const options = parseArgs(process.argv.slice(2))

  if (options.selfTest) {
    runSelfTest()
    return
  }

  const branch = runCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  const changedFiles = options.files ?? (() => {
    const diffOut = runCommand('git', ['diff', '--name-only', `origin/${options.base}...HEAD`])
    return diffOut ? diffOut.split('\n').filter(Boolean) : []
  })()

  if (changedFiles.length === 0) {
    console.info(`[check-open-prs] No changed files relative to origin/${options.base}.`)
    return
  }

  const rawPrs = runCommand('gh', [
    'pr',
    'list',
    '--state',
    'open',
    '--base',
    options.base,
    '--json',
    'number,title,headRefName,files,url'
  ])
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

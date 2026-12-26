#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  sanitizeTmdbPayload,
  signDeveloperJwt,
  verifyDeveloperJwt,
  verifyPassphrase,
} from '../vercel-api/lib/security.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

function transpileTsToCjs(sourcePath, overrideSource) {
  const code = overrideSource ?? fs.readFileSync(sourcePath, 'utf8');
  const transpiled = ts.transpileModule(code, {
    fileName: sourcePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
    },
  });

  return transpiled.outputText
    .replace(/require\("@\/constants\/contentFilters"\)/g, 'require("./constants/contentFilters.cjs")')
    .replace(/require\("@\/utils\/contentFilter"\)/g, 'require("./utils/contentFilter.cjs")')
    .replace(/require\("@\/utils\/feedRotation"\)/g, 'require("./utils/feedRotation.cjs")');
}

function loadCompiledBundle(nsfwOverride) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'imax-rec-test-'));
  fs.mkdirSync(path.join(tmpDir, 'constants'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'utils'), { recursive: true });

  const configSource =
    typeof nsfwOverride === 'boolean'
      ? `export const CONTENT_FILTERS = { NSFW_FILTER_ENABLED: ${nsfwOverride} } as const;\n`
      : undefined;

  fs.writeFileSync(
    path.join(tmpDir, 'constants', 'contentFilters.cjs'),
    transpileTsToCjs(path.join(ROOT_DIR, 'constants', 'contentFilters.ts'), configSource),
    'utf8'
  );
  fs.writeFileSync(
    path.join(tmpDir, 'utils', 'contentFilter.cjs'),
    transpileTsToCjs(path.join(ROOT_DIR, 'utils', 'contentFilter.ts')),
    'utf8'
  );
  fs.writeFileSync(
    path.join(tmpDir, 'utils', 'feedRotation.cjs'),
    transpileTsToCjs(path.join(ROOT_DIR, 'utils', 'feedRotation.ts')),
    'utf8'
  );

  // Rewrite sibling relative imports generated above for files living inside tmpDir/utils
  const filterJs = fs
    .readFileSync(path.join(tmpDir, 'utils', 'contentFilter.cjs'), 'utf8')
    .replace(/require\("\.\/constants\/contentFilters\.cjs"\)/g, 'require("../constants/contentFilters.cjs")');
  fs.writeFileSync(path.join(tmpDir, 'utils', 'contentFilter.cjs'), filterJs, 'utf8');

  const cleanup = () => fs.rmSync(tmpDir, { recursive: true, force: true });

  return {
    contentFilters: require(path.join(tmpDir, 'constants', 'contentFilters.cjs')),
    contentFilter: require(path.join(tmpDir, 'utils', 'contentFilter.cjs')),
    feedRotation: require(path.join(tmpDir, 'utils', 'feedRotation.cjs')),
    cleanup,
  };
}

let passed = 0;
function runTest(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const live = loadCompiledBundle();
const filterOn = loadCompiledBundle(true);
const filterOff = loadCompiledBundle(false);

try {
  runTest('Central config boolean matches helper functions', () => {
    const { CONTENT_FILTERS } = live.contentFilters;
    const { isNsfwFilterEnabled, getTmdbIncludeAdultParam } = live.contentFilter;
    assert.equal(typeof CONTENT_FILTERS.NSFW_FILTER_ENABLED, 'boolean');
    assert.equal(isNsfwFilterEnabled(), CONTENT_FILTERS.NSFW_FILTER_ENABLED);
    assert.equal(
      getTmdbIncludeAdultParam(),
      CONTENT_FILTERS.NSFW_FILTER_ENABLED ? 'include_adult=false' : 'include_adult=true'
    );
  });

  runTest('NSFW_FILTER_ENABLED=true blocks adult=true, keywords, and missing posters', () => {
    const { isNsfwFilterEnabled, getTmdbIncludeAdultParam, filterSafeContent, isAllowedFeedItem } =
      filterOn.contentFilter;

    assert.equal(isNsfwFilterEnabled(), true);
    assert.equal(getTmdbIncludeAdultParam(), 'include_adult=false');

    const safeMovie = {
      id: 1,
      poster_path: '/safe.jpg',
      adult: false,
      title: 'Edge of Tomorrow',
      overview: 'Sci-fi action movie.',
    };
    const adultFlagItem = {
      id: 2,
      poster_path: '/adult.jpg',
      adult: true,
      title: 'Explicit Title',
      overview: 'Adult release.',
    };
    const keywordItem = {
      id: 3,
      poster_path: '/kw.jpg',
      adult: false,
      title: 'Uncensored Ecchi OVA',
      overview: 'Contains mature scenes.',
    };
    const missingPoster = {
      id: 4,
      poster_path: null,
      adult: false,
      title: 'Missing Poster',
      overview: 'Clean overview.',
    };

    const filtered = filterSafeContent([safeMovie, adultFlagItem, keywordItem, missingPoster]);
    assert.deepEqual(filtered.map((x) => x.id), [1]);
    assert.equal(isAllowedFeedItem(missingPoster, { requirePoster: false }), true);
  });

  runTest('NSFW_FILTER_ENABLED=false disables adult exclusions everywhere cleanly', () => {
    const { isNsfwFilterEnabled, getTmdbIncludeAdultParam, filterSafeContent, isKoreanContentMetadata, isValidAnimeMetadata } =
      filterOff.contentFilter;

    assert.equal(isNsfwFilterEnabled(), false);
    assert.equal(getTmdbIncludeAdultParam(), 'include_adult=true');

    const adultMovie = {
      id: 10,
      poster_path: '/a.jpg',
      adult: true,
      title: 'Adult Drama',
      overview: 'Explicit content.',
    };
    const adultKorean = {
      id: 11,
      poster_path: '/k.jpg',
      adult: true,
      original_language: 'ko',
      name: 'Mature Korean Film',
      overview: 'Erotic thriller.',
    };
    const adultAnime = {
      id: 12,
      poster_path: '/an.jpg',
      adult: true,
      original_language: 'ja',
      genre_ids: [16, 18],
      vote_count: 50,
      name: 'Mature Anime',
      overview: 'Contains ecchi comedy elements.',
    };

    assert.equal(filterSafeContent([adultMovie]).length, 1);
    assert.equal(isKoreanContentMetadata(adultKorean), true);
    assert.equal(isValidAnimeMetadata(adultAnime), true);
  });

  runTest('K-Drama and Anime metadata guards prevent unrelated leakage', () => {
    const { isKoreanContentMetadata, isValidAnimeMetadata } = filterOn.contentFilter;

    assert.equal(
      isKoreanContentMetadata({ id: 20, poster_path: '/ko.jpg', original_language: 'ko', name: 'Signal', overview: 'Crime thriller.' }),
      true
    );
    assert.equal(
      isKoreanContentMetadata({ id: 21, poster_path: '/us.jpg', original_language: 'en', name: 'Breaking Bad', overview: 'US drama.' }),
      false
    );

    assert.equal(
      isValidAnimeMetadata({
        id: 30,
        poster_path: '/anime.jpg',
        original_language: 'ja',
        genre_ids: [16, 10759],
        vote_count: 120,
        name: 'Frieren',
        overview: 'An elf mage journeys after the hero party defeats the demon king.',
      }),
      true
    );
    assert.equal(
      isValidAnimeMetadata({
        id: 31,
        poster_path: '/western.jpg',
        original_language: 'en',
        genre_ids: [16, 35],
        vote_count: 500,
        name: 'Arcane',
        overview: 'Western animated series.',
      }),
      false
    );
    assert.equal(
      isValidAnimeMetadata({
        id: 32,
        poster_path: '/talk.jpg',
        original_language: 'ja',
        genre_ids: [16, 10767],
        vote_count: 50,
        name: 'Anime Talk Show',
        overview: 'Voice actor talk show.',
      }),
      false
    );
    assert.equal(
      isValidAnimeMetadata({
        id: 33,
        poster_path: '/sparse.jpg',
        original_language: 'ja',
        genre_ids: [16],
        vote_count: 1,
        name: 'Obscure OVA',
        overview: 'Short.',
      }),
      true,
      'Obscure Japanese animation OVAs with low vote counts or brief overviews must not be dropped'
    );
  });

  runTest('Rotation seed, deduplication, penalty decay, and cross-section allocation', () => {
    const {
      buildRotationSeed,
      getRotatedPage,
      getImpressionPenalty,
      deduplicateItems,
      prioritizeAndRotateItems,
      allocateFeedSections,
    } = live.feedRotation;

    const makeItem = (id, media_type = 'movie') => ({
      id,
      media_type,
      title: `Title ${media_type}-${id}`,
      poster_path: `/${id}.jpg`,
      backdrop_path: null,
      overview: 'Sample overview text.',
      vote_average: 7.5,
      genre_ids: [18],
    });

    // Deduplication keeps distinct media types
    const deduped = deduplicateItems([makeItem(1, 'movie'), makeItem(1, 'movie'), makeItem(1, 'tv')]);
    assert.equal(deduped.length, 2);

    // Determinism within session and rotation across sessions
    const s1 = buildRotationSeed(1, 0);
    const s2 = buildRotationSeed(2, 0);
    const s3 = buildRotationSeed(3, 0);
    const s4 = buildRotationSeed(4, 0);
    assert.equal(getRotatedPage('all:popular', s1, 4), getRotatedPage('all:popular', s1, 4));
    const uniquePages = new Set([
      getRotatedPage('all:popular', s1, 4),
      getRotatedPage('all:popular', s2, 4),
      getRotatedPage('all:popular', s3, 4),
      getRotatedPage('all:popular', s4, 4),
    ]);
    assert.ok(uniquePages.size >= 3, 'Expected pages to rotate across sessions');

    // Penalty decays over time for gradual reintroduction
    const now = Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    const recentPenalty = getImpressionPenalty({ lastShownAt: now - 2 * 60 * 60 * 1000, count: 2 }, now);
    const midPenalty = getImpressionPenalty({ lastShownAt: now - 2 * DAY, count: 2 }, now);
    const oldPenalty = getImpressionPenalty({ lastShownAt: now - 10 * DAY, count: 2 }, now);
    assert.ok(recentPenalty > midPenalty && midPenalty > oldPenalty && oldPenalty <= 1);

    // Unseen items rank ahead of recently shown items; stable across repeated calls
    const pool = Array.from({ length: 12 }, (_, idx) => makeItem(100 + idx));
    const shownSnapshot = {
      'movie:100': { lastShownAt: now - 60 * 1000, count: 3 },
      'movie:101': { lastShownAt: now - 60 * 1000, count: 2 },
    };
    const passA = prioritizeAndRotateItems(pool, {
      rowKey: 'test-row',
      rotationSeed: s1,
      shownSnapshot,
      referenceNowMs: now,
    });
    const passB = prioritizeAndRotateItems(pool, {
      rowKey: 'test-row',
      rotationSeed: s1,
      shownSnapshot,
      referenceNowMs: now,
    });
    assert.deepEqual(
      passA.map((i) => i.id),
      passB.map((i) => i.id),
      'Same-session ordering must remain stable with zero per-render reshuffling'
    );
    assert.notEqual(passA[0].id, 100, 'Recently shown item should not stay pinned at slot 0');
    assert.ok(passA.findIndex((i) => i.id === 100) >= 8, 'Recently shown item should move behind unseen titles');

    // Cross-section deduplication across overlapping rows
    const row1Pool = Array.from({ length: 10 }, (_, i) => makeItem(200 + i));
    const row2Pool = Array.from({ length: 16 }, (_, i) => makeItem(200 + i));
    const allocated = allocateFeedSections(
      [
        { row: { key: 'row1', data: row1Pool }, maxItems: 8, minItems: 6 },
        { row: { key: 'row2', data: row2Pool }, maxItems: 8, minItems: 6 },
      ],
      { rotationSeed: s1, shownSnapshot: {}, referenceNowMs: now }
    );
    const row1Ids = new Set(allocated[0].data.map((i) => i.id));
    const row2Overlap = allocated[1].data.filter((i) => row1Ids.has(i.id));
    assert.equal(row2Overlap.length, 0, 'Row 2 must pick non-overlapping titles when alternatives exist');
  });

  runTest('Source wiring enforces centralized NSFW config and infinite ViewAll', () => {
    const apiSource = fs.readFileSync(path.join(ROOT_DIR, 'api', 'getProviders.ts'), 'utf8');
    assert.equal(apiSource.includes('getTmdbIncludeAdultParam()'), true);
    assert.equal(apiSource.includes('isNsfwFilterEnabled()'), true);

    const hooksSource = fs.readFileSync(path.join(ROOT_DIR, 'hooks', 'useProviders.ts'), 'utf8');
    assert.equal(hooksSource.includes("return isNsfwOnlyMode() ? 'dev-nsfw-only' : 'dev-nsfw';"), true);
    assert.equal(hooksSource.includes('useNsfwCatalog'), true);
    assert.equal(hooksSource.includes('useInfiniteSectionContent'), true);

    for (const tabFile of ['index.tsx', 'kdrama.tsx', 'anime.tsx', 'search.tsx']) {
      const src = fs.readFileSync(path.join(ROOT_DIR, 'app', '(tabs)', tabFile), 'utf8');
      assert.equal(src.includes('<NsfwFilterBadge'), true, `${tabFile} should include NsfwFilterBadge`);
    }

    const badgeSrc = fs.readFileSync(path.join(ROOT_DIR, 'components', 'NsfwFilterBadge.tsx'), 'utf8');
    assert.equal(
      badgeSrc.includes('if (!isDeveloper || isNsfwFilterEnabled()) return null;'),
      true,
      'NsfwFilterBadge must render only when verified developer session unlocks NSFW'
    );
    assert.equal(badgeSrc.includes('toggleNsfwOnly'), true);

    const myImaxSrc = fs.readFileSync(path.join(ROOT_DIR, 'app', '(tabs)', 'my-imax.tsx'), 'utf8');
    assert.equal(myImaxSrc.includes('<DeveloperUnlockModal'), true);

    const workflowSrc = fs.readFileSync(
      path.join(ROOT_DIR, '.github', 'workflows', 'release-apk.yml'),
      'utf8'
    );
    assert.equal(workflowSrc.includes('imax.apk'), true);
    assert.equal(workflowSrc.includes('app.apk'), false);

    const detailSrc = fs.readFileSync(path.join(ROOT_DIR, 'app', '(index)', 'ContentDetail.tsx'), 'utf8');
    const heroSrc = fs.readFileSync(path.join(ROOT_DIR, 'components', 'HeroBanner.tsx'), 'utf8');
    assert.equal(detailSrc.includes('<ImdbRatingBadge'), true);
    assert.equal(heroSrc.includes('<ImdbRatingBadge'), true);

    const viewAllSrc = fs.readFileSync(path.join(ROOT_DIR, 'app', '(index)', 'ViewAll.tsx'), 'utf8');
    assert.equal(viewAllSrc.includes('useInfiniteSectionContent'), true);
    assert.equal(viewAllSrc.includes('onEndReached={handleLoadMore}'), true);
  });

  runTest('Developer-only runtime session & Vercel JWT/proxy security checks', () => {
    const {
      setDeveloperNsfwSession,
      setDeveloperNsfwOnly,
      isNsfwFilterEnabled,
      isNsfwOnlyMode,
      isDeveloperNsfwUnlocked,
      getTmdbIncludeAdultParam,
      filterSafeContent,
    } = live.contentFilter;

    // Default / regular / brother user: always filtered, cannot enable NSFW-only
    setDeveloperNsfwSession(null, false);
    setDeveloperNsfwOnly(true);
    assert.equal(isDeveloperNsfwUnlocked(), false);
    assert.equal(isNsfwFilterEnabled(), true);
    assert.equal(isNsfwOnlyMode(), false);
    assert.equal(getTmdbIncludeAdultParam(), 'include_adult=false');

    // Forged or unverified token cannot unlock
    setDeveloperNsfwSession('forged-token', true);
    assert.equal(isDeveloperNsfwUnlocked(), false);
    assert.equal(isNsfwFilterEnabled(), true);

    // Server-side scrypt hash + JWT sign/verify + revocation
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync('correct-horse-battery', Buffer.from(salt, 'hex'), 32).toString('hex');
    process.env.DEVELOPER_SECRET_HASH = `scrypt$${salt}$${derived}`;
    process.env.JWT_SIGNING_SECRET = '0123456789abcdef0123456789abcdef';
    process.env.DEVELOPER_TOKEN_VERSION = '1';

    assert.equal(verifyPassphrase('correct-horse-battery'), true);
    assert.equal(verifyPassphrase('wrong-passphrase'), false);

    const { token } = signDeveloperJwt();
    assert.ok(verifyDeveloperJwt(token));
    assert.equal(verifyDeveloperJwt(`${token}tampered`), null);

    // Verified JWT unlocks developer NSFW session and allows NSFW-only mode
    setDeveloperNsfwSession(token, true);
    setDeveloperNsfwOnly(true);
    assert.equal(isDeveloperNsfwUnlocked(), true);
    assert.equal(isNsfwFilterEnabled(), false);
    assert.equal(isNsfwOnlyMode(), true);
    assert.equal(getTmdbIncludeAdultParam(), 'include_adult=true');
    assert.equal(filterSafeContent([{ id: 99, poster_path: '/x.jpg', adult: true }]).length, 1);

    // Token revocation via DEVELOPER_TOKEN_VERSION bump invalidates prior tokens
    process.env.DEVELOPER_TOKEN_VERSION = '2';
    assert.equal(verifyDeveloperJwt(token), null);

    // Locking clears developer access and NSFW-only mode immediately
    setDeveloperNsfwSession(null, false);
    assert.equal(isDeveloperNsfwUnlocked(), false);
    assert.equal(isNsfwFilterEnabled(), true);
    assert.equal(isNsfwOnlyMode(), false);
    assert.equal(getTmdbIncludeAdultParam(), 'include_adult=false');
    assert.equal(filterSafeContent([{ id: 99, poster_path: '/x.jpg', adult: true }]).length, 0);

    // Server-side TMDB sanitizer blocks adult items for non-developer requests
    const sanitized = sanitizeTmdbPayload({
      results: [
        { id: 1, title: 'Normal Film', adult: false, overview: 'Safe' },
        { id: 2, title: 'Explicit Film', adult: true, overview: 'Adult' },
        { id: 3, title: 'Ecchi OVA', adult: false, overview: 'Contains ecchi scenes' },
      ],
    });
    assert.deepEqual(sanitized.results.map((r) => r.id), [1]);
  });

  console.log(`\nALL ${passed} VERIFICATION CHECKS PASSED.`);
} finally {
  live.cleanup();
  filterOn.cleanup();
  filterOff.cleanup();
}

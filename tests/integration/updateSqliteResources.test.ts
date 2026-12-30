import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { CLI_FILE } from '../../src/cli/shared.js';
import { updateCompatibility } from '../../src/cli/sqlite/compatibility.js';
import { isOverlaySqliteStale, rebuildOverlaySqliteFromState } from '../../src/cli/sqlite/overlay.js';
import { parseUpdateArgs, runUpdate } from '../../src/cli/update.js';
import { SQLiteManager } from '../../src/database/sqliteManager.js';
import {
  getOverlayRoot,
  getOverlaySqliteDbPath,
  readOverlayState,
  resolveSQLiteDbPath,
  writeOverlaySqliteBase,
  writeOverlayStateAtomic,
} from '../../src/utils/dataPaths.js';

const COMPAT_JSON = [
  {
    product_name: '반입WAS',
    product_version: '1.0',
    framework_version: '4.3',
    category: 'WAS',
    compatibility_level: 1,
    vendor: '반입벤더',
    verified_date: '2026-01-01',
    description: null,
    url: null,
  },
];

let root: string;
let input: string;
let bundledDb: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'egov-sqlite-it-'));
  vi.stubEnv('EGOV_MCP_DATA_DIR', path.join(root, 'overlay'));
  bundledDb = resolveSQLiteDbPath(CLI_FILE);
  input = path.join(root, 'import');
  await fs.outputJSON(path.join(input, 'compatibility', 'compatibility-software.json'), COMPAT_JSON);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.remove(root);
});

function importArgs() {
  return ['--resource=compatibility', '--from-file', input, '--yes'];
}

function currentProducts() {
  const sqlite = new SQLiteManager(resolveSQLiteDbPath(CLI_FILE), { readonly: true });
  try {
    return sqlite.queryCompatibleSoftware({ limit: 1 });
  } finally {
    sqlite.close();
  }
}

function expectImportedProduct() {
  expect(resolveSQLiteDbPath(CLI_FILE)).toBe(getOverlaySqliteDbPath());
  expect(currentProducts()).toMatchObject({ total: 1, rows: [{ product_name: '반입WAS' }] });
}

async function importOverlay() {
  await updateCompatibility(parseUpdateArgs(importArgs()));
  expectImportedProduct();
}

it('CLI는 반입을 건너뛰고 SQLite 모듈은 사본에만 반입 자료를 적재합니다', async () => {
  expect(await runUpdate(importArgs())).toBe(0);
  expect(readOverlayState()).toBeNull();
  expect(await fs.pathExists(getOverlaySqliteDbPath())).toBe(false);

  await importOverlay();
  const entry = readOverlayState()!.resources.compatibility!;
  expect(entry).toMatchObject({ row_count: 1, origin: 'from-file' });
  const stored = path.join(getOverlayRoot(), entry.dir!, 'compatibility-software.json');
  expect(await fs.readJSON(stored)).toEqual(COMPAT_JSON);
});

it('번들 세대가 다르면 동봉본을 조회하고 보관 원본으로 사본을 재구성합니다', async () => {
  await importOverlay();
  await fs.remove(input);
  // 실제 패키지의 state.json 대신 임시 사본의 기준 시각만 이전 세대로 바꿉니다.
  writeOverlaySqliteBase({ bundled_generated_at: '2000-01-01T00:00:00.000Z' });
  expect(isOverlaySqliteStale()).toBe(true);
  expect(resolveSQLiteDbPath(CLI_FILE)).toBe(bundledDb);

  // 이전 DB를 그대로 사용해도 통과하지 않도록 보관 JSON만 남깁니다.
  await fs.remove(getOverlaySqliteDbPath());
  await rebuildOverlaySqliteFromState();
  expect(isOverlaySqliteStale()).toBe(false);
  expectImportedProduct();
});

it('CLI 롤백은 적용본을 보존하고 마지막 적용분이 없는 상태에서 재구성하면 번들로 복귀합니다', async () => {
  const bundled = currentProducts();
  await importOverlay();
  const state = readOverlayState()!;
  expect(await runUpdate(['--rollback=compatibility'])).toBe(0);
  expect(readOverlayState()).toEqual(state);
  expectImportedProduct();

  delete state.resources.compatibility;
  writeOverlayStateAtomic(state);
  await rebuildOverlaySqliteFromState();
  expect(await fs.pathExists(getOverlaySqliteDbPath())).toBe(false);
  expect(resolveSQLiteDbPath(CLI_FILE)).toBe(bundledDb);
  expect(currentProducts()).toEqual(bundled);
});

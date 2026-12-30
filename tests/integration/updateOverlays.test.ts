import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { runUpdate } from '../../src/cli/update.js';
import { buildManifest, writeManifestFile, writeSnapshotFile } from '../../src/kb/snapshot.js';
import { GuideSearchManager } from '../../src/rag/guideManager.js';
import { DeveloperKnowledgeManager } from '../../src/rag/knowledgeManager.js';
import {
  EMBEDDING_MODEL_ID, SCHEMA_VERSION, getOverlayRoot, readOverlayState,
  resolveResource, writeOverlayStateAtomic,
} from '../../src/utils/dataPaths.js';
import { makeTarGz, type FixtureEntry } from '../unit/_tarFixture.js';

const model = new URL('../../models/Xenova/multilingual-e5-small/onnx/model_quantized.onnx', import.meta.url);
let root: string;
let input: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'egov-overlay-'));
  vi.stubEnv('EGOV_MCP_DATA_DIR', path.join(root, 'data'));
  input = path.join(root, 'input');
  await fs.ensureDir(input);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.remove(root);
});

const source = { name: 'repo/source.txt', content: 'source' };
const first = [{ name: 'repo/pom.xml', content: 'one' }];
const second = [{ name: 'repo/pom.xml', content: 'two' }, source];

async function components(tag: string, files: FixtureEntry[], ...flags: string[]) {
  await fs.writeFile(path.join(input, 'components-src.tar.gz'), makeTarGz(files));
  return runUpdate(['--resource=components', '--from-file', input, '--yes', `--components-tag=${tag}`, ...flags]);
}

async function activePom() {
  const active = resolveResource('common_components');
  expect(active.source).toBe('overlay');
  return fs.readFile(path.join(active.dir, 'pom.xml'), 'utf8');
}

it('직전 소스의 태그와 파일 수를 복원하고 되돌린 버전을 강제 옵션 없이 다시 적용한다', async () => {
  expect(await components('v1', first)).toBe(0);
  expect(await components('v2', second, '--keep-previous')).toBe(0);
  expect(await runUpdate(['--rollback=components'])).toBe(0);
  expect(await activePom()).toBe('one');
  expect(readOverlayState()?.resources.common_components).toMatchObject({ source_version: 'v1', file_count: 1 });
  expect(await components('v2', second)).toBe(0);
  expect(await activePom()).toBe('two');
  expect(await runUpdate(['--rollback=components'])).toBe(0);
  expect(resolveResource('common_components').source).toBe('bundled');
});

it('조회와 롤백을 함께 요청하면 상태를 보존하고 별칭이 중복된 롤백도 한 세대만 되돌린다', async () => {
  expect(await components('v1', first)).toBe(0);
  expect(await components('v2', second, '--keep-previous')).toBe(0);
  const before = readOverlayState();
  const rollback = '--rollback=components,common_components';
  expect(await runUpdate(['--check', rollback])).toBe(1);
  expect(readOverlayState()).toEqual(before);
  expect(await activePom()).toBe('two');

  expect(await runUpdate([rollback])).toBe(0);
  expect(await activePom()).toBe('one');
  expect(readOverlayState()?.resources.common_components).toMatchObject({
    source_version: 'v1', file_count: 1,
  });
  expect(await components('v2', second)).toBe(0);
  expect(await activePom()).toBe('two');
});

it('직전 경로만 저장된 구형 상태에서 새 버전의 표시와 건수를 물려받지 않는다', async () => {
  const previous = path.join('resources', 'common_components', 'v-old');
  await fs.outputFile(path.join(getOverlayRoot(), previous, 'pom.xml'), 'old');
  writeOverlayStateAtomic({
    schema_version: SCHEMA_VERSION,
    resources: { common_components: {
      dir: 'resources/common_components/v-new', previous_dir: previous,
      source_version: 'new', file_count: 9, metadata_version: '5.1.0',
    } },
  });
  expect(await runUpdate(['--rollback=components'])).toBe(0);
  expect(await activePom()).toBe('old');
  const entry = readOverlayState()!.resources.common_components!;
  expect(entry.metadata_version).toBe('5.1.0');
  expect(entry.source_version).toBeUndefined();
  expect(entry.file_count).toBeUndefined();
  expect(await components('new', second)).toBe(0);
  expect(await activePom()).toBe('two');
});

it('같은 경로명으로 정규화되는 태그도 별도로 보관하고 반입 실패 시 두 적용본을 유지한다', async () => {
  expect(await components('v/1', first)).toBe(0);
  expect(await components('v-1', second, '--keep-previous')).toBe(0);
  const before = readOverlayState();
  expect(await components('v-1', [source], '--force')).toBe(1);
  expect(readOverlayState()).toEqual(before);
  expect(await activePom()).toBe('two');
  expect(await fs.readdir(path.join(getOverlayRoot(), 'resources', 'common_components'))).toHaveLength(2);
  expect(await runUpdate(['--rollback=components'])).toBe(0);
  expect(await activePom()).toBe('one');
});

it.skipIf(!fs.existsSync(model))('동일 버전 가이드 재색인 실패 후 검색과 롤백을 모두 유지한다', async () => {
  const docs = path.join(input, 'egovframe_guide');
  await fs.outputFile(path.join(docs, '_index.md'), '목차');
  const update = () => runUpdate(['--resource=guide', '--from-file', input, '--yes', '--force']);
  async function search() {
    const guide = resolveResource('guide');
    expect(guide.source).toBe('overlay');
    const manager = new GuideSearchManager(guide.dir);
    await manager.initialize({ createIfMissing: false });
    return (await manager.searchGuide('공식 가이드')).map(hit => hit.source).sort();
  }
  const body = '공식 가이드 반입 시 기존 검색 문서를 보존하는 방법을 설명합니다. '.repeat(3);
  await fs.writeFile(path.join(docs, 'first.md'), body);
  expect(await update()).toBe(0);
  await fs.writeFile(path.join(docs, 'second.md'), `추가 문서: ${body}`);
  expect(await update()).toBe(0);
  const before = readOverlayState();
  await fs.remove(path.join(docs, 'first.md'));
  await fs.remove(path.join(docs, 'second.md'));
  expect(await update()).toBe(1);
  expect(readOverlayState()).toEqual(before);
  expect(await search()).toEqual(['first.md', 'second.md']);
  expect(await runUpdate(['--rollback=guide'])).toBe(0);
  expect(await search()).toEqual(['first.md']);
  expect(readOverlayState()?.resources.guide?.chunk_count).toBe(1);
}, 120_000);

it.skipIf(!fs.existsSync(model))('같은 버전의 개발자 지식을 전량 재구축할 때 복사 원본을 유지한다', async () => {
  const version = '2026-01-01.0';
  const dir = path.join('resources', 'developer_knowledge', `v-${version}`);
  const seed = new DeveloperKnowledgeManager(path.join(getOverlayRoot(), dir));
  await seed.initialize();
  writeOverlayStateAtomic({
    schema_version: SCHEMA_VERSION,
    resources: { developer_knowledge: { version, dir, row_count: 0, embedding_model: EMBEDDING_MODEL_ID } },
  });
  writeManifestFile(path.join(input, 'manifest.json'), buildManifest(version, 1));
  writeSnapshotFile(path.join(input, 'snapshot.jsonl.gz'), [
    { id: 'qa:101', kind: 'qa', title: '전량 구축', question: '질문', answer: '답변' },
  ]);
  expect(await runUpdate(['--resource=knowledge', '--full', '--from-file', input, '--yes'])).toBe(0);
  const active = new DeveloperKnowledgeManager(resolveResource('developer_knowledge').dir);
  await active.initialize({ createIfMissing: false });
  expect((await active.listSourceRows(['qa'])).map(row => row.originalId)).toEqual(['101']);
  expect(await runUpdate(['--rollback=knowledge'])).toBe(0);
  const restored = resolveResource('developer_knowledge');
  expect(restored.source).toBe('overlay');
  expect(restored.state).toMatchObject({ version, dir, row_count: 0 });
}, 120_000);

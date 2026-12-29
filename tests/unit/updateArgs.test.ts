/**
 * update CLI 인자 파서 단위 테스트
 */
import { describe, it, expect } from 'vitest';
import { parseUpdateArgs } from '../../src/cli/update.js';
import { sanitizeVersionDirName } from '../../src/cli/shared.js';

describe('parseUpdateArgs', () => {
  it('기본값 — 전체 리소스 대상', () => {
    const o = parseUpdateArgs([]);
    expect(o.resources).toEqual([
      'developer_knowledge', 'guide', 'common_components', 'compatibility',
    ]);
    expect(o.check).toBe(false);
    expect(o.rollback).toBe(false);
  });

  it('--resource 별칭과 중복 제거', () => {
    const o = parseUpdateArgs(['--resource=knowledge,components,components']);
    expect(o.resources).toEqual(['developer_knowledge', 'common_components']);
  });

  it('SQLite 리소스 별칭 — compat 도 인식한다', () => {
    const o = parseUpdateArgs(['--resource=compat', '--compatibility-tag=v4.3.0']);
    expect(o.resources).toEqual(['compatibility']);
    expect(o.compatibilityTag).toBe('v4.3.0');
  });

  it('제거된 custom_terms 리소스는 알 수 없는 리소스로 거부한다', () => {
    expect(() => parseUpdateArgs(['--resource=custom_terms'])).toThrow(/알 수 없는 리소스/);
    expect(() => parseUpdateArgs(['--resource=custom'])).toThrow(/알 수 없는 리소스/);
  });

  it('`--flag=값` 과 `--flag 값` 둘 다 허용', () => {
    const eq = parseUpdateArgs(['--guide-tag=v5.0.1', '--from-file=/tmp/kb']);
    expect(eq.guideTag).toBe('v5.0.1');
    expect(eq.fromFileDir).toBe('/tmp/kb');

    const sp = parseUpdateArgs(['--guide-tag', 'v5.0.1', '--from-file', '/tmp/kb']);
    expect(sp.guideTag).toBe('v5.0.1');
    expect(sp.fromFileDir).toBe('/tmp/kb');
  });

  it('--rollback=<리소스> 는 대상 한정 롤백', () => {
    const o = parseUpdateArgs(['--rollback=guide']);
    expect(o.rollback).toBe(true);
    expect(o.rollbackTargets).toEqual(['guide']);
  });

  it('롤백 대상은 별칭을 해석한 뒤 처음 지정한 순서로 한 번씩만 선택한다', () => {
    const o = parseUpdateArgs([
      '--rollback=guide,knowledge,components,guide,developer_knowledge,common_components',
    ]);
    expect(o.rollbackTargets).toEqual(['guide', 'developer_knowledge', 'common_components']);
  });

  it.each(['--rollback', '--rollback=guide', '--rollback=guide,guide'])('--check 와 %s 는 순서에 관계없이 거부한다', (rollback) => {
    expect(() => parseUpdateArgs(['--check', rollback])).toThrow(/--check.*--rollback/);
    expect(() => parseUpdateArgs([rollback, '--check'])).toThrow(/--check.*--rollback/);
  });

  it('알 수 없는 옵션/리소스는 거부', () => {
    expect(() => parseUpdateArgs(['--unknown'])).toThrow(/알 수 없는 옵션/);
    expect(() => parseUpdateArgs(['--resource=sqlite'])).toThrow(/알 수 없는 리소스/);
  });

  it('값이 필요한 옵션에 값이 없으면 거부', () => {
    expect(() => parseUpdateArgs(['--from-file'])).toThrow(/값이 필요/);
    expect(() => parseUpdateArgs(['--guide-tag', '--yes'])).toThrow(/값이 필요/);
  });
});

describe('sanitizeVersionDirName', () => {
  it('버전 문자열을 안전한 디렉토리명으로 변환한다', () => {
    expect(sanitizeVersionDirName('2026-08-24.1')).toBe('v-2026-08-24.1');
    expect(sanitizeVersionDirName('v5.0.0-ready-2026-contribution')).toBe('v-v5.0.0-ready-2026-contribution');
    expect(sanitizeVersionDirName('한글/../탈출')).toBe('v--..-');
  });
});

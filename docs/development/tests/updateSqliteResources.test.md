# `updateSqliteResources.test.ts`

## 1. 이 테스트가 검증하는 것

호환 소프트웨어 목록은 패키지 업그레이드로 배포합니다. `update` 와 `--rollback` 은 이 목록을 바꾸지 않습니다. CLI 의 제한과 패키지에 남아 있는 SQLite 모듈의 동작을 구분해 검증합니다.

## 2. 파일 구조와 헬퍼

각 케이스는 별도 임시 디렉터리에 반입 자료와 `EGOV_MCP_DATA_DIR` 을 준비합니다. `importOverlay` 는 SQLite 모듈을 직접 호출하고 `currentProducts` 는 실제 검색 경로의 DB 를 읽기 전용으로 조회합니다. 실행 후 환경 변수를 복원하고 임시 디렉터리를 지웁니다.

## 3. 케이스 상세

| 상황 | 기대 결과 |
|---|---|
| 호환 소프트웨어 JSON 반입 | CLI 는 상태와 DB 사본을 만들지 않습니다. 모듈로 직접 반입하면 사본에서 반입한 제품 1건만 검색되고 원본 JSON 이 보관됩니다. |
| 패키지 교체로 사본의 기준 시각이 달라짐 | 동봉 DB 로 돌아갑니다. 반입 디렉터리를 지운 뒤에도 모듈이 보관한 원본으로 사본을 다시 구성할 수 있습니다. |
| 롤백 요청과 마지막 적용분 제거 | CLI 롤백은 적용본을 유지합니다. 별도로 마지막 적용분이 없는 상태에서 모듈이 재구성하면 사본이 사라지고 원래 동봉 목록을 조회할 수 있습니다. |

## 4. 실행 방법

```bash
npx vitest run tests/integration/updateSqliteResources.test.ts
```

## 5. 의존성과 전제 조건

`knowledge-base/egovframe.db` 와 `knowledge-base/state.json` 은 저장소에 동봉된 파일을 그대로 사용합니다. 네트워크, `build/`, 임베딩 모델은 필요하지 않습니다.

## 6. 흔한 실패와 진단

반입 뒤에도 동봉본이 보이면 임시 사본의 `base.json` 과 동봉 `state.json` 의 기준 시각을 비교합니다. 재구성 뒤 반입 제품이 없으면 임시 적용 디렉터리의 `compatibility-software.json` 을 확인합니다. 동봉 파일을 덮어쓰거나 CLI 의 갱신 제한을 해제할 필요는 없습니다.

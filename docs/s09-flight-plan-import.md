# S09 경로 자료 가져오기

[비행계획 편집기](http://localhost:5173/?mode=editor)의 **경로 자료 가져오기**에서 KML과 NAV LOG를 한 파일씩 선택한다. 한쪽 자료만 있어도 초안을 만들 수 있다. 파일은 브라우저에서 읽는다.

## 사용 예

1. **가상 예제 다운로드**에서 [KML](../public/samples/import-demo.kml)과 [NAV LOG JSON](../public/samples/import-demo-navlog.json)을 받아 각각 연다.
2. **NAV LOG 지점 연결**에서 `중앙 CP`에 KML의 `가상 중앙`을 지정한다. 미리보기 표에서 지점 4개, 구간 2개와 첫 구간의 중간 좌표를 확인한다. KML에는 도착점이 먼저 표시되어 있지만 첫 재생 구간은 출발점에서 시작한다.
3. **편집기에 적용**하면 지점·구간·가져오기 출처가 교체된다. 현재 계획 이름, 기종, 이착륙 헤딩 등 재생 설정은 유지된다. **가져오기 취소**로 원래 초안을 계속 편집할 수 있다.
4. 새 계획에서 시작했다면 계획 이름과 기종을 입력한다. 지점 연결과 고도를 확인하고 **계획 검증**을 누른다. **JSON 저장**은 수정값과 원본 필드를 함께 저장한다. **검증 후 재생**은 기존 발표 화면을 연다.

## 입력 형식과 원본 보존

| 자료 | 가져오는 데이터 | 해석 규칙 |
| --- | --- | --- |
| UTF-8 KML 2.2 | Document·Folder의 이름 경로, Placemark 이름·설명, Point와 LineString의 좌표 배열, altitudeMode | 튜플은 경도, 위도, 선택 고도(m) 순서다. 생략한 고도와 모드는 원본에 null로 남긴다. KML 높이는 도형 표시값으로 보관한다. [Google KML Reference](https://developers.google.com/kml/documentation/kmlreference) |
| 정형 NAV LOG JSON | 최상위 `format: "navlog-v1"`과 `legs` 배열 | 배열 순서가 구간 순서다. 행의 필드와 단위는 아래 표를 따른다. |
| 참고 형식 HTML·HTM | `const DATA = {…};`의 JSON 리터럴 안에 있는 `legs[].sub[]` | 세부 구간을 순서대로 펼친다. 전체 거리와 상위 구간의 거리·시간은 별도 원본 행에 남긴다. 스크립트 실행, DOM 삽입, 링크 요청 없이 텍스트만 읽는다. |
| 기존 FlightPlan JSON | 기존 스키마 버전 1 | 편집기 상단 **JSON 불러오기**에서 연다. `importRecords`가 없는 이전 계획도 읽을 수 있다. |

### navlog-v1 구간 필드

| 필드 | 사용 방법 |
| --- | --- |
| `from`, `to` | 출발·도착 지점 명칭. 고유하게 일치하는 KML Point 이름을 연결한다. |
| `name`, `source`, `notes` | 선택 문자열. 구간 메모에 원본 행 위치와 함께 표시한다. |
| `distanceNm`, `durationMin`, `groundSpeedKt` | 각각 NM, 분, kt 단위의 JSON 숫자. 거리 누락을 유지하며, 재생 검증에는 시간 또는 속도가 필요하다. |
| `startAltitude`, `endAltitude` | 구간 양 끝의 계획 고도. 값이 없으면 입력을 요청한다. |
| `altitudeUnit`, `altitudeReference` | 각각 ft·m, AMSL·AGL·ELLIPSOID. 생략하면 해당 항목에 프로젝트 기본값 ft·AMSL을 적용하고 미리보기에 표시한다. 지원하지 않는 값은 오류다. |

KML 지점명과 원래의 NAV LOG 명칭을 함께 보존한다. 자동 연결은 양 끝점이 확정된 구간에서만 선택한 LineString의 좌표 순서를 사용한다. 두 끝점의 좌표가 경로선에서 각각 한 번씩 같은 진행 순서로 나타나야 중간 좌표가 경유점이 된다. 이름·좌표 중복, 역방향 또는 불일치에는 확인 메시지를 표시한다. 지점 연결 목록에서 후보를 직접 고르거나 편집기에서 각 구간의 지점·경유 순서를 수정할 수 있다. 경로선이 여러 개면 사용자가 하나를 선택한다. Point만 있는 KML에서 재생 순서는 직접 지정한다.

새 선택 필드 `FlightPlan.importRecords`는 파일명, 원본 위치, 필드값을 보존한다. 예를 들어 계획 시간을 0.5분에서 0.75분으로 수정하면 구간에는 0.75분이, 원본 필드에는 0.5분이 남는다. 원본 필드는 계획 검증과 타임라인 산출의 입력값으로 쓰지 않는다. 참고 파일 전체와 외부 리소스는 저장 대상에서 제외한다. JSON으로 내보낼 때는 파일명과 원본 지점 정보도 함께 내보낸다.

## 로컬 참고 자료 조사

| 자료 | 확인한 구조와 한계 |
| --- | --- |
| `reference/index.html` | 상위 14구간, 세부 33구간, 고유 세부 지점명 31개. `cps` 15개, `vias` 13개이며 세부 지점명 3개는 두 목록에 없다. `gs` 누락이 1건 있다. |
| 원본 수치 | 전체·상위 구간 거리 합계 81.90 NM, 세부 구간 합계 81.83 NM. 계획 시간 합계는 양쪽 모두 64.13분이다. 세부 구간의 `alt0/alt1`에는 수치만 있어 이 자료에 대해 사용자가 지정한 AMSL-ft 기준을 사용한다. |
| 좌표와 배경 | SVG 공간은 2270×1350, `reference/map.jpg`는 1816×1080 픽셀이다. 비행경로 지점의 경위도 자료는 이 두 파일에서 얻을 수 없다. `air[].llp`는 공역 도형용이다. 이번 로컬 reference 폴더에는 KML이 없다. |

실제 참고 HTML을 변환 모듈에 입력해 원본 48행(전체 1, 상위 14, 세부 33)을 추출했다. 이 점검에서는 지점 좌표를 채우거나 실제 지역 계획을 재생하지 않았다.

## 검증

- Vitest 116개 통과. 기존 85개와 S09 31개로 구성한다. 한글·중첩 도형, 좌표 순서, 누락·중복·오류, HTML 데이터 추출, 수동 연결, 편집 후 원본 보존, 헤딩과 재생 엔진 연동을 포함한다.
- ESLint, TypeScript `--noEmit`, 프로덕션 빌드를 통과했다. 기존 Cesium 청크 크기 경고가 남는다. XML 파서는 KML을 열 때 로드한다.
- Chrome 158, 프로덕션 미리보기 1920×1080에서 별도 가상 자료를 사용했다. 취소와 잘못된 파일 이후 기존 계획 JSON의 전체 내용이 같았다. 스크립트와 외부 이미지가 포함된 가상 HTML에서 제목 변경과 이미지 요청이 없었다.
- KML·NAV LOG 수동 연결 후 4지점·2구간을 적용하고 시간을 수정했다. 저장 후 다시 연 JSON의 전체 내용이 같았다. 81초 계획을 10배속 발표 모드로 재생해 중간 체크포인트와 도착 완료를 확인했다. 지상 연출의 출발 359°, 도착 270°와 페이지 실행 오류 0건을 확인했다.
- 미리보기를 실행한 뒤 `node scripts/test-flight-plan-import.mjs http://localhost:4173`로 재현한다. 화면은 로컬 `test-results/s09-4173-preview.png`와 `test-results/s09-4173-playback.png`에 생성한다.

## 구현 위치

| 경로 | 역할 |
| --- | --- |
| `src/import/kml.ts`, `navLog.ts`, `routeDraft.ts` | 파일 파싱, 원본 기록, 지점 매칭과 초안 생성 |
| `src/editor/draftModel.ts`, `draft.ts` | 공용 초안 구조·생성 함수, 기존 편집 검증 |
| `src/editor/ImportPanel.tsx`, `EditorApp.tsx`, `src/styles.css` | 파일 선택, 미리보기, 수동 연결, 적용·취소, 원본 필드 표시 |
| `src/domain/flightPlan.ts`, `flightPlanValidation.ts` | 원본 행의 선택적 저장과 검증 |
| `public/samples/import-demo.kml`, `import-demo-navlog.json` | 브라우저와 단위 테스트가 공유하는 가상 자료 |
| `tests/flight-plan-import.test.ts`, `scripts/test-flight-plan-import.mjs` | 단위·Chrome 검증 |
| `package.json`, `package-lock.json` | 같은 XML 파서를 브라우저와 단위 테스트에 사용 |
| `README.md`, `docs/s09-flight-plan-import.md` | 사용 방법, 형식, 검증 기록 |

## 한계와 후속 로드맵

파일당 2 MiB, KML 좌표 1,000개, NAV LOG 500구간까지 지원한다. ZIP 처리는 현재 Cesium의 간접 의존성이다. KMZ의 압축 해제, 내부 KML 선택 및 리소스 처리는 이번 가져오기 범위에서 제외했다. Google Earth에서 KML로 내보내면 된다. NetworkLink, Polygon, gx:Track, 일반 HTML 표, 임의 JavaScript 객체, CSV·XLSX는 입력 형식으로 지원하지 않는다. 교육 발표용 계획의 형식과 재생 가능성을 검증한다.

후속 로드맵에는 전체 경로 미니맵, 구간별 계획 정보, 재생 시각·속도 표시, R22 조종석 창틀 개선, 초기 지도 타일 로딩 개선, VWorld 실제 지도 품질 비교, 장시간 재생 및 발표 환경 검증을 유지한다. VWorld는 인증키 발급 후 실데이터 확인이 필요하다.

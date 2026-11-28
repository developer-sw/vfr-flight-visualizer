# VFR Flight Visualizer

대학 수업의 VFR 비행계획 발표를 위한 3D 시각화 프로젝트입니다. KML과 NAV LOG로 계획을 작성하고, 체크포인트와 이착륙 연출을 조종사 시점에서 재생할 수 있습니다.

최종 지도 엔진은 **CesiumJS**입니다. Cesium ion 항공영상, World Terrain, OSM Buildings를 사용합니다. 항공영상의 해상도, 지형 고도의 정확도, 건물의 위치·높이·표시 범위는 원본 지도 데이터에 따라 달라집니다. 교육·발표용으로 제공하며 실제 항법이나 비행 안전 판단에 사용할 수 없습니다.

## Windows에서 실행

처음 사용하는 경우 Node.js 22.12 이상을 설치하고 프로젝트 폴더의 **Start-Visualizer.cmd**를 두 번 클릭하세요. 설치된 의존성이 없으면 내려받고, 최초 실행 시 인증키 파일을 편집할 수 있습니다. 키 설정 후 다시 실행하면 빌드한 프로그램의 편집기가 열립니다. [사용자 전달 안내 및 S11 검증](docs/s11-final-stabilization.md)

Node.js 22.12 이상과 npm이 필요합니다. 개발 환경은 Node.js 24.18.0 및 npm 11.16.0입니다.

```powershell
npm.cmd ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm.cmd run dev
```

기본 주소를 열면 비행계획 편집기가 표시됩니다. 계획 작성 또는 파일 가져오기 후 **검증 후 재생**으로 조종석 화면을 엽니다. [개발 환경 편집기](http://localhost:5173/) · [프로덕션 미리보기 편집기](http://localhost:4173/)

실제 지도 데이터를 보려면 [Cesium ion에서 애플리케이션용 토큰](https://ion.cesium.com/tokens)을 만들고 `.env.local`의 `VITE_CESIUM_ION_TOKEN`에 설정한 후 서버를 다시 시작합니다. 이미 `.env.local`이 있으면 해당 파일을 사용합니다.

- 브라우저용 토큰은 `assets:read` 권한을 사용합니다. 자산을 제한할 때는 World Terrain (1), Aerial (2), OSM Buildings (96188)를 허용합니다.
- URL을 제한한 토큰에는 실제 실행 주소를 등록합니다. 개발 주소는 `http://localhost:5173/`이고 프로덕션 미리보기 주소는 `http://localhost:4173/`입니다.
- Vite가 토큰을 브라우저 번들에 포함하므로 다른 권한의 비밀 자격증명은 설정하지 않습니다. 토큰 변경 후 프로덕션 빌드도 다시 생성합니다. [Cesium ion 토큰 설정 가이드](https://cesium.com/learn/ion/cesium-ion-access-tokens/)

## 지도 연결 진단

편집기의 **지도 연결 진단** 링크로 진단 화면을 엽니다. 토큰을 비워 두면 지도 격자와 지점 전환을 확인할 수 있습니다. [개발 환경 진단](http://localhost:5173/?mode=map) · [프로덕션 미리보기 진단](http://localhost:4173/?mode=map)

1. 태안비행장 또는 금산 부리초를 선택합니다.
2. Cesium ion 연결이 설정되면 각 위치에서 지상 2.5 m 또는 저고도 152.4 m AGL을 선택합니다. 지형에서 조회한 타원체 기준 높이에 지표면 기준 높이를 더하고, 방위·피치·롤을 각각 0°로 맞춥니다. 같은 위치에서 높이를 바꾸면 카메라가 이동합니다.
3. 타일 대기 수와 레이어 오류 상태를 확인합니다. 레이어의 ‘연결됨’은 공급자 초기화 상태입니다. 타일이 화면에 표시되는지는 지형과 영상이 로딩된 뒤 확인합니다.

기본 영상은 Cesium ion `AERIAL`입니다. [시험 좌표와 검증 기준](docs/s01-map-providers.md)

## 1인칭 자동 재생

S04 [1인칭 자동 재생](http://localhost:5173/?mode=pilot)은 Cesium에서 가상 도심 AMSL 계획과 해상 AGL 계획을 재생합니다. 마우스로 지도를 드래그해 시선을 바꾸고 ‘정면 복귀’로 돌아갑니다. [고도 모델과 실측 결과](docs/s04-pilot-camera.md)

S05의 지상 시점은 **발표용 지상 연출**에서 ‘이륙 연출’과 ‘착륙 연출’을 켜면 표시됩니다. 각 연출의 길이와 지상 카메라 높이를 설정할 수 있습니다. [사용 방법과 검증 기록](docs/s05-takeoff-landing.md)

S06은 **지도 지점** 선택과 **이전·다음 지점** 이동을 제공합니다. **도심 육상 · AMSL**에서 체크포인트와 육상 출발·도착 화면을 확인할 수 있습니다. [표시 규칙과 실측 기록](docs/s06-checkpoints.md)

S07 [비행계획 편집](http://localhost:5173/?mode=editor)에서 새 계획을 만들거나 샘플·JSON을 열 수 있습니다. **검증 후 재생**으로 현재 탭에 적용하고, 다시 사용할 계획은 **JSON 저장**으로 보관합니다. [입력 방법과 검증 기록](docs/s07-flight-plan-editor.md)

S08 [1인칭 재생](http://localhost:5173/?mode=pilot)에서 기본 창틀과 타임라인을 사용하고, **발표 모드**로 화면을 간소화할 수 있습니다. 계획·이착륙 설정과 지도 진단은 헤더에서 엽니다. [발표 조작과 검증 기록](docs/s08-presentation-ui.md)

**조종석 창틀** 버튼으로 R22 Beta II 우측 좌석을 참고한 창틀과 계기판을 표시하거나 숨길 수 있습니다. 재생 바는 화면 하단 중앙에 있으며 계획 고도와 속도는 기존 화면 정보에서 확인합니다. [R22 원근 및 화면 정렬 검증](docs/s12-3-r22-cockpit-alignment.md)

**계획 편집 → 이착륙 시점 방향**에서 이륙·착륙 헤딩을 각각 자동 또는 직접 설정할 수 있습니다. 직접 지정한 진북 기준 헤딩은 JSON에 저장됩니다.

## KML 및 NAV LOG 가져오기

[비행계획 편집기](http://localhost:5173/?mode=editor)의 **경로 자료 가져오기**에서 KML과 정형 NAV LOG JSON 또는 참고 DATA HTML을 선택합니다. 지점명·좌표·고도·구간 순서를 확인하고 이름이 다른 지점을 연결한 뒤 **편집기에 적용**을 누르세요. 빠진 값은 편집기에서 채울 수 있습니다. 저장한 계획 JSON에는 원본 필드와 편집값이 함께 남습니다. [가상 예제와 지원 형식](docs/s09-flight-plan-import.md)

## 통합 발표 재생

S10 재생 화면에서 전체 경로 미니맵, 현재·다음 지점, 계획 속도와 남은 계획 시간을 확인할 수 있습니다. 계획을 적용하면 초기 카메라 시점의 지도 상태를 표시합니다. 영상·지형·건물을 확인하고 재생하며, 연결 실패 시 화면에서 지도를 다시 연결할 수 있습니다. [통합 흐름과 검증 기록](docs/s10-flight-integration.md)

## 남은 개발 단계

S13에서 조종사 화면의 **설정 → 그래픽 품질**에 성능 우선·균형·품질 우선을 추가했습니다. 기본값은 균형이며, 실제 렌더링 해상도와 건물 타일 메모리는 **진단**에서 확인할 수 있습니다. [지도 품질과 재생 검증](docs/s13-rendering-optimization.md)

| 단계 | 범위 |
| --- | --- |
| S14 | KML·NAV LOG에서 확인한 3개 지점과 33구간을 편집기에 적용. 사용자 경로 전체 재생은 나머지 방문 좌표 확인 후 진행. [자료 대조 및 검증 기록](docs/s14-user-flight-plan.md) |
| S14-R | 브라우저 창 크기에 맞춘 조종석·편집기 배치와 Chrome 배율별 검증. [화면 비교 및 측정 기록](docs/s14-responsive-layout.md) |
| S14-P | FHD 10분 재생에서 Chrome 창의 노출·GPU 사용과 1 FPS 구간을 대조했다. 타일 오류 뒤의 자동 복구와 도착 화면의 수동 재연결을 검증했다. [장시간 성능, 남은 제약과 재현 절차](docs/s14-playback-stability.md) |
| S15-1 | [릴리스 후보 검증 결과와 발표 환경](docs/s15-release-validation.md) |
| S15 후속 | GitHub 반영 및 사용자 전달 환경 구축 |

발표 환경의 지도 설정에는 Cesium ion 토큰을 사용합니다. VWorld 실지도 연결, 공급자 비교, 재생 엔진 연동은 이번 프로젝트 범위에서 제외했습니다. 향후 확장 검토를 위해 `feature/vworld-renderer` 브랜치와 기존 개발 기록을 보존합니다. [S01-3 기술 검증 기록](docs/s01-3-vworld-validation.md)

발표할 때는 재생할 Chrome 창을 클릭해 전경에 둡니다. 다른 탭으로 이동하거나 창을 최소화해 재생이 멈추면 돌아와 **재개**를 누르세요. 단회 또는 소수 반복 재생을 검증했습니다. 여러 차례 시연한 뒤 새 탭에서 다시 시작할 때는 먼저 계획을 JSON으로 저장하세요. [편집기 미리보기](http://localhost:4173/) · [조종석 미리보기](http://localhost:4173/?mode=pilot)

## 빌드 및 테스트

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
npm.cmd run preview
```

- React/React DOM 19.3.1, TypeScript 6.0.3, Vite 8.4.0, CesiumJS 1.147.0, Vitest 5.1.2, ESLint 10.15.0을 사용합니다. 정확한 설치 버전은 `package-lock.json`에서 관리합니다.
- Vite가 Cesium의 `Assets`, `ThirdParty`, `Widgets`, `Workers`를 `dist/cesium` 아래에 복사합니다. 개발 서버와 프로덕션 미리보기에서 각 디렉터리의 대표 리소스가 올바른 MIME 타입과 함께 HTTP 200으로 제공되는 것을 확인했습니다.
- 개발 서버와 프로덕션 미리보기 모두 내장 브라우저에서 WebGL 장면, 두 지점 전환, 토큰 누락 상태를 확인했습니다. 1920×1080 뷰포트에서 레이아웃 잘림이 없었으며, 격자 화면의 FPS 표시값은 약 60이었습니다.
- 프로젝트 토큰으로 실제 위성영상, World Terrain, OSM Buildings를 검증했습니다. Intel Arc 140T를 사용한 Chrome의 FHD 전체화면에서 정지 약 60 FPS, 지점 내 고도 전환 약 57~60 FPS를 측정했습니다. 세부 조건과 타일 대기 상태는 [S01-2 실증 검증](docs/s01-2-live-validation.md)에 기록했습니다.

## 소스 구조

렌더러 공통 비행계획 스키마와 JSON 입출력은 [S02 데이터 모델](docs/s02-flight-plan-data.md)에 정리했습니다. [테스트 전용 가상 계획](public/samples/synthetic-flight-plan.json)으로 검증할 수 있습니다.

공통 재생 엔진의 시간 단위, 상태 전환, 체크포인트 이동 및 S04 연결 예제는 [S03 재생 엔진](docs/s03-playback.md)에 정리했습니다.

| 경로 | 내용 |
| --- | --- |
| `src/App.tsx` | 테스트 지점 선택, 카메라 높이 입력, 상태 및 FPS 표시 |
| `src/rendering/CesiumViewer.ts` | Viewer 수명 주기, 지도 레이어, 카메라 전환 |
| `src/rendering/ImageryProvider.ts` | 교체 가능한 기본 위성영상 공급자 |
| `src/rendering/TerrainService.ts` | 지표면 타원체 높이 조회 및 검증 |
| `src/rendering/testViews.ts` | 사용자 제공 시험 좌표 및 비교 높이 |
| `tests/` | 렌더링 제어와 지형 높이 조회 테스트 |

로컬 참고 파일 `reference/index.html`과 `reference/map.jpg`는 Git에서 제외합니다. 시험 좌표는 렌더링 비교용으로 사용합니다.

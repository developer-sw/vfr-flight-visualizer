# VFR Flight Visualizer

헬리콥터 VFR(시계비행) 계획을 실제 3D 지형 위에서 조종석 시점으로 자동 재생하는 웹 서비스입니다. 별도의 기체 조작 없이 계획된 비행 경로와 고도에 따라 주요 체크포인트 및 주변 지형을 시각적으로 확인할 수 있습니다.

한서대학교 헬리콥터조종학과에 재학 중인 지인의 비행계획 발표를 지원하기 위해 개발하였으며, 실제 사용자 요구사항을 반영하여 웹 서비스로 배포·전달하였습니다.

**[운영 서비스 열기](https://vfr-flight-visualizer.vercel.app/)** · [가상 경로로 조종석 체험](https://vfr-flight-visualizer.vercel.app/?mode=pilot)

인터넷 연결과 WebGL 2를 지원하는 브라우저가 필요합니다. 설치나 로그인 없이 사용할 수 있습니다.

![가상 도심 경로의 조종석에서 호숫가 건물, 다음 체크포인트, 전체 경로와 재생 시각을 함께 보는 화면](docs/images/cockpit-flight.jpg)

공개 가상 계획의 첫 구간, 계획 시각 28.1초에서 일시정지한 운영 화면입니다. 지도 렌더링은 Cesium ion, Bing Imagery, Cesium World Terrain, Cesium OSM Buildings를 사용합니다. 이 화면의 데이터 출처는 © 2026 Microsoft Corporation, © Mapbox, © Maxar, © CNES (2026) Distribution Airbus DS, Earthstar Geographics SIO, © OpenStreetMap contributors, U.S. Geological Survey, © CGIAR-CSI, Copernicus / European Union (EU-DEM), Land Information New Zealand, data.gov.uk, Geoscience Australia입니다. [데이터 출처 표시 기준](https://cesium.com/learn/ion/content-usage-and-attribution-guide/)

## 발표할 계획 준비하기

1. 운영 사이트의 **비행계획 편집**에서 새 계획을 입력하거나 **JSON 불러오기**로 저장해 둔 계획을 엽니다. 처음에는 **샘플 불러오기**로 시작할 수 있습니다.
2. Google Earth 자료가 있다면 **경로 자료 가져오기**에서 KML과 정형 NAV LOG를 엽니다. 미리보기에서 서로 다른 지점 이름을 연결하고, 지점 순서·좌표·구간 고도와 단위·소요시간을 확인한 뒤 편집기에 적용합니다.
3. **계획 검증**에서 누락값을 확인합니다. 이착륙 연출을 사용할 경우 출발·도착 헤딩, 지상 카메라 높이, 연출 시간을 정합니다.
4. **JSON 저장**으로 보관본을 다운로드하고 **검증 후 재생**으로 조종석을 엽니다. 적용한 계획은 현재 탭의 세션 저장소에서 복원됩니다. 편집 중인 초안은 자동 저장되지 않으므로 새로고침하거나 탭을 닫기 전에 저장하세요.
5. 지도가 준비되면 **재생**을 누릅니다. 미니맵·지점 표식과 함께 경로를 따라가며 일시정지, 배속, 타임라인, 이전·다음 지점 이동을 사용할 수 있습니다. **발표 모드 → 전체화면**으로 화면을 정리합니다.

![공개 가상 계획을 불러온 편집기에서 경로 자료, 이착륙 헤딩, 지상 연출 시간을 설정하는 화면](docs/images/plan-editor.jpg)

[지원하는 KML·NAV LOG 형식과 예제](docs/s09-flight-plan-import.md) · [발표 조작과 단축키](docs/s08-presentation-ui.md) · [지도 연결 진단](https://vfr-flight-visualizer.vercel.app/?mode=map)

## 시스템 구조

```mermaid
flowchart TD
  K["KML · NAV LOG 미리보기와 지점 연결"] --> E["계획 편집기"]
  J["FlightPlan JSON"] <--> E
  E --> P["스키마·구간 검증 후 현재 탭에 계획 적용"]
  P --> S["경로 보간 · 재생 시계 → PlaybackSnapshot"]
  S --> H["고도 변환 · 이착륙 카메라"]
  G["EGM96 · 지형 높이"] --> H
  H --> C["CesiumJS 3D 장면"]
  S --> U["체크포인트 · 미니맵 · 타임라인"]
  C --> D["조종석 화면"]
  U --> D
```

파일 해석과 계획 검증은 브라우저에서 수행합니다. Vercel은 정적 앱을 제공하고 Cesium ion은 카메라 주변의 영상·지형·건물 데이터를 스트리밍합니다.

| 분야 | 기술과 역할 |
| --- | --- |
| Frontend | React 19.3.1, TypeScript 6.0.3, Vite 8.4.0. 계획 편집기와 재생 화면을 분리하고, R22 Beta II 우측 좌석을 참고한 SVG 창틀을 3D 장면 위에 합성합니다. |
| 3D 지도 | CesiumJS 1.147.0, Cesium ion Aerial, World Terrain, OSM Buildings. 지도 품질을 성능 우선·균형·품질 우선으로 선택합니다. |
| 비행계획·공간 계산 | TypeScript 도메인 모델, XML 파서, 대권호 경로 보간, EGM96 15분각 격자. 계획의 원본 값과 카메라에 적용하는 높이를 구분합니다. |
| 검증 | Vitest 5.1.2, ESLint 10.15.0, TypeScript, Playwright Core와 실제 Chrome. 순수 계산부터 파일 왕복, 지도 장애 복구까지 검사합니다. |
| 배포 | GitHub의 비공개 저장소와 Vercel Production. `main`의 검증 커밋에서 빌드하고 기존 HTTPS 주소로 제공합니다. |

## 구현에서 해결한 문제

- **같은 지점이 자료마다 다르게 기록됩니다.** KML의 표시 순서와 경로선 좌표 순서를 따로 읽고, NAV LOG 구간을 연결할 수 없으면 후보를 편집기에 남깁니다. 원본 명칭·단위·수치를 보존해 수정한 계획과 대조할 수 있습니다.
- **계획 고도만으로 지상 여부를 알 수 없습니다.** AMSL은 EGM96으로, AGL은 해당 위치의 지형으로 타원체 높이에 맞춥니다. 원본 구간의 상승·하강 방향과 끝점의 지표면 차이를 함께 확인해 중복 이착륙 연출을 피합니다. 근거가 되는 높이와 사유는 진단 메뉴에서 확인합니다.
- **재생 바를 옮겨도 카메라와 지점 표식이 같은 순간을 가리켜야 합니다.** 구간별 시간을 누적해 하나의 타임라인을 만들고, 같은 스냅샷으로 카메라·체크포인트·미니맵을 갱신합니다. 이착륙 연출에는 별도의 시계를 사용해 원본 계획 시간을 보존합니다.
- **공급자 연결과 화면 준비는 다른 시점에 끝납니다.** 타일 대기열과 함께 현재 시야의 영상, 카메라 위치의 지형, 건물 표시를 관측합니다. 연결 실패는 복구 UI로 처리하고 내부 처리 안내는 진단 메뉴에 둡니다. [설계 결정과 검증 기록](docs/release-1.0.md)

## 검증 결과

Vitest **151/151**, ESLint, TypeScript 검사, 프로덕션 빌드를 통과했습니다. 운영 사이트에서 실제 사용자 계획을 **1배속으로 64분 7.8초** 연속 재생했습니다. 헤드리스 Chrome에서 탐색 없이 15개 지점을 순서대로 통과했고, 5초 착륙 연출 후 도착 지상을 유지했습니다. 내부 안내 노출과 페이지 예외는 0건이었습니다. 별도의 일반 Chrome 시험에서는 1배속으로 시작해 60배속으로 전환하여 완주했고 일반·발표·전체화면을 확인했습니다. [최종 시험 조건과 결과](docs/release-1.0.md)

별도의 FHD 균형 품질 시험에서는 Intel Arc 140T, Chrome 전경 10분 동안 평균 64.09 FPS, 최장 프레임 70.2ms를 기록했습니다. 초기 지도 준비를 제외한 가상 경로 측정값입니다. [성능 측정 원본과 조건](docs/s15-release-validation.md)

## 로컬 개발

Node.js **22.12 이상**과 npm이 필요합니다. 릴리스 검증 환경은 Node.js 24.18.0, npm 11.16.0입니다. 비공개 저장소에 접근할 수 있는 계정으로 복제합니다.

```powershell
git clone https://github.com/developer-sw/vfr-flight-visualizer.git
cd vfr-flight-visualizer
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

`.env.local`의 `VITE_CESIUM_ION_TOKEN`에 **로컬용** 브라우저 토큰을 입력한 뒤 실행합니다. 허용 자산은 1·2·96188, 권한은 `assets:read`, 로컬 허용 주소는 `http://localhost:5173/`와 `http://localhost:4173/`입니다. [토큰 및 운영 관리](docs/release-operations.md)

```sh
npm run dev        # 개발 서버 · localhost:5173
npm test           # Vitest
npm run lint       # ESLint
npm run build      # tsc --noEmit 및 Vite 프로덕션 빌드
npm run preview    # 빌드 미리보기 · localhost:4173
```

Windows에서는 [Start-Visualizer.cmd](Start-Visualizer.cmd)를 두 번 클릭해 의존성 설치, 빌드, 편집기 열기를 실행할 수 있습니다. 최초 키 입력 후 파일을 저장하고 실행기를 다시 여세요.

## 사용 범위와 운영 조건

교육·발표용 시각화 서비스입니다. 실제 항법, 비행훈련 인증, 장애물 회피 및 항공 안전 판단에는 사용할 수 없습니다. 원본 영상 해상도, 지형·건물 정확도와 제공 범위, 네트워크, 브라우저와 GPU에 따라 화면이 달라집니다. 운영은 Cesium ion과 Vercel의 이용 조건·사용량 한도·서비스 가용성에 의존합니다. [운영 및 장애 대응](docs/release-operations.md) · [단계별 개발 기록](docs/)

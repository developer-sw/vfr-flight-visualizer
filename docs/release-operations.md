# 운영 및 유지보수

운영 편집기와 조종석은 같은 정적 배포에서 제공한다. 기본 주소에서 로그인 없이 편집기가 열리고 **가상 샘플 재생**으로 실지도 연결을 확인할 수 있다. [운영 서비스](https://vfr-flight-visualizer.vercel.app/)

## 빌드와 배포

| 설정 | 운영 기준 |
| --- | --- |
| 저장소 / 배포 브랜치 | 비공개 `developer-sw/vfr-flight-visualizer` / `main` |
| 프로젝트 | 기존 Vercel 프로젝트 `vfr-flight-visualizer`, 루트 `.`, 프레임워크 Vite |
| 설치 / 빌드 / 출력 | `npm ci` / `npm run build` / `dist` |
| 런타임 | 프로젝트 요구 Node.js ≥22.12. 로컬 릴리스 검사 24.18.0. 최초 운영 배포 상세의 Node.js 계열은 26.x였다. |
| 브라우저 환경변수 | `VITE_CESIUM_ION_TOKEN`을 Vercel **Production**에 설정 |
| 정적 자료 | `cesium/{Assets,ThirdParty,Widgets,Workers}`, `egm96_15.gtx`, 공개 샘플 |

릴리스 점검에서 Vercel 관리 화면의 변수 이름과 Production 적용 환경을 확인했다. 빌드 설정의 상세값은 최초 배포 기록과 현재 `package.json`·`vite.config.ts`에 근거한다. 기존 프로젝트에서 검증한 커밋을 `main`에 반영하면 Git 연동이 빌드를 시작한다. 배포의 소스 SHA와 Production 별칭을 확인한 뒤, 새 브라우저 세션으로 편집기와 조종석을 연다. 토큰 교체처럼 빌드 입력만 바뀐 경우에도 새 빌드가 필요하다. [최초 설정과 운영 측정 기록](s15-vercel-deployment.md) · [Vercel Git 배포](https://vercel.com/docs/git)

## 토큰·이용량

- 개발과 운영은 각각 별도의 브라우저 토큰을 사용한다. 로컬 주소는 `http://localhost:5173/`, `http://localhost:4173/`이고 운영 허용 주소는 `https://vfr-flight-visualizer.vercel.app/`이다. 제공할 자산은 World Terrain(1), Aerial(2), OSM Buildings(96188)다.
- 릴리스 시 ion 관리 화면에서 운영 토큰 행의 권한이 `assets:read`인 것을 확인했다. 실제 운영 출처에서 세 자산의 endpoint가 모두 HTTP 200이었고 요청의 Referer 출처가 운영 주소였다. 운영 토큰의 허용 목록이 이 운영 URL 하나와 위 세 자산으로만 구성된 것은 계정 소유자가 별도로 확인했다. 토큰 교체 또는 도메인 변경 시 ion의 **Selected URLs / Selected assets**를 직접 대조한다. [Cesium 토큰 관리](https://cesium.com/learn/ion/cesium-ion-access-tokens/)
- Vite는 `VITE_` 값을 빌드 시 클라이언트에 넣는다. 이 용도의 토큰은 방문자의 브라우저가 지도 요청에 사용한다. 관리·쓰기용 API 키는 프런트엔드 변수에 넣지 않는다. 로컬 토큰이 포함된 `dist`를 업로드하지 않고 Vercel에서 빌드한다.
- 발표 전후 ion에서 토큰별 사용량과 계정 할당량을, Vercel에서는 Usage와 배포 상태를 확인한다. 공유 대상이나 이용 목적이 바뀌면 요금제와 공급자별 조건을 다시 확인한다. 데이터 제공 범위·비용·무료 한도는 바뀔 수 있다. [Cesium ion 요금제](https://cesium.com/platform/cesium-ion/pricing/) · [Vercel Hobby](https://vercel.com/docs/plans/hobby)
- 지도 하단의 공급자 표기를 유지한다. 외부 공유용 정적 화면에는 그 시점의 **Data attribution** 세부 내용을 함께 표시한다. README에는 저장소의 공개 가상 계획과 해당 장면의 출처를 사용했다. 프로젝트 소스에 별도 오픈소스 라이선스를 지정하지 않았다. 지형·항공영상·건물·EGM96 자료에는 각 공급자의 조건이 적용된다. [Cesium 출처 가이드](https://cesium.com/learn/ion/content-usage-and-attribution-guide/) · [Bing 콘텐츠 조건](https://cesium.com/legal/terms-for-bing/) · [EGM96 출처 및 배포 근거](s04-pilot-camera.md)

## 장애가 발생했을 때

| 증상 | 확인 및 복구 |
| --- | --- |
| 편집기는 열리지만 지도 연결 실패 | 편집기 하단 **지도 연결 진단**에서 영상·지형·건물을 개별 확인한다. 401/403이면 운영 도메인, Production 변수 적용 빌드, 자산과 URL 제한을 대조한다. 오류를 공유할 때 URL 쿼리와 인증 헤더는 제거한다. |
| 초기 화면이 흐리거나 일부 타일만 로드됨 | 준비 화면에서 현재 시야의 영상과 카메라 위치 지형을 확인한다. 부분 준비 시 시야를 확인한 뒤 계속하거나 **지도 다시 연결**을 선택한다. 실제 서비스 장애·할당량 초과라면 공급자 상태와 사용량을 확인한다. |
| AMSL 계획에서 재생 불가 | 일반 모드의 **진단**에서 EGM96 오류와 타원체 높이를 확인한다. 정적 격자 요청이 복구되면 지도 재연결 후 재생한다. |
| 탭이나 창 복귀 후 멈춤 | 화면 숨김 일시정지 상태에서 **재개**한다. 다른 창에 가려지면 브라우저가 화면 숨김을 보고하지 않아도 렌더링이 느려질 수 있다. 발표 환경에서 재생 창을 전경에 둔다. |
| 계획이 없어졌거나 샘플이 표시됨 | 보관한 FlightPlan JSON을 편집기에서 불러오고 **검증 후 재생**한다. 탭의 세션 저장소는 장기 보관 수단으로 쓰지 않는다. |

문제가 있는 배포를 조사할 때는 정상 동작했던 배포와 현재 배포의 Git SHA·빌드 설정·변수 적용 환경을 함께 비교한다. 재연결 시험은 공개 가상 계획과 시험 탭의 요청 차단 기능으로 수행할 수 있다. [운영 회귀 절차](s15-vercel-deployment.md#운영-url-검증-절차)

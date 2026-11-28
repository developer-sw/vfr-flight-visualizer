# S15-3B Vercel 배포 및 운영 검증

이 문서는 최초 운영 배포 당시의 기록이다. 현재 버전의 배포·토큰·장애 대응 절차와 실제 계획 검증 결과는 [운영 가이드](release-operations.md)와 [릴리스 기록](release-1.0.md)에 정리했다.

## 최초 배포 당시 상태

로컬과 GitHub의 `main`은 S15-1에서 검증한 `eb955d81ac4cb1081d9f7482a89b822c498fa157`이다. GitHub 저장소는 Private이다. 기존 프로젝트가 없음을 확인하고 사용자의 GitHub App 접근 승인 후 Vercel Hobby 작업 공간으로 가져왔다. Vercel에서 해당 커밋의 최초 Production 배포가 Ready 상태임을 확인했다. [Vercel 프로젝트](https://vercel.com/developer-sw/vfr-flight-visualizer)

희망 주소는 사전 확인에서 HTTP 404 `DEPLOYMENT_NOT_FOUND`를 반환했다. 최초 배포 후 같은 주소가 Production 도메인으로 할당됐다. 운영용 토큰을 사용자가 Production 환경변수로 저장한 뒤, 동일한 검증 커밋을 빌드 캐시 없이 다시 배포했다. Vercel에서 새 Production의 Ready 상태, `main`과 소스 커밋, 운영 별칭을 확인했다. 일반 Chrome의 운영 조종석은 현재 영상·지형·건물 표시를 보고했고, Chrome 시크릿 창에서는 로그인 없이 편집기가 열렸다. [Production 주소](https://vfr-flight-visualizer.vercel.app/) · [새 Production 배포 상세](https://vercel.com/developer-sw/vfr-flight-visualizer/BfriYPBuJUzt5paCypEE95gy4EQe)

## 프로젝트 설정

| Vercel 설정 | 값 |
| --- | --- |
| Project Name | `vfr-flight-visualizer` |
| Git Repository | `developer-sw/vfr-flight-visualizer` |
| Production Branch | `main` |
| Root Directory | 저장소 루트 `.` |
| Framework Preset | `Vite` |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Node.js | Vercel 배포 스냅샷 `26.x`, 로컬 격리 확인 `24.18.0`. `package.json` 요구 버전은 `>=22.12.0`. |
| Production 환경변수 | `VITE_CESIUM_ION_TOKEN` |

1. Vercel의 **New Project**에서 연결된 GitHub 계정의 저장소를 검색한다. 접근 허용 화면이 열리면 **Only select repositories**에서 대상 저장소만 선택한다.
2. 같은 프로젝트가 있으면 Git 연결과 Production Branch를 확인한다. 새 프로젝트의 운영 URL을 확보해야 하면 환경변수 없이 먼저 배포할 수 있다. 이 배포에서는 편집기와 정적 리소스를 확인할 수 있고, 지도 재생 검증은 다음 빌드에서 진행한다.
3. **Settings → Domains**에서 Production에 연결된 안정적인 HTTPS 주소를 확인한다. 희망 주소를 쓸 수 없으면 Vercel이 제공하는 프로젝트의 무료 주소를 사용한다. Standard Protection은 생성된 개별 배포 주소와 Preview를 보호하면서 운영 도메인 접속을 허용한다. [Git 배포](https://vercel.com/docs/git) · [Deployment Protection](https://vercel.com/docs/deployment-protection)
4. **Settings → Build and Deployment**에서 설치·빌드·출력 설정과 Node.js를 확인한다. Vercel의 배포 상세 **Runtime Settings**에는 `26.x`가 표시됐다. 빌드 로그에는 `npm ci`와 `tsc --noEmit && vite build`, Vite 8.4.0, 완료 시간이 확인됐다. Node.js의 패치 번호는 로그에 없었다. Vercel이 `engines.node`의 넓은 범위에 따라 최신 지원 버전을 적용하며, 현재 소스는 해당 버전에서 빌드됐다. [지원 Node.js 버전](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

## 운영 지도 인증

운영 도메인 확정 후 사용자 계정의 Cesium ion에서 `vfr-flight-visualizer-production` 토큰을 생성한다. Scope는 `assets:read`만 선택한다. **Selected URLs**에는 확정한 Production HTTPS 주소를 넣고, **Selected assets**에는 World Terrain(1), Bing Maps Aerial(2), OSM Buildings(96188)만 지정한다. 앱은 Cesium 지오코더를 끄고 이 세 공급자를 사용한다.

Cesium ion 대시보드의 일반 액세스 토큰은 자동 만료되지 않는다. 약 한 달을 기본 사용 기간으로 잡고, 사용이 끝나면 토큰을 폐기한다. [Cesium ion 토큰 설정 및 만료 FAQ](https://cesium.com/learn/ion/cesium-ion-access-tokens/)

Vercel **Settings → Environment Variables**에서 사용자 본인이 `VITE_CESIUM_ION_TOKEN` 값을 **Production** 범위에 저장한다. **Deployments**에서 같은 GitHub 커밋으로 새 Production 배포를 실행한다. Vite는 빌드 시 토큰을 브라우저 JS에 포함한다. Chrome Network에서 ion 자산 요청에 실제 운영 출처의 `Referer`가 전달되는지와 응답 상태를 확인한다. 측정 기록에는 호스트, 자산 번호, 상태 코드만 남긴다. [Vercel 환경변수 재적용](https://vercel.com/docs/environment-variables/managing-environment-variables)

개인·비상업 활동은 Vercel Hobby와 Cesium ion Community의 공개 사용 범위에 해당한다. 할당량과 지도 출처 표시는 각 서비스 조건을 따른다. [Vercel Hobby 사용 조건](https://vercel.com/docs/limits/fair-use-guidelines) · [Cesium ion Community](https://cesium.com/platform/cesium-ion/pricing/) · [Cesium ion 이용 조건](https://cesium.com/legal/terms-of-service/) · [Bing Maps 콘텐츠 조건](https://cesium.com/legal/terms-for-bing/)

## 배포 전 확인

검증 커밋의 Git 추적 파일을 격리 디렉터리로 내보내고 `VITE_CESIUM_ION_TOKEN` 및 `VITE_VWORLD_API_KEY` 입력 없이 Node.js 24.18.0에서 `npm ci`와 `npm run build`를 실행했다. 타입 검사와 Vite 빌드가 통과했다. 기존 메인 청크 크기 경고가 남았다.

격리 빌드에는 `dist/index.html`, JS·CSS, `dist/cesium/{Assets,ThirdParty,Widgets,Workers}`, `dist/egm96_15.gtx`와 공개 가상 샘플 5종이 있었다. 출력 파일 352개에서 로컬 환경설정의 인증키 값과 비공개 파일 지문이 검출되지 않았다. CesiumJS 패키지에 포함된 공급자 공개 데모 토큰 문자열은 1개였다. 지도 공급자 연결에는 앱이 설정된 배포용 토큰을 사용하며, 토큰이 없을 때는 로컬 진단용 격자를 표시한다. [CesiumJS 기본 데모 토큰 설명](https://cesium.com/learn/ion/cesium-ion-access-tokens/#how-do-i-fix-warning-this-application-is-using-cesiums-default-ion-access-token)

최초 Production에서 HTML, 메인 JS·CSS, Cesium Assets JSON·WASM·Widgets CSS·Worker JS, EGM96 GTX 및 공개 샘플 5종을 합쳐 13개 리소스의 HTTP 200과 콘텐츠 유형을 확인했다. 고정 정적 리소스 10개의 본문은 Windows와 Linux의 줄바꿈 차이를 제외하면 격리 빌드와 일치했다. EGM96은 4,153,000바이트의 바이너리로 일치했다. 비공개·내부 경로 6개는 HTTP 404였다. 확인한 배포 응답에서 로컬 키는 검출되지 않았다. 인증 전 CDN 요청 표본은 HTML 105ms, 메인 JS 177ms였다.

토큰 적용 후 같은 13개 리소스가 HTTP 200, 내부 경로 6개가 HTTP 404를 반환했다. 고정 정적 파일 본문도 다시 대조했다. 새 메인 JS에는 Cesium 공급자 데모 문자열 외에 운영용 토큰 문자열 1개가 확인됐다. 최초 배포와 새 배포의 응답에 localhost 또는 VWorld 설정값은 검출되지 않았다. 새 배포의 메인 번들은 압축 전 약 4.51MB이고 새 HTTP 표본은 HTML 121ms, 메인 JS 190ms였다.

현재 앱은 가져온 KML·NAV LOG·JSON을 브라우저에서 읽고 적용한 계획을 현재 탭의 세션 저장소에 둔다. 운영 확인에는 공개 가상 자료를 사용하고, 가져오기부터 저장 및 재생까지 HTTP 요청을 확인한다. 지도 렌더링의 외부 요청은 별도로 기록한다.

최초 운영 배포의 편집기를 로그인 정보 없는 격리 Chrome에서 열어 공개 가상 KML 가져오기와 취소를 확인했다. 편집 중 POST 등 데이터 전송 요청 0건, 가상 파일에 넣은 검증 문자열을 전송한 요청 0건, 콘솔·페이지 오류와 VWorld 요청 0건을 관측했다. 최초 브라우저 관측은 첫 응답 65ms, 문서 로드 300ms, JS 로딩 122ms 및 전송 약 1.23MB였다. 토큰 적용 후 지도 재생 성능은 별도 측정한다.

## 토큰 적용 후 운영 실측

Chrome의 실제 네트워크 요청에서 ion 자산 1, 2, 96188의 엔드포인트가 모두 HTTP 200을 반환했다. 세 요청의 `Referer` 출처는 확정한 HTTPS 운영 주소와 같았다. 준비 화면에서 영상·지형·건물 표시 증거를 확인했다. 정상 재생 측정에서 HTTP 4xx·5xx, 요청 실패, 콘솔·페이지 오류, VWorld 요청, WebGL 컨텍스트 손실은 각각 0건이었다. 토큰 적용 후 가상 KML 가져오기에서도 파일 검증 문자열의 외부 전송과 편집 단계의 데이터 전송 요청이 0건이었다.

| 항목 | 운영 실측 |
| --- | ---: |
| 편집기 최초 응답 / 로드 완료 | 64ms / 339ms |
| 메인 JS 로드 / 전송 | 140ms / 1,229,572바이트 |
| 3개 레이어 초기 준비 | 9.50초 |
| FHD 1920×1080, 균형, 1배속, 조종석·미니맵 표시 | 12초 평균 43.8 FPS |
| 최장 프레임 / 100ms 이상 | 33.4ms / 0회 |
| 계획 시간 진행 / 재생 바 중심 오차 | 11.82초 / 0px |

Intel Arc 140T(D3D11)와 전용 Chrome 시험 창을 사용했다. FHD는 CSS와 Canvas 버퍼에서 확인했다. 측정 시작과 종료에 문서가 표시되고 포커스를 가진 것을 확인했다. 로컬 S15-1의 10분 실측과는 측정 길이·환경이 다르다.

## 운영 통합 회귀

공개 가상 KML과 NAV LOG를 불러와 미리보기에서 지점과 구간을 연결했다. 취소·잘못된 입력 뒤 기존 계획 보존, 새 계획, 지점 이동과 삭제, 고도·시간·속도 및 구간 경계 검증, JSON 저장과 복원을 확인했다. 가상 계획은 지점 4개, 구간 2개, 원본 기록 13개였으며 테스트 Chrome에서 페이지 예외가 0건이었다.

같은 운영 주소에서 출발 지상, 지정 헤딩 및 이륙 연출, 체크포인트, 착륙, 도착 지상과 완료를 확인했다. 종점 타임라인은 81초 및 도착 방문과 미니맵이 일치했다. 구간 재생, 시크, 이전·다음 지점, 일시정지·재개, 배속, 창틀·미니맵 전환, 시선 복귀, 지도 출처 및 전체화면을 확인했다. 출발 지도 준비는 14.26초, 도착 준비는 7.25초, 도착 대기열은 0/0이었다. 가상 1280×720·FHD·QHD에서 일반·발표 모드의 헤더, 요약, 다음 지점, 미니맵, 재생 바의 경계를 검사했다.

공개 호숫가 가상 계획을 사용한 별도 단계 추적에서는 **출발 지상 → 이륙 연출 → 계획 경로 → 착륙 연출 → 도착 지상**만 순서대로 관측했고, 완료 시각은 계획의 330초와 일치했다.

통제된 항공영상 503은 지도 준비 실패와 재생 잠금을 표시했다. **지도 다시 연결** 후 13.25초에 세 레이어 준비 상태를 회복했다. 별도로 오프라인 전환을 주입한 도착 화면은 온라인 복귀 30초 뒤에도 부분 준비 상태가 남았다. **처음부터 지도 다시 연결**로 세 레이어를 다시 확보하고 재생을 재개했다. 장애 주입의 HTTP·실패 요청과 콘솔 오류는 정상 운영 측정값에서 제외했다.

통합 스크립트의 별도 5초 샘플에서 1 FPS와 약 1초 프레임 간격을 관측했다. 이 실행에는 Windows 전경 확인이 없고, 사용자 캡처에서 가상 해상도가 실제 창을 넘는 것이 확인됐다. 포커스 상태를 확정할 수 없어 앞의 실제 전경 FHD 측정과 합산하지 않았다.

## 실제 창과 시험 viewport 비교

사용자 캡처의 주소는 운영 HTTPS의 조종석 화면이다. 기존 통합 시험은 정해진 크기의 캡처와 요소 경계 검사를 위해 1920×1080 CSS viewport, DPR 1로 Chrome을 실행한다. Windows 200% 배율에서 Chrome을 최대화해도 일반 페이지의 콘텐츠 공간은 1440×812 CSS 픽셀이다.

같은 운영 URL과 같은 Windows 창에서 viewport 재정의만 적용한 결과 페이지와 Canvas는 1920×1080이 됐지만 창 경계는 그대로였다. 그래서 페이지의 오른쪽과 하단 일부가 실제 창의 표시 범위 밖에 놓였다. 재정의를 해제하니 페이지와 Canvas는 1440×812로 돌아왔다. 네이티브 창에서 80%는 1800×1015, 100%는 1440×812, 125%는 1152×649 CSS 픽셀이었다. 세 배율 모두 우측 메뉴와 하단 재생 바가 표시됐고 재생 바 중심 오차는 0.01px 미만이었다. 외부 모니터 실물은 사용하지 않았다.

사용자가 보는 확인 창에서는 `viewport: null`과 Chrome의 기본 장치 배율을 사용한다. 고정 크기 검사는 별도 측정 세션으로 유지한다. 이번 운영 확인에서는 애플리케이션의 반응형 CSS와 조종석을 그대로 사용했다. [S15-1 localhost 비교](s15-release-validation.md#일반-chrome과-시험용-chrome의-화면-차이)

일반 Chrome에서 재생 중 새 탭을 열었다가 돌아오면 **화면 숨김 · 일시정지**와 **재개**가 표시됐다. 계획 시각은 7.7초에서 유지됐고, 재개 후 15.6초로 진행했다. 별도의 시험 도구 탭 전환은 제한 시간에 도달해 이 동작의 근거로 사용하지 않았다.

## 운영 URL 검증 절차

1. 배포가 Ready 상태인지, GitHub 커밋 및 Production Branch, 빌드 로그의 Node.js 버전과 운영 HTTPS 별칭을 확인한다.
2. 로그인 없는 일반 요청과 Chrome 시크릿 창에서 운영 주소를 연다. HTML에서 실제 JS·CSS를 찾아 HTTP 상태와 MIME을 확인하고, Cesium 4개 디렉터리의 대표 파일, EGM96, 공개 KML·NAV LOG·JSON의 본문이 해당 파일 형식인지 확인한다. 비공개 경로가 공개 응답에 노출되지 않는지도 점검한다.
3. 일반 Chrome에서 공개 가상 KML·NAV LOG를 가져와 필수값 오류와 편집, 이착륙 헤딩, JSON 왕복을 확인한다. 지도 진단에서 3개 레이어 로딩과 출처를 확인하고 출발에서 착륙까지 재생한다. 구간 재생, 점프, 시크, 일시정지·재개, 탭 숨김, 조종석 표시, 발표 및 전체화면도 확인한다. 통제한 지도 오류를 한 번 주입해 재연결 동작을 확인한다.
4. 개발 환경 브라우저의 실제 고정되지 않은 창에서 화면과 확대·축소를 확인한다. FHD와 QHD는 앱이 실제로 사용하는 CSS 크기와 전경 상태를 기록한다. FHD 균형에서 조종석·미니맵을 표시해 초기 로딩, 지도 준비, 대표 구간 FPS, 콘솔·실패 요청·WebGL 컨텍스트 손실을 측정한다. 콘솔 로그와 요청 URL에서 인증 토큰을 보관하거나 출력하지 않는다.

운영 통합 검사는 `node scripts/test-flight-plan-import.mjs https://vfr-flight-visualizer.vercel.app --integration --s14 --stability --release`로 재현할 수 있다. 가상 데이터의 로컬 검증 캡처·측정 기록은 Git 제외 폴더 `test-results/`에 있다.

## 판정

운영 HTTPS 배포에서 로그인 없는 접속, ion 실지도, 편집·입출력, 전체 재생과 균형 모드 30 FPS 목표를 확인했다. **S15-4 진입 가능**으로 판단한다. 이 문서는 로컬에 작성했고, 운영 배포와 GitHub `main`은 모두 검증한 기존 커밋을 사용했다.

실제 계획은 미확정 방문 31회와 AMSL 구간 경계 고도 확인이 남았다. 운영 자료는 HTTPS 연결과 Cesium ion 및 지도 공급자의 온라인 제공 범위에 의존한다. 교육 발표의 Chrome 전경 단회 또는 소수 반복 조건과 S15-1에서 확인한 장시간 무인 반복의 제약을 유지한다.

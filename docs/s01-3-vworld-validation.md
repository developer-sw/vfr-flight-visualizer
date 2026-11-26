# S01-3 VWorld WebGL 3D 검증

VWorld 항공영상, 지형, 입체모형을 함께 표시하고 S01-2의 Cesium ion 화면과 같은 시야에서 비교한다. 기본 화면의 기준은 S01-2 커밋 `38ecd6d`이다.

## 실행과 인증키

1. 브이월드에 가입하고 로그인한 뒤 **오픈API → 인증키 → 인증키 발급**에서 개발키를 신청한다. 서비스 명칭은 VFR Flight Visualizer, 유형은 웹사이트, 분류는 교육, 활용 API는 **3D 지도 API**로 입력한다. [국토교통부 API 소개](https://www.data.go.kr/data/3073144/openapi.do) · [인증키 발급](https://www.vworld.kr/dev/v4dv_apikey_s001.do)
2. 서비스 URL에는 SDK가 실제 실행되는 `http://localhost:5173/vworld-map.html`의 도메인·포트·경로를 기재한다. React 테스트 화면은 같은 출처의 `http://localhost:5173/vworld.html`에서 연다. 프로덕션 미리보기는 SDK 주소가 `http://localhost:4173/vworld-map.html`로 달라진다. 4173을 사용할 때는 해당 주소의 허용 여부를 확인하고 필요한 경우 별도 키를 신청한다. 현재 프로젝트 키로 localhost와 포트별 승인 여부를 확인해야 한다. [브이월드 이용약관 제15조](https://www.vworld.kr/v4po_prcint_a001.do#jump14) · [공간정보산업진흥원 교육자료](https://www.spacein.kr/data/bbs/279/%5B3_4%EC%B0%A8%EC%8B%9C%5D_%EB%B8%8C%EC%9D%B4%EC%9B%94%EB%93%9C%EC%84%9C%EB%B9%84%EC%8A%A4%ED%99%9C%EC%9A%A9%EB%B0%8F%EA%B0%9C%EB%B0%9C.pdf)
3. 프로젝트의 `.env.local`에 `VITE_VWORLD_API_KEY=발급받은_값`을 추가하고 Vite를 다시 시작한다. 프로덕션 미리보기에는 환경변수 설정 후 다시 빌드한다. 키가 브라우저에서 사용되므로 실제 서비스 주소에 맞는 개발키를 사용한다.

공간정보산업진흥원 교육자료는 개발키 유효기간을 6개월, 만료 전 연장을 최대 3회로 안내한다. 운영키는 심사를 거쳐 2년간 유효하다. 2026년 10월 30일부터 시행된 약관은 전송량과 호출 횟수에 제한을 둘 수 있다고 명시한다. 공식 FAQ는 지오코더 외 API의 별도 일일 한도는 없지만 과도한 호출은 일시 차단될 수 있다고 안내한다. WebGL 3D API 3.0에 별도로 공개된 수치 한도는 확인되지 않았다. [공간정보산업진흥원 교육자료](https://www.spacein.kr/data/bbs/279/%5B3_4%EC%B0%A8%EC%8B%9C%5D_%EB%B8%8C%EC%9D%B4%EC%9B%94%EB%93%9C%EC%84%9C%EB%B9%84%EC%8A%A4%ED%99%9C%EC%9A%A9%EB%B0%8F%EA%B0%9C%EB%B0%9C.pdf) · [브이월드 이용약관 제13조](https://www.vworld.kr/v4po_prcint_a001.do#jump12) · [호출량 FAQ](https://www.vworld.kr/v4po_brdfaq_s001.do?bodIde=52&brdIde=23214)

지도와 비교 캡처에는 SDK의 로고와 저작권 표시를 유지한다. 지도 타일은 SDK의 공식 요청으로 표시한다. [브이월드 이용약관 제13조](https://www.vworld.kr/v4po_prcint_a001.do#jump12) · [브이월드 이용약관 제19조](https://www.vworld.kr/v4po_prcint_a001.do#jump18)

## 공식 API 지원 범위

| 항목 | 공식 문서와 이번 검증 범위 |
| --- | --- |
| SDK 초기화 | WebGL 3D API 3.0은 `https://map.vworld.kr/js/webglMapInit.js.do`에서 로드한다. 레퍼런스는 `domain` 인자도 보여준다. 이번 화면은 2026 공식 실습의 `version=3.0`과 `apiKey` 방식으로 브라우저의 실제 서비스 주소에서 실행한다. `new vw.Map()`에 옵션을 설정해 `start()`를 호출하고, `vw.ws3dInitCallBack`으로 초기화 시점을 받는다. [3.0 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s001.do) · [공식 2026 개발 실습](https://github.com/V-world/V-world_API_sample/tree/master/%EB%B8%8C%EC%9D%B4%EC%9B%94%EB%93%9C_%EA%B5%90%EC%9C%A1/2026%EB%85%84_%EB%B8%8C%EC%9D%B4%EC%9B%94%EB%93%9C_%EA%B5%90%EC%9C%A1) |
| 항공영상·자체 지형 | SDK의 기본 3D 지도를 사용한다. `MapOptions.basemapType`의 `PHOTO`는 2D 지도에 적용된다. 두 지점에서 사용할 영상 공급자, 항공영상과 지형 타일 표출, 세부 데이터 범위는 프로젝트 키로 확인한다. [3.0 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s001.do) · [MapOptions 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s002.do?itfIde=ITFID_12000000000027) |
| 높이 조회·기준면 | MapOptions와 CoordZ 레퍼런스의 초기 높이 기준 설명이 서로 다르다. 비교 시점은 SDK가 제공한 Cesium 지형 샘플 또는 렌더된 지표면 높이로 계산한다. 카메라 타원체 높이와 샘플 대비 AGL을 따로 표시한다. 실제 공급자의 샘플 지원과 원천 데이터의 수직 기준은 프로젝트 키로 확인한다. [MapOptions 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s002.do?itfIde=ITFID_12000000000027) · [CoordZ 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s002.do?itfIde=ITFID_12000000000144) |
| 전체 입체모형 | `map.getLayerElement('3차원 입체모형(all)')`의 `show()` 및 `hide()`가 공식 예제에 있다. 이 항목은 LoD1–4 모형을 묶은 레이어다. 두 지점의 건물 표출과 공간 범위는 프로젝트 키로 확인한다. [전체 입체모형 사례](https://www.vworld.kr/dev/v4dv_opnws3dmap3exam_s002.do?exaIde=EXAID_00000000000144) · [Map 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s002.do?itfIde=ITFID_00000000000158) |
| 실감영상·가로수 | 공개 SDK 목록에서 해당 이름의 제어 객체를 확인한 경우에만 표시 전환을 제공한다. 레이어 제공 및 표출은 프로젝트 키로 확인한다. [공식 지도 서비스](https://map.vworld.kr/map/dtkmap.do) · [Map 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s002.do?itfIde=ITFID_00000000000158) |
| 카메라·체크포인트 | SDK가 내보내는 Cesium의 `ws3d.viewer.camera.setView()`, `flyTo()`로 위치·방위·피치·롤을 제어한다. 공식 실습은 `viewer.entities.add()`와 경위도 위치 지정도 보여준다. 실제 카메라 상태와 좌표 표시를 브라우저에서 확인한다. [카메라 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s001.do) · [공식 2026 개발 실습](https://github.com/V-world/V-world_API_sample/tree/master/%EB%B8%8C%EC%9D%B4%EC%9B%94%EB%93%9C_%EA%B5%90%EC%9C%A1/2026%EB%85%84_%EB%B8%8C%EC%9D%B4%EC%9B%94%EB%93%9C_%EA%B5%90%EC%9C%A1) |
| 전역 객체 격리·해제 | SDK가 제공하는 `vw`, `ws3d`, `Cesium`을 지도 iframe 안에서 사용한다. 기존 화면의 npm CesiumJS와 각자의 문서에서 실행한다. 공식 `vw.Map` 레퍼런스에서 해제 메서드는 확인되지 않았다. 초기화, iframe 제거 시 리소스 해제, 전체화면에서 VWorld 런타임 동작을 확인한다. [국토교통부 API 소개](https://www.data.go.kr/data/3073144/openapi.do) · [Map 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s002.do?itfIde=ITFID_00000000000158) |

## 비교 조건과 판정

| 관측 지점 | 위도 | 경도 | 지상 기준 고도 |
| --- | ---: | ---: | --- |
| 태안비행장 | 36.594474 | 126.295798 | 2.5 m 및 152.4 m (500 ft) |
| 금산 부리초 | 36.061814 | 127.555361 | 2.5 m 및 152.4 m (500 ft) |

각 공급자의 지형 높이에서 2.5 m 또는 152.4 m를 더해 AGL을 맞춘다. 지형 높이와 카메라의 타원체 기준 높이를 구분하고, 실제 카메라에 적용된 위치·높이·방향·시야각을 기록한다. 기준은 방위·피치·롤 0°, 가로 시야각 약 60°, 전체화면 1920×1080이다. 비교할 때 GPU, 지도 뷰포트 크기, 카메라 설정을 맞추고 실제 데이터가 안정된 뒤 캡처한다. VWorld 화면은 SDK가 지원하는 경우 영상 품질을 높음(`renderingQuality = 2`)으로 설정한다. 공급자별 고도 기준과 타일 선별 방식에 따라 일부 차이가 생길 수 있다. [영상 품질 레퍼런스](https://www.vworld.kr/dev/v4dv_opnws3dmap3guide_s002.do?itfIde=ITFID_00000000000157)

태안 활주로·유도로와 격납고, 금산 운동장·마을과 산악 지형에서 평탄도, 영상 선명도, 건물 범위와 지형 정합성을 비교한다. 두 공급자에서 정지와 같은 카메라 이동을 측정한다. 이동은 지점 내 약 1.8초의 고도 전환을 우선 비교하며 목표는 FHD 30 FPS 이상이다. 기존 Cesium ion은 Chrome과 Intel Arc 140T에서 정지 **59.6~60.1 FPS**, 고도 전환 **56.6~60.4 FPS**를 기록했다. [S01-2 실증 검증](s01-2-live-validation.md)

## 구현 및 검증 결과

- `vworld.html`과 `src/vworld/VWorldApp.tsx`에 비교 화면을 추가했다. `vworld-map.html`과 `src/vworld/mapEntry.ts`는 VWorld SDK의 독립 문서를 시작한다. `scene.ts`, `frame.ts`, `layers.ts`는 카메라·지형 높이·렌더링 상태·레이어를 취급한다. 지도 상태의 ‘구성됨’은 SDK에 객체가 설정된 상태를 가리킨다.
- `src/TestViewControls.tsx`를 두 화면에서 공유하고 `src/App.tsx`에 화면 전환 링크를 추가했다. 기존 Cesium 렌더러 코드는 S01-2와 동일하며 `main`은 기준 커밋 `38ecd6d`에 남아 있다. `vite.config.ts`의 세 HTML 진입점 모두 빌드했다.
- Chrome에서 개발 서버와 프로덕션 미리보기의 키 대기 화면, 1920×1080 전체화면, 두 화면 사이의 이동을 확인했다. VWorld 키가 없을 때 SDK 요청은 0건이었다. 기존 Cesium 장면은 두 환경에서 ion 자산 1·2·96188이 HTTP 200으로 응답했고 실제 AGL 시점을 표시했다.
- Vitest 14개, ESLint, 프로덕션 빌드가 통과했다. 모의 SDK 테스트는 카메라 위치·AGL 계산, 동일 지점 고도 이동, 지형 조회 실패, 레이어 제어, 정리 동작을 다룬다. 오프라인 브라우저 테스트에서 iframe 전달, 고도 및 지점 선택, 레이어와 체크포인트 제어, 렌더링 오류 후 해제와 재연결을 확인했다. 기존 Cesium JS 청크 크기 경고가 남아 있다.

프로젝트 VWorld 키가 설정되면 실제 항공영상·지형·건물 표출과 로딩 안정성을 검증하고, 네 시점의 비교 캡처와 VWorld FPS를 기록한다. 기본 렌더러는 Cesium ion이다. 실제 환경에서 지형·건물 품질, 카메라 호환성, 성능과 인증 조건을 확인한 뒤 채택 여부를 결정한다. 시각적 비교는 실제 표고나 건물 높이의 정확도를 검증하는 시험과 범위가 다르다.

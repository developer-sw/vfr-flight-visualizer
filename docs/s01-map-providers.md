# S01 지도 공급자 검토

## 기본 구성

기본 영상은 Cesium ion의 `AERIAL`로 설정한다. 3D 지형은 Cesium World Terrain, 입체 건물은 Cesium OSM Buildings를 사용한다. 영상 공급자는 별도 모듈로 관리한다. Cesium 화면의 데이터 출처 표시는 유지한다. [CesiumJS API](https://cesium.com/learn/cesiumjs/ref-doc/global.html) · [CesiumJS 빠른 시작](https://cesium.com/learn/cesiumjs-learn/cesiumjs-quickstart/)

Cesium ion을 사용하려면 `.env.local`의 `VITE_CESIUM_ION_TOKEN`에 프로젝트용 토큰을 설정한다. 브라우저에 전달되는 토큰에는 `assets:read`와 필요한 자산만 허용하고, 실행 환경의 URL을 등록한다. 실제 ion 자산의 연결 및 성능을 확인했다. [Cesium ion 토큰 설정](https://cesium.com/learn/ion/cesium-ion-access-tokens/) · [S01-2 실증 검증](s01-2-live-validation.md)

## VWorld 공식 항공영상

- 국토교통부는 EPSG:3857 영상지도를 공식 WMTS/TMS API로 제공하며 Cesium을 지원 도구로 명시한다. 운영사 예제와 플러그인의 JPEG `Satellite` 타일은 `GoogleMapsCompatible` 타일 매트릭스를 사용한다. 한국건설기술연구원은 Cesium에 적용한 사례에서 줌 6~19를 기록했다. 현재 범위는 프로젝트 키로 `WMTSCapabilities.xml`을 조회해 확인한다. [국토교통부 API](https://www.data.go.kr/data/3046388/openapi.do) · [VWorld 플러그인](https://github.com/V-world/V-QGIS/blob/main/constants.py#L458-L470) · [한국건설기술연구원 보고서 89쪽](https://www.codil.or.kr/filebank/original/RK/OTKCRK230218/OTKCRK230218.pdf)
- 운영사 교육자료는 서비스 URL별 인증키 발급 시 `WMTS/TMS API`를 선택하도록 안내한다. 지도 출처 표기 예시는 `공간정보 오픈플랫폼(브이월드)`다. 공식 약관 페이지가 이번 조회에서 열리지 않아 현행 세부 약관은 확인이 필요하다. 검증은 공식 API의 실시간 표시로 진행한다. [운영사 교육자료](https://www.spacein.kr/data/bbs/279/%5B3_4%EC%B0%A8%EC%8B%9C%5D_%EB%B8%8C%EC%9D%B4%EC%9B%94%EB%93%9C%EC%84%9C%EB%B9%84%EC%8A%A4%ED%99%9C%EC%9A%A9%EB%B0%8F%EA%B0%9C%EB%B0%9C.pdf) · [VWorld 이용약관](https://www.vworld.kr/v4po_prcint_a001.do)
- VWorld 연동은 프로젝트용 키 발급 이후로 보류한다. localhost와 포트의 허용 여부, 브라우저 CORS 응답, World Terrain 위 표출, 저고도 영상 품질과 성능은 실제 키로 확인해야 한다. S01 기본 영상은 Cesium ion을 사용한다. [VWorld WMTS/TMS 레퍼런스](https://www.vworld.kr/dev/v4dv_wmtsguide_s001.do) · [VWorld 인증키 발급](https://www.vworld.kr/dev/v4dv_apikey_s002.do)

## 비교 조건

| 시험 위치 | 위도 | 경도 | 카메라 높이 |
| --- | ---: | ---: | --- |
| 태안비행장 | 36.594474 | 126.295798 | 2.5m 및 152.4m AGL |
| 금산 부리초 | 36.061814 | 127.555361 | 2.5m 및 152.4m AGL |

초기 카메라의 heading, pitch, roll은 각각 0°로 맞춘다. 영상 공급자 비교 시 지형과 건물, FHD 화면, `resolutionScale = 1.0`, `maximumScreenSpaceError = 1`을 동일하게 유지한다. 영상과 지형이 충분히 로딩된 후 정지 화면의 품질과 FPS를 기록하고, 동일한 카메라 이동 중 FPS와 타일 로딩 상태도 확인한다. 좌표는 렌더링 시험을 위해 제공되었다.

발표 환경 성능 목표는 FHD 연속 재생에서 30 FPS 이상이다. Chrome에서 실제 지도 데이터로 측정한 정지·고도 전환 성능을 기록했다. VWorld 영상 비교는 검증 대기 상태다. [S01-2 실증 검증](s01-2-live-validation.md)

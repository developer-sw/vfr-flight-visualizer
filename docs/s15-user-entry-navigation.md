# S15-3C 최종 사용자 진입과 화면 이동

기준 커밋은 `eb955d81ac4cb1081d9f7482a89b822c498fa157`이며 로컬 작업 브랜치는 `feature/user-entry-navigation`이다. S15-3B 운영 배포 문서와 로컬 측정 자료는 기존 위치에 보관했다.

## 진입점과 메뉴

기존 `src/main.tsx`는 `mode=editor`와 `mode=pilot`만 명시적으로 처리했다. 모드가 없는 기본 URL과 알 수 없는 모드는 모두 S01 지도 테스트의 `App`을 실행했다.

| URL | 표시 화면 |
| --- | --- |
| `/`, `/?mode=editor` | 비행계획 편집기 |
| `/?mode=pilot` | 가상 샘플의 조종석 재생 |
| `/?mode=pilot&plan=custom` | 현재 탭의 마지막 적용 계획 재생. 적용 계획이 없으면 안내와 가상 샘플 표시 |
| `/?mode=map` | 지도 연결 진단 |
| 비어 있거나 인식하지 못하는 `mode` | 비행계획 편집기 |

편집기 상단에 제품명과 교육 발표용 안내를 표시한다. 기존 **검증 후 재생**은 편집 중인 계획을 검증하고 적용하는 기본 동작이다. 상단 링크는 기존 적용 계획이 있는 탭에 **적용된 계획 재생**, 새 탭에 **가상 샘플 재생**으로 표시된다. **지도 연결 진단**은 편집·저장 안내 옆 보조 링크와 조종석의 **진단** 패널에 있다. 진단 화면에서는 기존 지점·AGL 제어, Cesium ion 레이어 및 FPS·타일 상태를 확인할 수 있다.

편집기의 초기 로드는 Cesium Viewer를 만들지 않는다. 조종석 및 지도 진단 모듈과 Cesium 런타임은 각 3D 화면 진입 시 로드한다. URL 처리에는 기존 쿼리 형식을 유지했다.

## 상태와 코드 변경

계획 검증에 성공한 뒤 **검증 후 재생**을 누르면 기존 탭의 세션 저장소에 적용한다. 편집기로 돌아가거나 같은 탭에서 새로고침하면 마지막 적용 계획을 복원한다. 브라우저가 이전 편집 문서를 캐시에서 복구한 경우 화면 이동 링크의 적용 여부를 다시 읽는다. 새 계획, 가상 파일 가져오기, 검증 실패로 편집 중인 값과 마지막 적용 계획은 구분한다. 지속 보관은 기존 JSON 저장을 사용한다.

| 파일 | 변경 내용 |
| --- | --- |
| `src/navigation.ts`, `src/main.tsx` | 쿼리 선택과 공통 이동 주소, 편집 기본값, 3D 모듈 지연 로드 |
| `src/editor/EditorApp.tsx` | 적용 여부에 따른 명시적인 재생 링크와 진단 링크 배치 |
| `src/App.tsx`, `src/pilot/PilotApp.tsx` | 진단 화면 명칭과 편집·조종석·진단 이동 연결 |
| `src/styles.css` | 제품명과 보조 진단 링크의 표현 |
| `tests/navigation.test.ts`, `scripts/test-user-entry-navigation.mjs`, `scripts/test-flight-plan-editor.mjs` | 진입 쿼리, 이전 URL, 상태 복원과 진단 경로 회귀 검사 |
| `scripts/test-flight-plan-import.mjs` | 고정 해상도 시험용 Chrome을 장치 배율 1로 최대화해 200% 배율 화면에서 시험 영역을 볼 수 있도록 조정 |
| `Start-Visualizer.cmd`, `README.md` | 기본 URL의 편집기 실행과 별도 진단 접속 안내 |

R22 그래픽과 중앙 재생 바, 비행 엔진, 지도 공급자, 기존 CSS 배치 규칙을 사용한다. 향후 Windows 실행 프로그램은 기본 URL에서 같은 편집기로 진입할 수 있다.

## 로컬 검증

- 전체 Vitest 148/148 통과. 7개는 기본·명시·잘못된 쿼리의 진입 결과와 기존 URL을 확인한다. ESLint, TypeScript 및 Vite 빌드가 통과했다. S15-3B에서 격리 빌드한 프로젝트 복제본이 들어 있는 Git 제외 폴더 `test-results/`는 Vitest와 ESLint 검색에서 제외했다.
- 미리보기 기본 URL에서 Cesium 런타임 요청과 WebGL 생성 0건을 확인했다. 조종석과 지도 진단의 Canvas 개수는 각각 1개였다. 화면을 반복 이동할 때 편집기의 Canvas와 WebGL 생성은 0개였다. 자산 1·2·96188은 각각 HTTP 200을 반환했다.
- 새 탭은 빈 편집기와 가상 샘플 링크를 표시했다. 검증된 가상 계획을 적용한 탭에서 이전·다음 방문, 링크 이동, 새로고침과 기본 URL 직접 진입을 통해 계획을 복원했다. 잘못된 입력을 검증하면 화면에 머물렀고 적용된 계획 링크로 마지막 정상 계획을 열 수 있었다.
- 가상 KML·NAV LOG 가져오기, 취소·오류 시 편집값 유지, JSON 저장·복원, 359°·270° 이착륙 헤딩, 도착까지 자동 재생, 미니맵 동기화, 전체화면과 일시정지·재개를 Chrome 통합 시험에서 확인했다. 영상 초기 요청에 시험용 HTTP 503을 넣었을 때 재생 버튼이 잠겼고 **지도 다시 연결**로 복구됐다. 별도의 도착 전 네트워크 단절 시험에서 연결을 되살린 직후 일부 타일은 제한 상태였으며, 화면을 확인한 후 초기 재연결과 재생이 가능했다. 시험에서 발생한 JavaScript 오류는 0건이었다.
- 일반 Chrome 창에서 가상 도심 조종석 상단 메뉴와 중앙 재생 바가 함께 표시됐다. 시크릿 창에서 기본 URL을 입력하면 빈 편집기와 검증 버튼, 가상 샘플과 지도 진단 링크가 표시됐다. 별도 편집기 회귀 시험에서도 직접 입력한 가상 계획의 JSON 왕복, 구간 재생과 완료 후 편집 복귀를 확인했고 세 ion 자산은 HTTP 200이었다.
- 실제 내장 화면 2880×1800, Windows 200%에서 Chrome 80%·100%·125%·200%와 F11 전후를 포함해 25개 관측, 소형 800×500부터 FHD·QHD·16:10을 포함한 53개 가상 viewport 관측이 모두 통과했다. 실제 창은 기기 기본 크기로 확인했고, 고정 viewport는 경계 비교에만 사용했다. 외장 모니터 실물과 장시간 자원 반복 측정은 S15-3C의 새 실측 범위에 포함하지 않았다.
- Vite 메인 JS는 로컬 빌드에서 약 271kB였다. 3D 진입 시 로드되는 Cesium 청크의 크기 경고는 남아 있다.

### 테스트 창에서 메뉴와 재생 바가 잘리는 이유

같은 페이지와 Chrome 창에서 창 외곽을 950×650에 두고 비교했다. 일반 크기에서는 Chrome이 콘텐츠 영역과 Canvas를 937×557로 계산했다. 자동화가 FHD를 지정하면 창 외곽은 그대로인데 콘텐츠 영역과 Canvas가 1920×1080으로 커졌다. 설정을 해제하자 937×557로 돌아왔다. 기본 크기를 따르는 최대화 창에서는 Windows 200%와 Chrome 100%에서 콘텐츠 영역이 1440×812였고, 메뉴와 재생 바가 화면 안에 들어왔다.

편집기 회귀 시험과 화면 이동 확인은 `viewport: null`로 실제 Chrome의 콘텐츠 크기를 사용한다. 가져오기 통합 시험은 FHD·QHD 배치를 비교하므로 시험 전용 Chrome 프로세스를 최대화하고 장치 배율을 1로 실행한다. 자동화 설정은 이미 열려 있는 시험 탭에 남을 수 있다. 화면을 직접 확인하려면 같은 주소를 새 일반 Chrome 창에서 연다.

```powershell
npm.cmd run test -- --exclude "**/test-results/**"
npm.cmd run lint -- --ignore-pattern "test-results/**"
npm.cmd run build
# 다른 터미널에서 npm.cmd run preview
node scripts/test-user-entry-navigation.mjs http://localhost:4173/
node scripts/test-responsive-layout.mjs after native http://localhost:4173 --compare-window
node scripts/test-responsive-layout.mjs after matrix http://localhost:4173
node scripts/test-flight-plan-import.mjs http://localhost:4173 --integration --s14 --stability --release
node scripts/test-flight-plan-editor.mjs http://localhost:4173
```

## 운영 반영

이 변경을 반영할 운영 주소는 기존 Vercel Production 도메인이다. 운영 반영은 사용자 승인 후 GitHub `main`의 커밋, Vercel Production Ready 상태, 기본 주소 편집기와 실제 지도 재생을 Chrome 일반 창·시크릿 창에서 확인하는 단계로 이어진다. 배포는 GitHub 소스를 사용하고 테스트 자료와 로컬 인증키는 Git 제외 규칙을 적용한다. [운영 사이트](https://vfr-flight-visualizer.vercel.app/)

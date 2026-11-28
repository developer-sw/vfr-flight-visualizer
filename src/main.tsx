import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import './styles.css'
import { EditorApp } from './editor/EditorApp'
import { screenFromSearch } from './navigation'

const MapDiagnostics = lazy(() => import('./App'))
const PilotApp = lazy(() => import('./pilot/PilotApp').then(({ PilotApp }) => ({ default: PilotApp })))
const screen = screenFromSearch(location.search)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<main className="editor-shell" role="status">3D 화면을 여는 중</main>}>
      {screen === 'editor' ? <EditorApp /> : screen === 'pilot' ? <PilotApp /> : <MapDiagnostics />}
    </Suspense>
  </StrictMode>,
)

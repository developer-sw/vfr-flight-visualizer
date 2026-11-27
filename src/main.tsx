import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import './styles.css'
import App from './App'
import { PilotApp } from './pilot/PilotApp'
import { EditorApp } from './editor/EditorApp'

const mode = new URLSearchParams(location.search).get('mode')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {mode === 'editor' ? <EditorApp /> : mode === 'pilot' ? <PilotApp /> : <App />}
  </StrictMode>,
)

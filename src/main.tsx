import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import './styles.css'
import App from './App'
import { PilotApp } from './pilot/PilotApp'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {new URLSearchParams(location.search).get('mode') === 'pilot' ? <PilotApp /> : <App />}
  </StrictMode>,
)

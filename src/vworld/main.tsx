import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../styles.css'
import VWorldApp from './VWorldApp'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <VWorldApp />
  </StrictMode>,
)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { LibraryProvider } from './state/LibraryProvider'
import { ToastProvider } from './state/ToastProvider'
import { UpdateProvider } from './state/UpdateProvider'
import './styles/base.css'
import './styles/app.css'
import './styles/reader.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <UpdateProvider>
        <LibraryProvider>
          <App />
        </LibraryProvider>
      </UpdateProvider>
    </ToastProvider>
  </StrictMode>
)

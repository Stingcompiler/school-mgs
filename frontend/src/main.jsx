import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { watchColorMode } from './lib/colorMode'
import { watchConnection } from './lib/offline'
import { watchDigits } from './lib/format'
import api from './api'

watchColorMode()
watchConnection(api)
watchDigits()

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>,
)

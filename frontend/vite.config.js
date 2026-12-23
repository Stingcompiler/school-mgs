import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// The files the offline worker (backend/school/app_sw.js) keeps for staff. It
// finds them in the page, where Vite itself names only the entry file. The
// portal is left out: it always shows current data and has its own worker.
const offlineFiles = () => ({
    name: 'offline-files',
    transformIndexHtml: {
        order: 'post',
        handler(html, { bundle }) {
            if (!bundle) return undefined
            const files = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) && !/\/PortalArea-/.test(f))
            if (!files.some((f) => /\/StaffArea-/.test(f))) throw new Error('offline-files: the dashboard file is missing from the build')
            return [{
                tag: 'script', attrs: { type: 'application/json', id: 'offline-files' },
                children: JSON.stringify(files.map((f) => `/static/${f}`)), injectTo: 'body',
            }]
        },
    },
})

export default defineConfig(({ command }) => {
    return {
        plugins: [react(), offlineFiles()],
        base: command === 'build' ? '/static/' : '/',
        build: {
            outDir: path.resolve(__dirname, '../backend/frontend_build'),
            emptyOutDir: true,
            chunkSizeWarningLimit: 700, // the dashboard is one file on purpose (src/areas/StaffArea.jsx)
        },
        server: {
            port: 5173,
            proxy: {
                '/api': {
                    target: 'http://localhost:8000',
                    changeOrigin: true,
                }
            }
        }
    }
})

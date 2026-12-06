import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // esbuild 处理 >1MB 的整块代码时会写随机名临时文件，本机安全软件占用该文件会导致构建失败。
    // terser 在进程内压缩、target esnext 跳过整块转译，两者合起来让 esbuild 只处理小体积单文件。
    // 代价：不再为旧浏览器降级语法，需 Chrome/Edge 94+、Firefox 93+、Safari 15+。
    minify: 'terser',
    target: 'esnext',
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});

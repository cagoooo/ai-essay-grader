import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    port: 5188,
    strictPort: true,
    // 開發時允許讀取上一層的試驗樣本（只在本機開發用，不會打包進正式網站）
    fs: { allow: ['..'] },
  },
});

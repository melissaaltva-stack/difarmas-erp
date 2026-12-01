import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./e2e',testMatch:'**/*.pw.mjs',workers:1,retries:0,timeout:45000,
 use:{baseURL:'http://127.0.0.1:4173',browserName:'chromium',actionTimeout:10000,viewport:{width:1440,height:900},screenshot:'only-on-failure',trace:'off'},
 webServer:{command:'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',url:'http://127.0.0.1:4173',reuseExistingServer:false,timeout:30000},
});

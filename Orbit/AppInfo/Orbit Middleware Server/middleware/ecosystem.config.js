// ecosystem.config.js
// PM2 process manager configuration for orbit-middleware
//
// Start with:  pm2 start ecosystem.config.js
// Reload with: pm2 reload orbit-middleware   (zero-downtime)
// Stop with:   pm2 stop orbit-middleware
// Logs:        pm2 logs orbit-middleware

module.exports = {
  apps: [
    {
      name: 'orbit-middleware',
      script: 'src/server.js',

      // Run 2 instances to use both vCPUs on CX23.
      // PM2 will load-balance incoming requests across them.
      instances: 2,
      exec_mode: 'cluster',

      // Restart if the process crashes
      autorestart: true,
      watch: false, // never watch in production

      // Restart if memory exceeds 300MB (safety net)
      max_memory_restart: '300M',

      // Environment variables loaded from .env file by dotenv inside the app.
      // You can also put them here, but .env is cleaner and keeps secrets out of
      // version control.
      env: {
        NODE_ENV: 'production',
      },

      // Keep logs readable
      error_file: '/var/log/orbit-middleware/error.log',
      out_file:   '/var/log/orbit-middleware/out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',

      // Graceful shutdown: wait up to 5s for in-flight requests to finish
      kill_timeout: 5000,
      listen_timeout: 3000,
    },
  ],
};

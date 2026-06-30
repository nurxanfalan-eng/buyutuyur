module.exports = {
  apps: [{
    name: 'insta-dl',
    script: 'server.js',
    cwd: '/home/user/insta-dl',
    env: {
      NODE_ENV: 'production',
      PORT: 3000
    },
    watch: false,
    instances: 1,
    exec_mode: 'fork',
    error_file: '/home/user/insta-dl/logs/err.log',
    out_file: '/home/user/insta-dl/logs/out.log'
  }]
}

const { spawn } = require('node:child_process');
const path = require('node:path');

const port = process.env.NG_PORT || '4200';
const children = [
  spawn(process.execPath, [path.join(__dirname, 'server.js')], { stdio: 'inherit' }),
  spawn(process.execPath, [path.join(__dirname, 'node_modules', '@angular', 'cli', 'bin', 'ng.js'), 'serve', '--open', '--port', port], { stdio: 'inherit' })
];

let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  children.forEach(child => {
    if (!child.killed) child.kill();
  });
  process.exitCode = code;
}

children.forEach(child => {
  child.on('error', error => {
    console.error('Could not start application process:', error);
    stop(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`Application process stopped (${signal || code}).`);
      stop(code || 1);
    }
  });
});

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

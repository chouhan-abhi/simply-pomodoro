#!/usr/bin/env node
const path = require('path');

const extDir = path.resolve(__dirname, '..');
console.log('\nPastel Pomodoro Chrome Extension');
console.log('--------------------------------');
console.log('Extension folder path:\n');
console.log(`  ${extDir}\n`);
console.log('To load in Chrome / Edge / Brave:');
console.log('  1. Open chrome://extensions');
console.log('  2. Enable "Developer mode"');
console.log('  3. Click "Load unpacked" and select the path above.\n');

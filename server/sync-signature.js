// The Vercel server service bundles its own assets directory.
const fs = require('node:fs');
const path = require('node:path');
const { logo } = require('./src/config/receiptConfig.js');
for (const asset of ['assets/signatures/hari-sir-signature.png', logo]) {
  const source = path.join(__dirname, '../client/public', asset);
  if (fs.existsSync(source)) {
    const destination = path.join(__dirname, asset);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
  }
}

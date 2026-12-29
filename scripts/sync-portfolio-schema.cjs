// Vercel builds client and server separately. Ship the same schema with the API.
const path = require('node:path');
const fs = require('node:fs');
const client = path.resolve(__dirname, '../client');
const build = require(require.resolve('esbuild', {paths:[client]}));
const out = path.resolve(__dirname, '../server/lib/portfolioSchema.cjs');
const source = build.buildSync({
  absWorkingDir: client, bundle:true, write:false, platform:'node', format:'cjs', external:['zod'],
  stdin:{ contents:"module.exports = require('./src/lib/registerSchema.js').portfolioSchema;",resolveDir:client },
  banner:{js:'// Generated from client/src/lib/registerSchema.js by scripts/sync-portfolio-schema.cjs'}
}).outputFiles[0].text;
if(process.argv.includes('--check')){
  if(fs.readFileSync(out,'utf8').replaceAll('\r\n','\n')!==source)throw Error('Run node scripts/sync-portfolio-schema.cjs');
}else fs.writeFileSync(out,source);

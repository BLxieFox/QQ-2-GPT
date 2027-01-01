// Optional local data only. Do not execute the package or its install scripts.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';

const lock = JSON.parse(readFileSync(new URL('../package-lock.json',import.meta.url),'utf8'));
const pkg = lock.packages['node_modules/@snowluma/mcp'];
const url = 'https://registry.npmjs.org/@snowluma/mcp/-/mcp-2.4.2.tgz';
if (pkg.resolved !== url) throw Error('Unexpected version');
const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(25000)});
if (!response.ok) throw Error('Registry unavailable');
const bytes = Buffer.from(await response.arrayBuffer());
if ('sha512-'+createHash('sha512').update(bytes).digest('base64') !== pkg.integrity) throw Error('Integrity mismatch');

const tar = gunzipSync(bytes,{maxOutputLength:32*1024*1024});
let catalog;
for (let i=0; i+512<=tar.length;) {
  const name = tar.toString('ascii',i,i+100).split('\0')[0];
  if (!name) break;
  const size = parseInt(tar.toString('ascii',i+124,i+136),8);
  if (!Number.isSafeInteger(size) || size<0 || i+512+size>tar.length) throw Error('Invalid archive');
  if (name === 'package/dist/generated/catalog.js') {
    const source = tar.toString('utf8',i+512,i+512+size);
    catalog = JSON.parse(source.slice(source.indexOf('['),source.indexOf('];')+1));
    break;
  }
  i+=512+Math.ceil(size/512)*512;
}
if (!Array.isArray(catalog)||!catalog.length) throw Error('Missing catalog');
const file=path.join(process.argv[2],'catalog-2.4.2.json');
const tmp=file+'.'+process.pid+'.tmp';
writeFileSync(tmp,JSON.stringify(catalog),{flag:'wx'});
renameSync(tmp,file);

import {readFileSync,writeFileSync} from 'node:fs';
const read = path=>readFileSync(new URL(path,import.meta.url),'utf8');
writeFileSync(new URL('../google-scripts/chameleon.gs',import.meta.url),'// GENERATED: node scripts/build-google.mjs. Paste this entire file into Code.gs.\n'+read('../src/game/engine.mjs').replace(/^export /gm,'')+'\n'+read('../google-scripts/google-wrapper.gs'));

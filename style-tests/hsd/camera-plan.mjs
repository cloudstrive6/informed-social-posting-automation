import fs from 'node:fs';
import {cameraPlan} from './camera.js';
const read = path => JSON.parse(fs.readFileSync(path,'utf8'));
const {cues} = cameraPlan(read('scenes/shots.json').shots,read('timeline.json'));
fs.writeFileSync('scenes/camera.json',JSON.stringify(cues));
console.log('Camera cues:',cues.length);

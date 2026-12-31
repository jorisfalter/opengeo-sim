// The noise the clouds are cut from, made off the main thread. Started by
// main.js as the page opens; see `readyNoise` in cloudnoise.js, which makes
// it in the page if this file does not answer.
import { cloudNoise } from './cloudnoise.js';

const making = cloudNoise();
let step = making.next();
while (!step.done) step = making.next();
self.postMessage(step.value, [step.value.data.buffer, step.value.sorted.buffer]);

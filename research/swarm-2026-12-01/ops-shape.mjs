import fs from 'node:fs';
const f = process.argv[2];
const j = JSON.parse(fs.readFileSync(f, 'utf8'));
const show = (o, d = 0, max = 2) => {
  if (Array.isArray(o)) return `[${o.length}] ` + (o.length && d < max ? show(o[0], d + 1, max) : '');
  if (o && typeof o === 'object') { const ks = Object.keys(o); return '{' + ks.slice(0, 40).map(k => d < max ? `${k}: ${show(o[k], d + 1, max)}` : k).join(', ') + '}'; }
  return JSON.stringify(o)?.slice(0, 60);
};
console.log(show(j, 0, 2).slice(0, 6000));

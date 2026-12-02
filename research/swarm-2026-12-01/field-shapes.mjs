import { loadAll, hands } from '../../scripts/fleet-round/lib.mjs';
const { sessions } = loadAll();
const stops = {}, kinds = {}, startKeys = {}, rebuyEx = {}, obs = {};
for (const s of sessions.values()) {
  const v = s.start?.appVersion ?? '?';
  for (const k of Object.keys(s.start ?? {})) ((startKeys[v] ??= {})[k] = 1);
  for (const e of s.events) {
    ((kinds[v] ??= {})[e.kind] = ((kinds[v] ??= {})[e.kind] ?? 0) + 1);
    if (e.kind === 'stop') { const m = (e.message ?? '').replace(/-?\d+(\.\d+)?/g, 'N').slice(0, 110); ((stops[v] ??= {})[m] = ((stops[v] ??= {})[m] ?? 0) + 1); }
    if (e.kind === 'rebuy') { (rebuyEx[v] ??= []).length < 3 && rebuyEx[v].push(JSON.stringify(e)); }
    if (e.kind === 'observation') ((obs[v] ??= {})[e.what] = ((obs[v] ??= {})[e.what] ?? 0) + 1);
  }
}
console.log('kinds', JSON.stringify(kinds, null, 1));
console.log('stops', JSON.stringify(stops, null, 1));
console.log('observations', JSON.stringify(obs, null, 1));
console.log('rebuy examples', JSON.stringify(rebuyEx, null, 1));
for (const v of Object.keys(startKeys)) console.log('start keys', v, Object.keys(startKeys[v]).join(','));
const lim = [...sessions.values()].filter((s) => s.start?.limits).slice(0, 2).map((s) => JSON.stringify(s.start.limits)); console.log('limits ex', lim);

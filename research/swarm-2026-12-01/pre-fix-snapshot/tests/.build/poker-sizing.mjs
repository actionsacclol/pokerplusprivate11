// shared/poker/sizing.ts
var STAKE_PREFLOP_PRESETS = [
  { label: "2BB", bb: 2 },
  { label: "2.5BB", bb: 2.5 },
  { label: "3BB", bb: 3 },
  { label: "Max", allIn: true }
];
var STAKE_POSTFLOP_PRESETS = [
  { label: "33%", potFraction: 0.33 },
  { label: "50%", potFraction: 0.5 },
  { label: "75%", potFraction: 0.75 },
  { label: "Pot", potFraction: 1 }
];
function parsePresetLabel(label) {
  const s = label.trim();
  if (!s) return null;
  if (/^(max|all[\s-]?in|shove|jam)$/i.test(s)) return { label, allIn: true };
  if (/^pot$/i.test(s)) return { label, potFraction: 1 };
  const fraction = /^([0-9]+)\s*\/\s*([0-9]+)(\s*pot)?$/i.exec(s);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (denominator > 0) {
      const value = Number(fraction[1]) / denominator;
      if (value > 0 && value <= 10) return { label, potFraction: value };
    }
  }
  const percent = /^([0-9]+(?:\.[0-9]+)?)\s*%(\s*pot)?$/i.exec(s);
  if (percent) {
    const value = Number(percent[1]) / 100;
    if (value > 0) return { label, potFraction: value };
  }
  const blinds = /^([0-9]+(?:\.[0-9]+)?)\s*(bb|x)$/i.exec(s);
  if (blinds) {
    const value = Number(blinds[1]);
    if (value > 0) return { label, bb: value };
  }
  return null;
}
function presetsFromLabels(labels) {
  const out = [];
  for (const label of labels) {
    const parsed = parsePresetLabel(label);
    if (parsed) out.push(parsed);
  }
  return out.length ? out : null;
}
function presetTargetBB(p, potBB, toCallBB = 0) {
  if (typeof p.bb === "number") return p.bb;
  if (typeof p.potFraction === "number" && potBB > 0) {
    return toCallBB > 0 ? toCallBB + p.potFraction * (potBB + toCallBB) : potBB * p.potFraction;
  }
  return null;
}
var DEFAULT_PRESET_DRIFT = 0.2;
function describeSizing(action, sizeBB, potBB, street, effectiveStackBB, presets, toCallBB = 0, maxDrift = DEFAULT_PRESET_DRIFT) {
  const list = presets ?? (street === "preflop" ? STAKE_PREFLOP_PRESETS : STAKE_POSTFLOP_PRESETS);
  const exactBB = Number(sizeBB.toFixed(2));
  if (action === "FOLD") return { instruction: "Click Fold.", preset: null, drift: 0, exactBB: 0 };
  if (action === "CHECK") return { instruction: "Click Check.", preset: null, drift: 0, exactBB: 0 };
  if (action === "CALL") return { instruction: `Click Call (${exactBB}bb).`, preset: null, drift: 0, exactBB };
  if (action === "ALL-IN" || effectiveStackBB > 0 && sizeBB >= effectiveStackBB * 0.98) {
    const maxPreset = list.find((p) => p.allIn);
    return {
      instruction: maxPreset ? `Click ${maxPreset.label}, then Raise \u2014 this is for stacks.` : `Drag the amount slider to maximum (${exactBB}bb), then Raise \u2014 this is for stacks.`,
      preset: maxPreset?.label ?? null,
      drift: 0,
      exactBB
    };
  }
  let best = null;
  let bestDrift = Infinity;
  for (const p of list) {
    const target = presetTargetBB(p, potBB, toCallBB);
    if (target === null || target <= 0) continue;
    const drift = Math.abs(target - sizeBB) / sizeBB;
    if (drift < bestDrift) {
      bestDrift = drift;
      best = p;
    }
  }
  const verb = action === "BET" ? "Bet" : "Raise";
  if (best && bestDrift <= Math.max(maxDrift, 5e-3)) {
    return {
      instruction: `Click ${best.label}, then ${verb}.`,
      preset: best.label,
      drift: Number(bestDrift.toFixed(3)),
      exactBB
    };
  }
  return {
    instruction: `Type ${exactBB} in the amount box, then ${verb}. No preset is close enough.`,
    preset: null,
    drift: best ? Number(bestDrift.toFixed(3)) : 1,
    exactBB
  };
}
export {
  DEFAULT_PRESET_DRIFT,
  STAKE_POSTFLOP_PRESETS,
  STAKE_PREFLOP_PRESETS,
  describeSizing,
  parsePresetLabel,
  presetTargetBB,
  presetsFromLabels
};

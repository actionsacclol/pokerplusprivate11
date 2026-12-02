#!/usr/bin/env bash
# strat-batch.sh <jobs.txt> <hands> <seed> <parallel> [engine]
D="C:/Users/Krypt/Desktop/pokerai/research/swarm-2026-12-01"
JOBS="$1"; HANDS="$2"; SEED="$3"; PAR="${4:-4}"; ENGINE="${5:-base}"
run() { name="$1"; cfg="$2"; out="$D/strat-out/${name}-s${SEED}-n${HANDS}.json"; [ -s "$out" ] && { echo "skip $name"; return; }; node "$D/strat-run.mjs" --engine "${3:-$ENGINE}" --out "$out" --hands "$HANDS" --seed "$SEED" --cfg "$cfg" 2>&1 | tail -1; }
export -f run; export D HANDS SEED ENGINE
n=0
while IFS=$'\t' read -r name cfg eng; do
  [ -z "$name" ] && continue
  run "$name" "$cfg" "$eng" &
  n=$((n+1)); if [ $((n % PAR)) -eq 0 ]; then wait; fi
done < "$JOBS"
wait
echo BATCH_DONE

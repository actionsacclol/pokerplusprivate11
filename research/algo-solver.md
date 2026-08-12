# Near-Solver NLHE Strategy Without a Runtime Solver — Concrete Pipeline Brief

The whole design is: **do all CFR solving offline in the build step, ship compressed lookup tables, and at runtime reduce to (1) map board→canonical bucket, (2) map hand→hand-class bucket, (3) round live bet to nearest tree size, (4) index table → mixed frequencies.** The existing Monte-Carlo path stays as the off-tree fallback. Budget of <350ms is trivial for a table lookup (µs); the MC path is the only thing near the budget.

---

## 1. Offline postflop solving → strategy tables

**Engines (all free, all usable headless in a build step):**

- **`b-inary/postflop-solver`** (Rust crate, MIT). This is the right primary engine because it is a *library* you call directly, not a GUI. Uses Discounted CFR; author benchmarks it at/above PioSOLVER/GTO+ speed. Development suspended Oct 2023 but stable and forked widely. Backend for WASM-Postflop and Desktop-Postflop.
  - Real API (from `examples/basic.rs`): build `CardConfig { range:[oop,ip], flop: flop_from_str("Td9d6h"), turn, river }` + `TreeConfig { initial_state, starting_pot, effective_stack, rake_rate, rake_cap, flop_bet_sizes, turn_bet_sizes, river_bet_sizes, turn_donk_sizes, river_donk_sizes, add_allin_threshold, force_allin_threshold, merging_threshold }`. Bet sizes parse strings like `"60%, e, a"` where **`e` = geometric/pot-geometric size and `a` = all-in** — this directly gives you the geometric sizings you want to round live bets to. `2.5x` style = raise multiplier.
  - Solve loop: `PostFlopGame::with_config()` → `game.allocate_memory()` → `solve(&mut game, iters, target_exploitability, print)` → `game.finalize()`.
  - **Extraction methods** (this is the load-bearing part): navigate with `game.play(action_index)` / `game.back_to_root()` / `game.is_chance_node()` / `game.possible_cards()`; read with `game.available_actions()`, `game.strategy()` (returns flat `[action × hand]` frequency vector), `game.expected_values()`, `game.equity()`, `game.cache_normalized_weights()` + `game.normalized_weights()`, `game.private_cards()`. You iterate `private_cards()` to know which of the 1326 combos each column of `strategy()` corresponds to, then aggregate combos into your hand-class buckets.

- **`bupticybee/TexasSolver`** (`console` branch → `console_solver`, AGPL). Good for scripted batch runs if you don't want to write Rust. Text input file with commands: `set_pot`, `set_effective_stack`, `set_board Qs,Jh,2h`, `set_range_ip`, `set_range_oop` (supports weights `QQ:0.5`), `set_bet_sizes ip/oop flop bet 50,75`, `build_tree`, `start_solve`, `set_accuracy`, `dump_result output.json`. Run `./console_solver -i input.txt`. Warning: `output_strategy.json` files are verbose — issue #52 notes multi-GB / 20-min dumps for deep trees; you must post-process/compress immediately, never ship raw.

- **GTO+ / PioSOLVER** exports: only relevant if you already own licenses. Both script batch jobs and export per-node CSV/text. No advantage over the Rust crate for a free pipeline; skip unless you have existing solve libraries to mine.

**Board reduction (keep table count sane):**
- 52C3 = **22,100** raw flops → **1,755** suit-isomorphic canonical flops (Kh9s3h ≡ Kd9c3d). Full list: gist `dabd/5902296`. Breakdown: 286 monotone-rank/1-suit, 858 3-rank-2-suit, 286 rainbow, 156+156 paired, 13 trips.
- Don't even solve all 1,755. Use a **representative subset** the way GTO Wizard does — **25 / 49 / 85 / 184** flop subsets, each **probability-weighted** to reproduce aggregate frequencies. Solve the subset (e.g. 184 flops) per node type; at runtime map any real flop to nearest subset member by texture features. This is the single biggest table-size lever.
- Turn/river: do **not** enumerate. Solve flop trees to the river (the solver already computes turn/river strategies inside the tree); at runtime you walk to the current street node inside the stored tree, or store only flop-decision + turn-decision aggregate buckets.

**Node types to batch** (each is a separate solve config, ~preflop-range-conditioned):
- SRP IP (BTN vs BB), SRP OOP (BB vs BTN / CO vs BB etc.), plus one per relevant seat pair you care about.
- 3-bet pots IP and OOP, 4-bet pots if needed.
- Each takes its own preflop-consistent starting ranges + pot/stack. That's typically 6–12 configs × 184 flops = ~1–2k solves, an overnight batch on CPU.

**Compression to indexable buckets:** after solving, for each (nodetype, canonical-flop, decision-node) aggregate the 1326-combo `strategy()` into **hand-class buckets** (see §4). Store as `uint8` quantized frequencies (0–200 → /200) per action. A node = ~8 buckets × ~4 actions × 1 byte. Whole table for 12 nodetypes × 184 flops × few decision nodes fits in **single-digit MB**, ships in the Electron asar, loads to a typed-array map at boot.

---

## 2. Preflop: MCCFR / mixed 169-hand charts

Preflop is small (169 strategically distinct starting hands) so you can store *exact* mixed frequencies per seat/action/stack — no bucketing needed.

- **`krukah/robopoker`** (Rust, MIT): external-sampling MCCFR with dynamic tree construction, pluggable regret/policy/sampling; already produces a **169-cell preflop grid**. Best open-source starting point to generate your own charts.
- **CFR references / algorithms to match solver quality**: Discounted CFR / DCFR (Brown & Sandholm 2019, arXiv 1809.04040) and depth-limited solving (arXiv 1805.08195). Both underpin the postflop crate too.
- **`cfr` crate** (crates.io) and OpenSpiel are usable but generic; robopoker is poker-shaped.
- **Shortcut**: if you don't need to *generate* preflop, ingest existing free solved charts (RangeConverter free charts, various open chart dumps) and store as `{seat, action, stack} → 169 × {raise, call, fold} freq`. Your engine already consumes mixed chart frequencies, so this is a straight JSON load.
- Rounding: solver output mixes heavily; optionally round to nearest 25/50% for stability, but since your engine handles mixed freqs, keep raw for max fidelity.

Storage: a nested map keyed by `stackDepthBucket → seat → actionHistory → handIndex(0–168) → [freqs]`. Tens of KB.

---

## 3. Runtime lookup (the TS side, <350ms)

Pipeline per decision:
1. **Preflop:** classify hole cards → 169 index (offsuit/suited/pair), key by seat + betting sequence + stack bucket → return mixed freqs. O(1).
2. **Postflop board→canonical:** compute the board's **texture feature vector** — suit pattern (mono/two-tone/rainbow), pairedness, rank multiset, connectivity/straightness, high-card class, flush-draw presence. Canonicalize suits (relabel to canonical order) to hit the 1,755 space, then **nearest-neighbor to your solved subset** (184 flops) by weighted feature distance. Precompute a static `22100 → subsetIndex` (or `1755 → subsetIndex`) map at build time so runtime is a single array index, not a live NN search.
3. **Hand→bucket:** map hole+board to the same hand-class bucket scheme used offline (§4) — cheap: made-hand category + draw flags, or a precomputed equity-bucket lookup.
4. **Bet-size rounding:** snap the live bet/raise to the nearest **tree size** used in the solve (the `%`/geometric `e`/all-in `a` set). Round pot-fraction to nearest solved size; if a raise, snap ratio to the `2.5x`-style rungs. Pick the tree branch, read the node.
5. **Return mixed frequencies** to the existing engine, which samples an action.

**Fallback (critical, keep the existing MC path):** trigger off-tree Monte-Carlo whenever: multiway (>2 players — the tables are heads-up), stack/pot depth outside solved buckets, a bet size far from any tree rung (beyond a tolerance), an unsolved node type, or a board feature distance above threshold. Off-tree, run the existing rollout equity (via `pokersolver` for 7-card evaluation + a MC sampler like `poker-odds-machine`/`@alexjamesmalcolm/poker-odds-machine`, or a faster bit-eval) and use your current heuristic. Log fallback rate — high fallback means you need more solved node types.

---

## 4. Abstraction / bucketing and EV cost

**Card abstraction (the offline aggregation of 1326 combos → N buckets):**
- **Equity-histogram + k-means with EMD** (Earth Mover's Distance) is the standard "potential-aware, imperfect-recall, distribution-aware" method — Ganzfried & Sandholm, AAAI 2014 ("Potential-Aware Imperfect-Recall Abstraction with EMD"). For each hand build a histogram over its next-street equity distribution; cluster with k-means under EMD. Implementations: `Jingho/Deepstack-for-Bucket`, `ChengTsang/Potential-Aware-Abstraction-In-Texas-Hold-em-Poker`.
- **Potential-aware** (histogram of future equity) beats **expected-hand-strength / E[HS]** (single equity scalar) on draw-heavy boards because it distinguishes "made 30% no-draw" from "30% with a nut-flush draw." E[HS²] (mean + variance) is a cheap middle ground.
- **Imperfect recall** (forget exact past buckets each street) gives strictly stronger play per bucket-count than perfect recall — you can afford far fewer buckets.
- **EV cost ballpark** (from the abstraction literature / Pluribus-era results): coarse abstractions (few hundred buckets/street) cost meaningful exploitability; but for a *heads-up single-spot* postflop tree, **8–12 potential-aware buckets per street** captures the large majority of EV, and going to ~50–60 buckets is near-lossless for practical purposes. The dominant EV loss in your system will come from **board subsetting and bet-size rounding**, not card bucketing — so spend the byte budget on more solved flops/sizes before more buckets.
- Pragmatic scheme if EMD/k-means is too heavy: hand-class buckets = {made-hand tier × draw flags} — e.g. {air, weak-pair, mid-pair, top-pair-weak-kicker, TPTK+, overpair, two-pair, set, straight/flush+} × {no-draw, gutshot, OESD, flush-draw, combo-draw}. ~8–16 classes, human-interpretable, cheap to compute at runtime, and it's the same function offline and online (essential for correctness).

---

## 5. WASM in the build step

You do **not** need WASM at runtime, but it's the cleanest way to run the Rust solver from a Node/Electron build pipeline without a separate toolchain at ship time:

- **`b-inary/wasm-postflop`** already compiles the postflop crate with **`wasm-pack build --target nodejs`** (nightly Rust + `wasm32-unknown-unknown` target). Build scripts pattern: `rustup run nightly wasm-pack build --out-dir pkg rust/...`. `wasm-pack build` emits a `pkg/` with `.wasm` + JS wrapper + `package.json` importable by Node.
- Two viable build-step architectures:
  - **(A) Native Rust batch binary** (simplest/fastest): a small Rust bin that loops your node configs × flop subset, solves, aggregates to buckets, writes compressed JSON/binary tables. Run once offline. No WASM needed. Recommended.
  - **(B) WASM module** called from a Node build script: same, but you drive solving from TS (`require('./pkg')`). Useful if the rest of your generator is TS. Slower than native, single-threaded unless you enable wasm threads (SharedArrayBuffer), so prefer (A) for the batch and reserve WASM only if you ever want to solve a *novel* off-tree spot at install time.
- WASM has 32-bit memory (≤4GB) and no rayon threads by default — fine for one flop at a time, not for giant multi-street trees. Keep trees shallow-per-solve.

---

## Recommended concrete pipeline

1. **Build-time generator (Rust bin, arch A):**
   - Preflop: run `robopoker` MCCFR (or ingest free solved charts) → emit `preflop.json` = `{stackBucket→seat→history→169×freqs}`.
   - Postflop: for each of ~8–12 node configs (SRP IP/OOP per relevant seat pair, 3-bet IP/OOP, 4-bet), set preflop-consistent ranges + pot/stack, loop the **184-flop probability-weighted subset**, solve to river with `b-inary/postflop-solver` using a fixed **geometric bet-size menu** (`33%,66%,e,a` + `2.5x` raises).
   - Aggregate `game.strategy()` combos → **~12 potential-aware (or made-hand×draw) buckets**; quantize freqs to `uint8`; write a packed binary table + a build-time `flop→subsetIndex` map over all 1,755 canonical flops.
2. **Ship** `preflop.json` + `postflop.bin` (single-digit MB) in the Electron app.
3. **Runtime TS:** boot-load tables into typed-array maps. Per decision: canonicalize board → subset index (array lookup); classify hand → bucket; snap bet to nearest tree size; index table → mixed freqs → hand to existing sampler. O(1), microseconds.
4. **Fallback:** any multiway / off-bucket-stack / far-off-tree-size / unsolved-nodetype / high-board-distance → existing Monte-Carlo path (`pokersolver` 7-card eval + MC rollout). Log fallback rate; add node configs where it's high.
5. **Validation:** re-solve a held-out flop, compare table-lookup action vs fresh solve to measure realized EV/exploitability loss; iterate bucket count and subset size against that metric.

**Net:** solver-quality preflop (exact charts) + near-solver postflop (subset + 12-bucket abstraction), zero runtime solving, decisions in µs, with the current MC engine as the safety net exactly where the tables don't reach.

---

### Sources
- [b-inary/postflop-solver (README)](https://github.com/b-inary/postflop-solver/blob/main/README.md) · [API docs](https://b-inary.github.io/postflop_solver/postflop_solver/) · [examples/basic.rs](https://github.com/b-inary/postflop-solver/blob/main/examples) · [wasm-postflop](https://github.com/b-inary/wasm-postflop) · [desktop-postflop](https://github.com/b-inary/desktop-postflop)
- [bupticybee/TexasSolver (console branch)](https://github.com/bupticybee/TexasSolver/tree/console) · [DeepWiki overview](https://deepwiki.com/bupticybee/TexasSolver) · [JSON dump size issue #52](https://github.com/bupticybee/TexasSolver/issues/52) · [TexasSolverGPU](https://github.com/bupticybee/TexasSolverGPU)
- [krukah/robopoker](https://github.com/krukah/robopoker) · [cfr crate](https://crates.io/crates/cfr)
- [Brown & Sandholm, Discounted Regret Minimization (DCFR)](https://arxiv.org/pdf/1809.04040) · [Depth-Limited Solving](https://arxiv.org/pdf/1805.08195)
- [Ganzfried & Sandholm, Potential-Aware Imperfect-Recall Abstraction with EMD (AAAI 2014, PDF)](https://www.cs.cmu.edu/~sandholm/potential-aware_imperfect-recall.aaai14.pdf) · [Deepstack-for-Bucket impl](https://github.com/Jingho/Deepstack-for-Bucket) · [ChengTsang potential-aware impl](https://github.com/ChengTsang/Potential-Aware-Abstraction-In-Texas-Hold-em-Poker)
- [1,755 isomorphic flops list (gist)](https://gist.github.com/dabd/5902296) · [GTO Wizard: poker subsets & abstractions (25/49/85/184)](https://blog.gtowizard.com/poker-subsets-and-abstractions/) · [Isomorphic (GTO Wizard glossary)](https://gtowizard.com/glossary/isomorphic/)
- [pokersolver (npm/Node 7-card eval)](https://www.npmjs.com/package/pokersolver) · [poker-odds-machine (MC)](https://github.com/emileindik/poker-odds-machine)
- [wasm-pack docs](https://rustwasm.github.io/docs/wasm-pack/)
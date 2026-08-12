/**
 * The 169 starting hands, strongest first.
 *
 * A range is naturally described as a fraction -- "this player enters 55 per
 * cent of pots" -- and turning that into actual cards needs an ordering to take
 * the top 55 per cent *of*. The engine had no such ordering: `ranges.ts` could
 * parse and expand a range written by hand, but nothing could construct one
 * from a number, so every villain was assigned a positional chart on the
 * assumption that they play correctly. Against a table where somebody enters
 * 78 per cent of pots that assumption is not a small error, it is the wrong
 * opponent entirely.
 *
 * Two orderings, because "strongest" depends on how many people are in the pot.
 *
 * Heads-up, high cards dominate: ace-king wins by making top pair against one
 * opponent often enough to outrank a middling pair. Multiway it inverts --
 * against three opponents a pair is already a made hand while ace-king still
 * has to improve and is drawing against more of everything. The two lists
 * disagree exactly where that reasoning says they should: Sklansky-Karlson puts
 * AKs and AKo ahead of QQ and JJ, and the multiway ordering pushes the pairs up
 * and the unpaired big cards down.
 *
 * This app plays six to nine handed and its recorded spots average five
 * opponents, so `VS_THREE_RANDOM` is the sensible default and the heads-up
 * ordering is here for short-handed pots.
 *
 * Transcribed from PokerTracker range-model files. The data is a ranking, not a
 * strategy -- no stack depth, no position, no bet sizing -- which is precisely
 * what makes it safe as the backbone for constructing ranges rather than as
 * advice about how to play them.
 */

/** Ranked strongest to weakest against a single random hand. */
export const SKLANSKY_KARLSON: readonly string[] = [
  'AA', 'KK', 'AKs', 'QQ', 'AKo', 'JJ', 'AQs', 'TT', 'AQo', '99', 'AJs', '88', 'ATs',
  'AJo', '77', '66', 'ATo', 'A9s', '55', 'A8s', 'KQs', '44', 'A9o', 'A7s', 'KJs', 'A5s',
  'A8o', 'A6s', 'A4s', '33', 'KTs', 'A7o', 'A3s', 'KQo', 'A2s', 'A5o', 'A6o', 'A4o', 'KJo',
  'QJs', 'A3o', '22', 'K9s', 'A2o', 'KTo', 'QTs', 'K8s', 'K7s', 'JTs', 'K9o', 'K6s', 'QJo',
  'Q9s', 'K5s', 'K8o', 'K4s', 'QTo', 'K7o', 'K3s', 'K2s', 'Q8s', 'K6o', 'J9s', 'K5o', 'Q9o',
  'JTo', 'K4o', 'Q7s', 'T9s', 'Q6s', 'K3o', 'J8s', 'Q5s', 'K2o', 'Q8o', 'Q4s', 'J9o', 'Q3s',
  'T8s', 'J7s', 'Q7o', 'Q2s', 'Q6o', '98s', 'Q5o', 'J8o', 'T9o', 'J6s', 'T7s', 'J5s', 'Q4o',
  'J4s', 'J7o', 'Q3o', '97s', 'T8o', 'J3s', 'T6s', 'Q2o', 'J2s', '87s', 'J6o', '98o', 'T7o',
  '96s', 'J5o', 'T5s', 'T4s', '86s', 'J4o', 'T6o', '97o', 'T3s', '76s', '95s', 'J3o', 'T2s',
  '87o', '85s', '96o', 'T5o', 'J2o', '75s', '94s', 'T4o', '65s', '86o', '93s', '84s', '95o',
  'T3o', '76o', '92s', '74s', '54s', 'T2o', '85o', '64s', '83s', '94o', '75o', '82s', '73s',
  '93o', '65o', '53s', '63s', '84o', '92o', '43s', '74o', '72s', '54o', '64o', '52s', '62s',
  '83o', '42s', '82o', '73o', '53o', '63o', '32s', '43o', '72o', '52o', '62o', '42o', '32o',
];

/** Ranked strongest to weakest against three random hands -- the multiway order. */
export const VS_THREE_RANDOM: readonly string[] = [
  'AA', 'KK', 'QQ', 'JJ', 'TT', '99', 'AKs', 'AQs', 'AKo', 'AJs', '88', 'ATs', 'AQo',
  'KQs', 'KJs', 'KTs', 'QJs', 'AJo', 'KQo', 'QTs', 'A9s', '77', 'ATo', 'JTs', 'KJo', 'A8s',
  'K9s', 'QJo', 'A7s', 'KTo', 'Q9s', 'A5s', '66', 'A6s', 'QTo', 'J9s', 'A9o', 'T9s', 'A4s',
  'K8s', 'JTo', 'K7s', 'A8o', 'A3s', 'Q8s', 'K9o', 'A2s', 'K6s', 'J8s', 'T8s', 'A7o', '55',
  'Q9o', '98s', 'K5s', 'Q7s', 'J9o', 'A5o', 'T9o', 'A6o', 'K4s', 'K8o', 'Q6s', 'J7s', 'T7s',
  'A4o', '97s', 'K3s', '87s', 'Q5s', 'K7o', '44', 'Q8o', 'A3o', 'K2s', 'J8o', 'Q4s', 'T8o',
  'J6s', 'K6o', 'A2o', 'T6s', '98o', '76s', '86s', '96s', 'Q3s', 'J5s', 'K5o', 'Q7o', 'Q2s',
  '33', 'J4s', '65s', 'J7o', 'T7o', 'K4o', '75s', 'T5s', 'Q6o', 'J3s', '95s', '87o', '85s',
  '97o', 'T4s', 'K3o', '54s', 'J2s', 'Q5o', '64s', '22', 'T3s', 'K2o', '74s', '76o', 'T2s',
  'Q4o', 'J6o', '84s', '94s', '86o', 'T6o', '53s', '96o', '93s', 'Q3o', 'J5o', '63s', '43s',
  '92s', '73s', '65o', 'Q2o', 'J4o', '83s', '75o', '52s', '85o', '82s', 'T5o', '95o', 'J3o',
  '62s', '54o', '42s', 'T4o', 'J2o', '72s', '64o', 'T3o', '32s', '74o', '84o', 'T2o', '94o',
  '53o', '93o', '63o', '43o', '92o', '73o', '83o', '52o', '82o', '42o', '62o', '72o', '32o',
];

/** The ordering to use for a pot with this many opponents in it. */
export function orderingFor(villains: number): readonly string[] {
  return villains <= 1 ? SKLANSKY_KARLSON : VS_THREE_RANDOM;
}

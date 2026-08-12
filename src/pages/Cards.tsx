import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, RefreshCw, Trash2 } from 'lucide-react';
import type { CardBookState, UnknownCardView } from '@shared/types';
import { Badge, Card, Empty, GhostButton, Meter, Page, PrimaryButton, Section } from '../components/common';
import { useModal } from '../state/ModalProvider';
import { useToast } from '../state/ToastProvider';
import { cls } from '../utils/format';

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const SUITS: Array<{ id: string; glyph: string; label: string; red: boolean }> = [
  { id: 'c', glyph: '♣', label: 'Clubs', red: false },
  { id: 'd', glyph: '♦', label: 'Diamonds', red: true },
  { id: 'h', glyph: '♥', label: 'Hearts', red: true },
  { id: 's', glyph: '♠', label: 'Spades', red: false },
];

const EMPTY: CardBookState = {
  ranksKnown: 0,
  suitsKnown: 0,
  complete: false,
  missingRanks: RANKS,
  missingSuits: SUITS.map((s) => s.id),
  unknown: [],
};

/**
 * Teaching the app the deck.
 *
 * The client draws its cards as vector art with no text in them, so a card
 * cannot be read — only recognised. What keeps this short is that the rank
 * glyph and the suit pip are separate shapes: seventeen answers (thirteen
 * ranks, four suits) cover all fifty-two cards, including combinations that
 * never came up while teaching.
 *
 * Which is why, for almost everyone, this page has nothing to do. The
 * fingerprints are hashes of the client's own path data and so are identical
 * for everyone looking at the same client — a book ships with the app and the
 * deck is readable on the first hand. This page is the fallback: it is what
 * happens when the client changes its artwork, and it fills the gap one card
 * at a time rather than making the whole app wait.
 *
 * The card is shown at the size it appears in the client, because that is the
 * question: "which card is this?" — not "which card do you think we meant?"
 */
export function Cards() {
  const toast = useToast();
  const modal = useModal();
  const [state, setState] = useState<CardBookState>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(true);
  const [connected, setConnected] = useState(false);

  const refresh = useCallback(async () => {
    const res = await window.krypt.cards.state();
    if (res.ok && res.data) setState(res.data);
  }, []);

  /**
   * While this page is open, watch the table and collect faces.
   *
   * Cards are on screen for a couple of seconds at a time and there are
   * seventeen shapes to find, so asking someone to catch each one by pressing
   * a button is the wrong way round. Play normally instead: the queue fills
   * itself and you answer whenever you like.
   *
   * The interval is deliberately not tied to the engine's auto-watch — this
   * only harvests fingerprints, it never solves or clicks.
   */
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async (): Promise<void> => {
      try {
        const res = watching ? await window.krypt.cards.collect() : await window.krypt.cards.state();
        if (!alive) return;
        if (res.ok && res.data) {
          setState(res.data);
          if (watching) setConnected((res.data as { watching?: boolean }).watching === true);
        }
      } finally {
        // Chained rather than setInterval: a slow read must not stack up
        // requests behind itself while the table is mid-animation.
        if (alive) timer = setTimeout(() => void tick(), watching ? 1200 : 3000);
      }
    };

    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [watching]);

  const teach = async (key: string, card: string): Promise<void> => {
    setBusy(true);
    try {
      const res = await window.krypt.cards.teach(key, card);
      if (res.ok && res.data) {
        setState(res.data);
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const forget = async (): Promise<void> => {
    const confirmed = await modal.confirm({
      title: 'Clear the card book?',
      body:
        'This clears the book that ships with the app as well as anything you have taught, and it does not come back — ' +
        'all seventeen shapes have to be taught again before a hand can be read. Worth doing if the client has changed ' +
        'its cards and the app is naming them wrongly; not otherwise.',
      confirmLabel: 'Clear',
      destructive: true,
    });
    if (!confirmed) return;
    const res = await window.krypt.cards.forget();
    if (res.ok && res.data) {
      setState(res.data);
      toast.success(res.message);
    }
  };

  const learned = state.ranksKnown + state.suitsKnown;

  return (
    <Page
      title="Cards"
      subtitle="Recognised by shape rather than read. The deck ships with the app — this is where anything it does not recognise ends up."
      actions={
        <>
          <GhostButton onClick={() => setWatching((w) => !w)}>
            {watching ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {watching ? 'Watching' : 'Paused'}
          </GhostButton>
          <GhostButton onClick={() => void refresh()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </GhostButton>
          <GhostButton onClick={() => void forget()}>
            <Trash2 className="h-4 w-4" />
            Clear book
          </GhostButton>
        </>
      }
    >
      {!state.complete && (
        <Card className="mb-6 border-krypt-purple/25">
          <div className="flex items-start gap-3">
            <span
              className={cls(
                'mt-1 h-2 w-2 flex-shrink-0 rounded-full',
                watching && connected ? 'bg-emerald-400 animate-pulse-slow' : 'bg-krypt-muted/50',
              )}
            />
            <div className="text-sm text-krypt-muted leading-relaxed">
              <span className="font-semibold text-white">Just play.</span>{' '}
              {watching && connected
                ? 'This page is watching the table and collecting card faces as they appear — deal a few hands and they will show up below. Answer them whenever you like; the app only needs each shape once.'
                : watching
                  ? 'Waiting for a table — connect on the Browser page and sit down, then play a few hands. Faces will collect here on their own.'
                  : 'Watching is paused, so nothing new will be collected. Turn it back on to keep filling the queue while you play.'}
            </div>
          </div>
        </Card>
      )}

      <Section title="Progress">
        <Card>
          <div className="flex items-end justify-between gap-4 mb-3">
            <div>
              <div className="text-2xl font-bold text-white">
                {learned}
                <span className="text-krypt-muted text-base font-medium"> / 17</span>
              </div>
              <div className="text-xs text-krypt-muted mt-1">
                {state.complete
                  ? 'All 52 cards are readable — nothing to do here.'
                  : `${state.ranksKnown}/13 ranks and ${state.suitsKnown}/4 suits known.`}
              </div>
            </div>
            {state.complete && <Badge tone="success">Deck complete</Badge>}
          </div>
          <Meter value={learned / 17} />

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-krypt-muted mb-2">Ranks</div>
              <div className="flex flex-wrap gap-1.5">
                {RANKS.map((r) => (
                  <span
                    key={r}
                    className={cls(
                      'flex h-7 w-7 items-center justify-center rounded-lg border text-xs font-bold',
                      state.missingRanks.includes(r)
                        ? 'border-white/10 bg-white/5 text-krypt-muted'
                        : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
                    )}
                  >
                    {r}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-krypt-muted mb-2">Suits</div>
              <div className="flex flex-wrap gap-1.5">
                {SUITS.map((s) => (
                  <span
                    key={s.id}
                    className={cls(
                      'flex h-7 w-7 items-center justify-center rounded-lg border text-sm',
                      state.missingSuits.includes(s.id)
                        ? 'border-white/10 bg-white/5 text-krypt-muted'
                        : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
                    )}
                  >
                    {s.glyph}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </Section>

      <Section
        title="Waiting to be named"
        description="Card faces the app has seen but cannot identify yet. It stops rather than guessing."
      >
        {state.unknown.length === 0 ? (
          <Empty
            title={state.complete ? 'Nothing to teach' : 'No card faces collected yet'}
            message={
              state.complete
                ? 'Every rank and suit is in the book. New cards resolve on their own.'
                : watching && connected
                  ? 'Watching the table now. Play a hand — your hole cards and the flop will land here as soon as they are dealt.'
                  : 'Connect on the Browser page and sit at a table, then leave this page open while you play.'
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {state.unknown.map((u) => (
              <UnknownCardCard key={u.key} card={u} disabled={busy} onTeach={(c) => void teach(u.key, c)} />
            ))}
          </div>
        )}
      </Section>
    </Page>
  );
}

function UnknownCardCard({
  card,
  onTeach,
  disabled,
}: {
  card: UnknownCardView;
  onTeach: (card: string) => void;
  disabled: boolean;
}) {
  const [rank, setRank] = useState<string | null>(null);
  const [suit, setSuit] = useState<string | null>(null);

  return (
    <Card>
      <div className="flex items-start gap-4">
        {/* The actual face from the client, at roughly its real size. */}
        <img
          src={card.svgDataUri}
          alt="Unidentified card"
          className="h-24 w-auto flex-shrink-0 rounded-lg bg-white shadow-krypt-card"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {card.rankKnown && <Badge tone="success">rank known</Badge>}
            {card.suitKnown && <Badge tone="success">suit known</Badge>}
            {card.count > 1 && <Badge>seen {card.count}×</Badge>}
          </div>
          <div className="mt-2 text-xs text-krypt-muted truncate">{card.source}</div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1">
        {RANKS.map((r) => (
          <button
            key={r}
            onClick={() => setRank(r)}
            className={cls(
              'h-7 w-7 rounded-lg border text-xs font-bold transition',
              rank === r
                ? 'border-krypt-purple/60 bg-krypt-gradient text-white shadow-krypt-glow'
                : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
            )}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {SUITS.map((s) => (
          <button
            key={s.id}
            onClick={() => setSuit(s.id)}
            title={s.label}
            className={cls(
              'h-7 w-9 rounded-lg border text-sm transition',
              suit === s.id
                ? 'border-krypt-purple/60 bg-krypt-gradient text-white shadow-krypt-glow'
                : cls('border-white/10 bg-white/5 hover:bg-white/10', s.red ? 'text-rose-300' : 'text-white/80'),
            )}
          >
            {s.glyph}
          </button>
        ))}
      </div>

      <PrimaryButton
        className="mt-4 w-full"
        disabled={disabled || !rank || !suit}
        onClick={() => rank && suit && onTeach(`${rank}${suit}`)}
      >
        {rank && suit ? `This is the ${rank}${SUITS.find((s) => s.id === suit)?.glyph}` : 'Pick a rank and a suit'}
      </PrimaryButton>
    </Card>
  );
}

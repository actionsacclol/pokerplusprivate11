import { useState } from 'react';
import { LifeBuoy, Loader2 } from 'lucide-react';
import { Card, GhostButton, TextInput } from './common';
import { useToast } from '../state/ToastProvider';

/**
 * One button that packs what a reader problem needs into a zip.
 *
 * On two pages — Any Site, where a site that will not read is discovered, and
 * Settings, where people look for "send my data" — so it is a component rather
 * than a card written twice. The note is the one thing the app cannot work out
 * for itself: which site this is and what the user saw.
 */
export function ReportProblem({ className }: { className?: string }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await window.krypt.app.reportProblem(note.trim());
      if (res.ok) {
        toast.success(res.message || 'Report saved.');
        if (res.data) setNote('');
      } else toast.error(res.message || 'Could not build the report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className={className}>
      <div className="text-sm font-medium text-white">Report a problem</div>
      <p className="mt-1 text-sm text-krypt-muted leading-relaxed">
        Saves one zip to send in: the app log, how setup and reading went on each site, a few pictures of the table
        window (only taken while nothing else is over it), your site profiles, and your most recent sessions in full. Your licence, AI keys and AI Access token
        are left out. Nothing is uploaded — you choose where the file goes and who gets it. The pictures and sessions
        do show your cards, stack and screen name.
      </p>
      <div className="mt-3 flex items-center gap-2">
        <TextInput
          value={note}
          onChange={setNote}
          onEnter={() => void send()}
          placeholder="Which site, and what went wrong?"
          className="flex-1"
          disabled={busy}
        />
        <GhostButton onClick={() => void send()} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LifeBuoy className="h-4 w-4" />}
          Save report
        </GhostButton>
      </div>
    </Card>
  );
}

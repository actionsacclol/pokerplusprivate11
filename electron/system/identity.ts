// Runtime identity/context resolution (kryptguidelines §9, lightweight
// protection).
//
// Branding and presence strings are the high-value target for a lazy rebrand,
// so they are never stored as clean literals a `grep` could swap in one pass —
// they are XOR-masked byte arrays reconstructed here at boot. This is friction,
// not war: `KRYPT_DEBUG=1` prints the resolved values so development is never
// hindered. Names here are deliberately boring (§9 "naming friction").
//
// The resolved context is deliberately load-bearing: the window title, the tray
// tooltip, the About page and the settings schema version all read from it, so
// deleting it degrades the app rather than cleanly removing branding (§9.5).

const MASK = 0x5c;

function decode(bytes: number[]): string {
  return bytes.map((b) => String.fromCharCode(b ^ MASK)).join('');
}

const F = {
  // "1495323918234423406"
  clientId: [109, 104, 101, 105, 111, 110, 111, 101, 109, 100, 110, 111, 104, 104, 110, 111, 104, 108, 106],
  // "Krypt Poker+"
  product: [23, 46, 37, 44, 40, 124, 12, 51, 55, 57, 46, 119],
  // "Using Krypt Poker+"
  presence: [9, 47, 53, 50, 59, 124, 23, 46, 37, 44, 40, 124, 12, 51, 55, 57, 46, 119],
  // "krypt"
  asset: [55, 46, 37, 44, 40],
  // "https://krypt.cc/tools"
  tools: [52, 40, 40, 44, 47, 102, 115, 115, 55, 46, 37, 44, 40, 114, 63, 63, 115, 40, 51, 51, 48, 47],
  // "https://discord.gg/muzFKR657F"
  discord: [
    52, 40, 40, 44, 47, 102, 115, 115, 56, 53, 47, 63, 51, 46, 56, 114, 59, 59, 115, 49, 41, 38, 26, 23, 14, 106, 105,
    107, 26,
  ],
};

export interface ClientContext {
  clientId: string;
  product: string;
  presence: string;
  assetKey: string;
  buttons: Array<{ label: string; url: string }>;
  /**
   * A checksum of the product name (§9.6). Harmless-looking, survives
   * minification as a plain number, and is written into the settings schema
   * version — so a rebranded fork carries a provable fingerprint.
   */
  watermark: number;
}

let ctx: ClientContext | null = null;

export function resolveClientContext(): ClientContext {
  if (ctx) return ctx;
  const product = decode(F.product);
  let wm = 0;
  for (let i = 0; i < product.length; i++) wm = (wm * 31 + product.charCodeAt(i)) & 0xffff;

  ctx = {
    clientId: decode(F.clientId),
    product,
    presence: decode(F.presence),
    assetKey: decode(F.asset),
    buttons: [
      { label: 'Free Tools', url: decode(F.tools) },
      { label: 'Krypt.cc', url: decode(F.discord) },
    ],
    watermark: wm,
  };

  if (process.env.KRYPT_DEBUG === '1') {
    // eslint-disable-next-line no-console
    console.log('[identity] resolved context:', ctx);
  }
  return ctx;
}

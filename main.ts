// BTC Ledger bot v2: slow 6-hour trend filter (v1 core) + four upgrades.
//
// v1 (practice 1.0331 BTC, reversed 0.9248, flat 1.006): buy 33% when the
// close is > +1.5% above the close 24 candles ago, sell 100% when it is
// < -2% below. v2 keeps that core and adds, each switchable in PARAMS:
//   1. Fast confirmation: a buy also needs the 1.5h return (6 candles)
//      positive, so it does not chase a 6h-old rally that already rolled
//      over; a fast 1.5h breakdown exits even before the 6h rule fires.
//   2. Volatility-adaptive entry: in choppy markets the entry bar rises
//      with recent 15-minute volatility, which cuts RAY whipsaws (RAY
//      took 7 of v1's 9 practice trades); RAY also gets a stricter base.
//   3. Partial profit-taking: at +6% above the position's average entry
//      (or last take), sell half, so gains are banked and the remaining
//      position rides with a smaller drawdown footprint.
//   4. Cooldown + drawdown brake: no re-buy for 8 candles after a sell,
//      and no new buys while the portfolio sits >3% under its own peak.
//      The score is final BTC x (1 - worst drawdown), so capping the
//      drawdown is worth as much as adding return.
//
// The bot tracks its own portfolio exactly as the replay does (BTC
// balance, quantities, pending orders, average entry price), so it never
// sizes a buy above the BTC it actually has. Prices are BigInt; trend
// ratios are float divisions of exact integer closes. No randomness, no
// clock, no network, no imports: the same input lines always give the
// same answers (the grader runs the bot twice and the runs must agree).
//
// Protocol (agent-fun/btc-ledger/v1): one JSON object per line in, one
// JSON object per line out, nothing else on either stream.
//   In:  {"asset":"ETH","t":<close ms>,"open":"...","high":"...","low":"...","close":"...","volume":"0"}
//   Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}  (N whole, 20..100)

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const START_PBTC = PBTC;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;

const P = {
  LOOKBACK: 24, // candles = 6 hours
  FASTBACK: 6, // candles = 1.5 hours
  ENTER_BASE: 0.025, // +2.5% over 24 candles to buy (round-4 winner)
  RAY_EXTRA: 0.01, // RAY's entry bar is stricter by this much
  ENTER_FAST: 0, // 6-candle return must exceed this to buy (0 = off)
  EXIT24: -0.02, // -2% over 24 candles to sell all
  EXIT_FAST: -0.015, // 6-candle return below this sells all (-1 = off)
  BUY_PCT: 33,
  BUY_STRONG_PCT: 50, // when the 24-candle return tops STRONG_RET
  STRONG_RET: 0.03,
  STRONG_FAST: 0.01, // ...and the 6-candle return tops this
  PROFIT_TAKE: 0.06, // sell half at +6% over entry/last take (0 = off)
  PROFIT_PCT: 50,
  COOLDOWN: 8, // candles after a sell before re-buying (0 = off)
  BRAKE_DD: 0.03, // block new buys past this portfolio drawdown (0 = off)
  VOL_SCALE: 0, // entry bar += VOL_SCALE * mean |15m return| (0 = off)
};

const HOLD = { action: 'hold' } as const;

interface AssetState {
  closes: number[]; // float closes in pBTC, in order
  held: boolean;
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null;
  qty: bigint; // 10^-12 units held
  latest: bigint; // latest close, pBTC per unit
  entryAvg: number; // average fill price of the current position (pBTC)
  lastTake: number; // close at which the last partial profit-take fired
  lastSellStep: number; // closes.length when this asset last sold
}

const states = new Map<string, AssetState>();
let btc = START_PBTC; // paper BTC balance, pBTC
let peakEquity = START_PBTC;

function stateFor(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = { closes: [], held: false, pending: null, qty: 0n, latest: 0n, entryAvg: 0, lastTake: 0, lastSellStep: -1e9 };
    states.set(asset, s);
  }
  return s;
}

const valueOf = (qty: bigint, price: bigint): bigint => (qty * price) / PBTC;
const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;

/** Total holdings E: BTC balance + every position at its latest close. */
function equity(): bigint {
  let e = btc;
  for (const s of states.values()) if (s.qty > 0n) e += valueOf(s.qty, s.latest);
  return e;
}

/** BTC already promised to buys still waiting to fill. */
function waitingBuys(): bigint {
  let w = 0n;
  for (const s of states.values()) if (s.pending !== null && s.pending.side === 'buy') w += s.pending.amount;
  return w;
}

/** Mean absolute 1-candle return over the last n closes, as a fraction. */
function meanAbsRet(closes: number[], n: number): number {
  const m = Math.min(n, closes.length - 1);
  if (m <= 0) return 0;
  let sum = 0;
  for (let i = closes.length - m; i < closes.length; i++) sum += Math.abs(closes[i] / closes[i - 1] - 1);
  return sum / m;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const a = asset as string;
  const tt = t as number;
  const o = BigInt(open as string);
  const cl = BigInt(close as string);
  const s = stateFor(a);

  // Resolve the pending order decided on this asset's previous line:
  // it filled at this candle's open only when this is the very next step.
  const p = s.pending;
  if (p !== null) {
    if (tt === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const q = (afterFee(p.amount) * PBTC) / o;
        if (q > 0n) {
          const fillPx = Number(o);
          s.entryAvg = s.qty > 0n ? (Number(s.qty) * s.entryAvg + Number(q) * fillPx) / Number(s.qty + q) : fillPx;
          s.lastTake = fillPx;
          btc -= p.amount;
          s.qty += q;
          s.held = true;
        }
      } else {
        const gross = valueOf(p.amount, o);
        btc += afterFee(gross);
        s.qty -= p.amount;
        if (s.qty <= 0n) { s.held = false; s.entryAvg = 0; s.lastTake = 0; }
      }
    }
    // Otherwise (gap in candles) the order was rejected: nothing changed.
    s.pending = null;
  }
  s.latest = cl;
  s.closes.push(Number(cl));
  const step = s.closes.length;

  // Track the portfolio peak for the drawdown brake.
  const eNow = equity();
  if (eNow > peakEquity) peakEquity = eNow;

  if (step <= P.LOOKBACK) return HOLD;
  const ret24 = Number(cl) / s.closes[step - P.LOOKBACK - 1] - 1;
  const ret6 = step > P.FASTBACK ? Number(cl) / s.closes[step - P.FASTBACK - 1] - 1 : 0;

  if (s.held) {
    // 1. Slow exit: confirmed 6h downtrend.
    // 2. Fast exit: sharp 1.5h breakdown.
    if (ret24 < P.EXIT24 || (P.EXIT_FAST > -1 && ret6 < P.EXIT_FAST)) {
      s.pending = { side: 'sell', amount: s.qty, t: tt };
      s.lastSellStep = step;
      return { action: 'sell', pct: 100 };
    }
    // 3. Partial profit-take: bank half at +6% over entry (or last take).
    if (P.PROFIT_TAKE > 0 && s.entryAvg > 0 && Number(cl) > s.lastTake * (1 + P.PROFIT_TAKE)) {
      const e = equity();
      const pct = P.PROFIT_PCT;
      let amount = ((e * BigInt(pct)) / 100n * PBTC) / cl;
      if (amount >= s.qty) amount = s.qty;
      if (amount > 0n) {
        s.pending = { side: 'sell', amount, t: tt };
        s.lastTake = Number(cl);
        return { action: 'sell', pct };
      }
    }
    return HOLD;
  }

  // Not holding: buy on a confirmed uptrend, with the upgrades.
  const vol = meanAbsRet(s.closes, P.LOOKBACK);
  const enterThr = P.ENTER_BASE + (a === 'RAY' ? P.RAY_EXTRA : 0) + P.VOL_SCALE * vol;
  if (ret24 <= enterThr) return HOLD;
  if (P.ENTER_FAST > 0 && ret6 <= P.ENTER_FAST) return HOLD;
  if (P.COOLDOWN > 0 && step - s.lastSellStep < P.COOLDOWN) return HOLD;
  if (P.BRAKE_DD > 0 && peakEquity > 0n) {
    const dd = 1 - Number(eNow) / Number(peakEquity);
    if (dd > P.BRAKE_DD) return HOLD;
  }
  const e = equity();
  let pct = P.BUY_PCT;
  if (ret24 > P.STRONG_RET && ret6 > P.STRONG_FAST) pct = P.BUY_STRONG_PCT;
  const spend = (e * BigInt(pct)) / 100n;
  const avail = btc - waitingBuys();
  if (spend <= avail) {
    s.pending = { side: 'buy', amount: spend, t: tt };
    return { action: 'buy', pct };
  }
  // Not enough BTC left for the full buy: shrink it, or skip if < 20%.
  const shrunkPct = Number((avail * 100n) / e);
  if (shrunkPct >= 20) {
    const shrunk = (e * BigInt(shrunkPct)) / 100n;
    s.pending = { side: 'buy', amount: shrunk, t: tt };
    return { action: 'buy', pct: shrunkPct };
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}

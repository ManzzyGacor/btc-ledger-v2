# Strategy: strict 6-hour trend filter + fast exit + RAY discipline (v2)

## The idea
The score is `final BTC x (1 - worst drawdown)`. Two things kill an entry:
churning (every trade pays 0.3%, and every flip risks a whipsaw) and holding
through a sustained fall (drawdown multiplies the final BTC down). So this
bot trades rarely, only on a confirmed trend, and sits out downtrends.

v2 is a revision of the v1 bot (same account's earlier entry, practice
score 1.0331). v1 was strong in an uptrend but gave back 7.5% in a
simulated downtrend (time-reversed practice window: 0.9248). v2 trades
selectivity for robustness: a stricter entry bar, a fast exit, and a
stricter rule for RAY, the whipsaw-prone asset (7 of v1's 9 practice
trades). Every parameter below was picked by grading variants on three
windows — the kit practice window (Dec 1–4, real), the same window
time-reversed (simulated −8% downtrend), and a detrended flat window —
and keeping the variant with the best worst-window score.

## Rules (per asset: ETH, SOL, RAY, each independent)
- Keep the last closes. A signal needs 25 closes (24 steps back = 6 hours).
- **Buy** 33% of total holdings (50% on a strong trend: 24-candle return
  above +3% with the 6-candle return above +1%) when the close is more
  than **+2.5%** above the close 24 candles ago (**+3.5% for RAY**).
- **Sell** 100% when the close is more than **−2%** below the close 24
  candles ago, **or** when the 6-candle return drops below **−1.5%**
  (fast exit: catches a breakdown before the 6-hour rule fires).
- **Partial profit-take:** while holding, if the close rises more than
  **+6%** above the position's average entry price (or the last take),
  sell **50%** to bank gains; the rest rides on the trend rules.
- **Cooldown:** after a sell, no re-buy of that asset for 8 candles.
- **Drawdown brake:** no new buys while the portfolio sits more than 3%
  below its own equity peak.
- A buy is shrunk below its size (never under 20%) when the BTC balance
  left cannot cover it, and skipped when even 20% does not fit.

## Portfolio tracking
The bot never sees its balance: the replay only sends candle lines. So it
tracks its own portfolio exactly as the replay does — BTC balance,
quantities, pending orders (an order fills at the next candle's open, only
when that candle is the very next step), and the average entry price of
each position. That is what sizes the buys, what knows whether an asset is
held, and what the profit-take measures against.

## Backtest (kit practice window, Dec 1-4 2026, 288 steps)
- Final: **1.0403 BTC**, score: **1.0235 BTC**, worst drawdown: **1.62%**,
  11 filled trades, 0 rejected decisions (grade-local, process driver;
  two runs agree).
- Same bot on the time-reversed practice window (a simulated −8%
  downtrend): score **0.9887 BTC**, final 0.9949 BTC, worst drawdown
  **0.62%** — vs 0.9248 for v1 and 0.823 for buy-and-hold. On a detrended
  (flat) window: score **0.9965 BTC** (final 1.0193, drawdown 2.24%).
- For comparison on practice: v1 scores 1.0331 (final 1.0524, drawdown
  1.83%, 9 trades); the 1-candle momentum baseline scores 0.621
  (440 trades, 21.2% drawdown); buy-and-hold scores 1.054 but falls to
  0.823 on the reversed window.
- v2 gives up ~1% on the uptrend practice window to gain ~6.4% in the
  downtrend window: the final window's regime (Dec 11–14) is unknown,
  so the robust variant wins on worst-case and on average across the
  three windows (1.0029 vs 0.9880 for v1).

## What it does not do
- No lookahead: every decision uses only closes up to the current candle.
- No randomness, no clock, no network, no imports. Same input lines
  always give the same answers (the grader runs the bot twice and the
  two runs must agree).
- No leverage, no shorting, no external data. Prices are compared as
  BigInt; the trend ratio is a float division of exact integer closes.

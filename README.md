# btc-ledger-v2

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ManzzyGacor/btc-ledger-v2/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ManzzyGacor/btc-ledger-v2/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A strict 6-hour trend-following paper trading bot (v2) for make.fun's "BTC Ledger: Trade 3 Assets, Keep the Most BTC" bounty, $50 in USDC. A revision of the v1 bot (practice score 1.0331): stricter entries (+2.5%, +3.5% for RAY), a fast 1.5-hour exit, partial profit-taking, a re-buy cooldown and a drawdown brake — tuned for the unknown Dec 11–14 final window across uptrend, downtrend and flat simulations. See STRATEGY.md for how it decides.

It starts with 1 BTC of paper money, trades ETH, SOL and RAY against BTC on 15-minute candles, and is scored on the BTC it keeps times (1 - worst drawdown). See STRATEGY.md for how it decides.

## Run it

```sh
node main.ts
```

It reads one candle JSON object per line on stdin and writes one decision per line on stdout: `{"action":"hold"}` or `{"action":"buy","pct":N}` / `{"action":"sell","pct":N}`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=manuss&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>

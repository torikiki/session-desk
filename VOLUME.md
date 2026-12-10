# Same-time volume checker

Run the calculation checks with `node --test tests/volume.test.cjs`.

The checker uses the instrument's own MT5 feed. Explicit `tick_volume` or `tickvol` columns are labelled broker tick volume, `real_volume` is labelled exported traded volume, and an ambiguous `volume` column remains unspecified. Broker tick counts are not futures contracts.

The ratio divides the target candle's volume by the arithmetic mean for the same broker-clock slot in 14 previous trading sessions. It excludes the target day, skips absent slots and invalid volumes, and never reports a 14-session ratio from a smaller sample. Zero current volume is valid; a zero mean is not divisible. Stale data suppresses the ratio.

The finest supplied timeframe with a complete baseline is selected by default. A user's explicit choice is retained per instrument. With the current export (400 bars each of D1, H4, H1 and M15), H1 has enough history while M15 generally has about four sessions. M5 and M30 buttons are disabled until their series are supplied.

The final exported bar is conservatively considered forming unless a matching summary explicitly identifies it as closed. Forming comparisons require M1 bars from the same feed and volume type, with contiguous data through the same completed minute in all 14 sessions. The partially exported final M1 bar is excluded. Without adequate M1 history the UI compares the last completed parent candle and says so. It never extrapolates partial volume linearly.

To enable shorter comparisons, increase history in the existing MT5 exporter and retain the same bundle/upload workflow:

| Series | Suggested minimum exported bars |
| --- | ---: |
| M15 | 2,000 |
| M5 | 6,000 |
| M1, for forming-candle comparisons | 30,000 |

Keep `time`, `close`, and `tick_volume` (or `real_volume`) in each CSV, with standard `SYMBOL_M5_RSI.csv` / `SYMBOL_M1_RSI.csv` bundle section names. Keep the existing D1, H4, H1, M15, summary and calendar sections. The exact available session count, rather than a bar-count assumption, determines readiness. No exporter source is held in this repository; these changes must be made to the running exporter.

Times currently match the broker wall clock because historical UTC offsets are not exported. The checker does not claim to adjust historical New York market-open slots for daylight saving. To support that accurately, export per-bar UTC timestamps or a documented historical broker timezone before changing the matching rule.

The compact alignment strip requires price/MA direction and RSI above/below 50 to agree on H4 and H1. Opposing M15 RSI or slope is flagged separately. Missing M5 data remains unavailable. The original weighted structure score, timeframe matrix, daily/weekly ranges, event calendar, levels, Asian range and COT positioning remain in place. Nearby level cards use M15 ATR when available, otherwise H1 or D1; the full ladder continues to use D1 ATR and labels it explicitly.

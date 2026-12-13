# Same-time volume checker

Run the calculation checks with `node --test tests/volume.test.cjs`.

The checker uses the instrument's own MT5 feed. Explicit `tick_volume` or `tickvol` columns are labelled broker tick volume, `real_volume` is labelled exported traded volume, and an ambiguous `volume` column remains unspecified. Broker tick counts are not futures contracts.

The ratio divides the target candle's volume by the arithmetic mean for the same broker-clock slot in 14 previous trading sessions. It excludes the target day, skips absent slots and invalid volumes, and never reports a 14-session ratio from a smaller sample. Zero current volume is valid; a zero mean is not divisible. Stale data pauses live comparisons. A labelled snapshot can show the last confirmed candle and its own historical comparison. A clock mismatch withholds the ratio.

The checker prefers the finest timeframe with a complete baseline and remembers a manual selection. It uses live MT5 candles for its target. It can derive M30 from adjacent M15 bars. M5 requires a live M5 series.

Service 1.42 can supply matched M5 volume counts in the bundle for the latest two broker-hour slots. The rank counts strictly lower volumes among 14 unique matches. Ties are excluded. For a short tick-volume baseline, the website calls the JWT-verified Supabase Edge Function in `supabase/functions/volume-baseline/index.js`. For one instrument and broker-clock interval, the function returns up to 14 prior session volumes within the preceding 45 calendar days. It reads the existing history CSVs on the server. It prefers native bars and can sum contiguous finer bars. The website merges results by timestamp, preferring live-bundle values on overlap. Storage policies and the MT5 uploader need no changes.

Forming comparisons use complete M1, M5 or M15 sub-bars from the live feed. Each sample covers the same elapsed interval. A missing current interval or insufficient matching prior sessions falls back to the last completed candle. The last exported sub-bar is conservatively excluded. The arithmetic mean and ratio are shown only with 14 valid samples. An unavailable archive leaves the live-bundle comparison available.

Times currently match the broker wall clock because historical UTC offsets are not exported. The checker does not claim to adjust historical New York market-open slots for daylight saving. To support that accurately, export per-bar UTC timestamps or a documented historical broker timezone before changing the matching rule.

The compact alignment strip requires price/MA direction and RSI above/below 50 to agree on H4 and H1. Opposing M15 RSI or slope is flagged separately. Missing M5 data remains unavailable. The original weighted structure score, timeframe matrix, daily/weekly ranges, event calendar, levels, Asian range and COT positioning remain in place. Nearby level cards use M15 ATR when available, otherwise H1 or D1; the full ladder continues to use D1 ATR and labels it explicitly.

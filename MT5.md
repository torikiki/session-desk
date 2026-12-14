# Session Desk · MT5 setup

The existing dashboard works with older exports. The setup below enables the five-minute view, timestamp diagnostics and rolling samples. It requires the separately supplied SessionDeskService_1.43.mq5 file.

1. In MT5, keep a private copy of the running service's inputs, including its symbol list, cloud settings and any non-default folders. The service uses the same upload destination. Keep the existing cloud key private.
2. Use **File → Open Data Folder → MQL5 → Services**. Put the new source file there. Open it in MetaEditor and compile with F7. Keep the former version available until the new one works.
3. In MT5 Navigator, refresh **Services**. Stop the old Session Desk instance before starting 1.43 so only one service updates the bundle. Restore your inputs, including the cloud URL, key, bucket and enabled cloud upload. Retain the existing WebRequest and DLL settings for this service. The default instrument list is EURUSD.i, SPX500, NDX100, XAUUSD and USOUSD. Match broker spellings exactly.
4. Keep **InpMatchHistory** enabled for automatic M5 volume and M15 movement samples. **InpSessionEndHour** defaults to 23 in broker time. Adjust this to change the study end. The time shown on the site uses Rome time. Existing history files remain untouched.
5. Check the Experts log for the version, export count and upload success. The normal five-market count is 25. Allow at least two refresh cycles for the first upload and history requests. Look for **M5 in bundle 5/5** and **cloud upload is working** in the log. Check for **MT5 1.43** and **M5 included** in the website header. If M5 is still missing, open that symbol's M5 chart to load history and check the Experts log for the symbol, bar count and error. The service retries missing data automatically.
6. If needed, stop the new instance and restart the earlier one with the saved inputs. No archive or database changes are needed to roll back the terminal.

The exporter includes broker schedule state, quote time, export time and calendar status. Weekend detection on older exports is an estimate. A successful file read alone cannot establish that quotes are current. The dashboard never constructs M5 prices from longer candles.

## When all five markets are missing M5

If the site also reports **MT5 version unknown**, check which terminal and service are uploading. Even when M5 history is unavailable, 1.43 writes its version into every other timeframe. An older instance on another terminal or VPS can overwrite the same cloud file. The website reads the cloud bundle, so local CSVs alone cannot update it.

If the site reports **MT5 1.43** and a symbol is missing, check the per-symbol message in Experts. The service retries a failed large M5 read with 89 bars and refreshes the CSV when the available history grows. The live M5 file is independent of the optional history samples.

## What the dashboard calculates

The watchlist uses 4H bias, 1H context, the 15m momentum check and 5m timing. A check on M15 means no veto, even for bearish alignment. The separate structure score remains under the indicator table.

The move study starts at the displayed M15 open. It includes the opening candle and ends before the configured broker-hour boundary. It uses up to 60 previous complete weekday sessions from 150 calendar days and displays medians and frequencies only after 20 sessions. Threshold buttons change the distance per instrument. Prices can reach both thresholds during the same window. Times are matched by broker clock across historical sessions. No per-bar historical UTC offset is available.

The session-moves function returns a compact list of dated excursions from the existing M15 archive. Service 1.43 adds recent samples, including for instruments with no prior upload. Matching dates are counted once. Only the expanded symbol requests archive data. The existing volume-baseline function remains in use for volume.

Level interactions use confirmed M15 bars since broker midnight, or since London open for Asian levels. Consecutive touches form a single visit. A close beyond a level is a break, a subsequent return close is a reclaim, and a wick through with a close back inside is a sweep and reclaim.

Run the dashboard and function checks with `node --test tests/*.test.cjs`. The MT5 source needs MetaEditor for compilation.

# Changelog

## 0.1.0 (2026-11-30)

- First release. Packages with 17TRACK (v2.2: register, gettrackinfo, stoptrack, getquota; fixed host,
  20 s timeout, 4 MB answer cap, defensive parsing). PostNL/DHL recognised locally from the number's shape;
  PostNL postcode sent as 17TRACK's `param`.
- Groups (delivered, today, attention, on the way, waiting), timeline, automatic checks every 2-48 hours
  (delivered once a day), confirm received → archive (+ stoptrack), restore, delete.
- Same account, session, CSRF, headers, logging and data-export base as CV Matcher; 17TRACK key AES-256-GCM.

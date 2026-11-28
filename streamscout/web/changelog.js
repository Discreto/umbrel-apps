"use strict";
// Release notes for "What's new". Newest first. Add an entry at the top for every version.
//   title   = one line about what people can do now (the pop-up and the list)
//   summary = one sentence for the quick look
//   items   = 3–5 short points (the pop-up shows the first 3)
window.RELEASES = Object.freeze([
  {
    version: "2.2.0", date: "2026-11-28", title: "A calmer look, light or dark",
    summary: "StreamScout now looks and works like My Finances, in light, dark or following your device.",
    items: [
      "Appearance in the rail (or the top bar on a phone): Light, Dark or System.",
      "Search, Preferences and Security sit in the rail on a computer and in a tab bar on a phone.",
      "What's new lives behind the sparkles button, with a dot until you've seen the latest release.",
      "Results sit in clean cards, with the filters right above the table.",
    ],
  },
  {
    version: "2.1.0", date: "2026-11-28", title: "Pick your VPN from 31 providers",
    summary: "See which countries your own VPN covers, and filter results with dropdowns.",
    items: [
      "Choose NordVPN, ExpressVPN, Surfshark, Proton VPN, Mullvad and 26 more, or enter your own country list.",
      "Home country, VPN and streaming services are searchable dropdowns.",
      "Filter results by VPN, country and streaming service, right above the table.",
      "Your old NordVPN list moves over by itself.",
    ],
  },
  {
    version: "2.0.0", date: "2026-11-01", title: "First version",
    summary: "Per-season streaming availability, home country first.",
    items: [
      "Search any series or movie and see every season's services, country by country.",
      "Your own account with recovery codes; your TMDB key is stored encrypted.",
      "Installs from your own Umbrel Community App Store.",
    ],
  },
]);

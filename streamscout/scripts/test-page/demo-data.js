"use strict";
// Demo data for the test page (inlined by scripts/build-test-page.js): made-up titles in the shape
// TMDB returns, so the preview works with no TMDB key. Titles and availability are fictional.
window.STREAMSCOUT_DEMO = (() => {
  let n = 0;
  const p = (name) => ({ provider_id: ++n, provider_name: name, display_priority: n });
  const NF = p("Netflix"), DP = p("Disney Plus"), MAX = p("HBO Max"), PV = p("Amazon Prime Video"), SST = p("SkyShowtime"),
    RTP = p("RTP Play"), BBC = p("BBC iPlayer"), CBC = p("CBC Gem"), ABC = p("ABC iview"), SVT = p("SVT Play"),
    HULU = p("Hulu"), PAR = p("Paramount Plus"), CRAVE = p("Crave"), STAN = p("Stan"), VL = p("Videoland"), CAN = p("Canal+"),
    ZDF = p("ZDF"), RAI = p("RaiPlay"), MOV = p("Movistar Plus+"), U = p("U-NEXT"), JIO = p("JioHotstar"), SHA = p("Shahid"),
    TUBI = p("Tubi TV"), PLUTO = p("Pluto TV"), APPLE = p("Apple TV+"), MUBI = p("MUBI");
  const w = (map) => {
    const results = {};
    for (const [cc, list] of Object.entries(map)) results[cc] = { link: "https://www.themoviedb.org/", flatrate: list.filter((x) => x !== TUBI && x !== PLUTO), free: list.filter((x) => x === TUBI || x === PLUTO) };
    return { results };
  };
  const titles = [
    { media_type: "tv", id: 900001, name: "The Lighthouse Keepers", first_air_date: "2021-03-04", overview: "Demo series: three generations keep a remote lighthouse running." },
    { media_type: "tv", id: 900002, name: "Northern Circuit", first_air_date: "2023-09-15", overview: "Demo series: a rally team crosses the Arctic, one stage per episode." },
    { media_type: "movie", id: 900003, title: "Midnight Atlas", release_date: "2022-11-10", overview: "Demo movie: a cartographer finds a map of a city that doesn't exist." },
    { media_type: "tv", id: 900004, name: "Kitchen Republic", first_air_date: "2019-01-20", overview: "Demo series: home cooks run a restaurant for one week." },
    { media_type: "movie", id: 900005, title: "Paper Satellites", release_date: "2027-06-01", overview: "Demo movie: not released yet, so nothing streams anywhere." },
  ];
  const routes = {
    "/authentication": { success: true },
    "/watch/providers/tv": { results: [NF, DP, MAX, PV, SST, RTP, BBC, CBC, ABC, SVT, HULU, PAR, CRAVE, STAN, VL, CAN, ZDF, RAI, MOV, U, JIO, SHA, TUBI, PLUTO, APPLE]
      .map((x) => ({ ...x, display_priorities: { US: 1, GB: 1, NL: 1 } })) },
    "/watch/providers/movie": { results: [MUBI, NF, PV, APPLE].map((x) => ({ ...x, display_priorities: { US: 1, FR: 1 } })) },
    "/tv/900001": { id: 900001, name: "The Lighthouse Keepers", first_air_date: "2021-03-04", status: "Returning Series",
      next_episode_to_air: { season_number: 4, air_date: "2027-02-12" },
      seasons: [{ season_number: 1, air_date: "2021-03-04" }, { season_number: 2, air_date: "2022-03-10" }, { season_number: 3, air_date: "2024-04-02" }, { season_number: 4, air_date: "2027-02-12" }] },
    "/tv/900001/season/1/watch/providers": w({ NL: [NF, VL], PT: [NF, RTP], GB: [NF, BBC], US: [NF, HULU], DE: [NF], FR: [NF, CAN], ES: [NF, MOV], JP: [NF, U] }),
    "/tv/900001/season/2/watch/providers": w({ GB: [BBC], IE: [NF], CA: [CBC, CRAVE], AU: [ABC, STAN], US: [HULU, TUBI], SE: [SVT], SA: [SHA], IN: [JIO] }),
    "/tv/900001/season/3/watch/providers": w({ GB: [BBC], AU: [ABC], NZ: [PV] }),
    "/tv/900001/season/4/watch/providers": w({}),
    "/tv/900002": { id: 900002, name: "Northern Circuit", first_air_date: "2023-09-15", status: "Ended",
      seasons: [{ season_number: 1, air_date: "2023-09-15" }, { season_number: 2, air_date: "2024-09-20" }] },
    "/tv/900002/season/1/watch/providers": w({ NL: [MAX], PT: [MAX], US: [MAX], DE: [SST], PL: [SST, MAX], ES: [MAX], MX: [MAX], BR: [MAX] }),
    "/tv/900002/season/2/watch/providers": w({ US: [MAX], BR: [MAX], MX: [MAX], AR: [MAX], CL: [MAX], CO: [MAX] }),
    "/movie/900003": { id: 900003, title: "Midnight Atlas", release_date: "2022-11-10" },
    "/movie/900003/watch/providers": w({ FR: [CAN, MUBI], DE: [ZDF], IT: [RAI], GB: [MUBI], US: [APPLE, PLUTO], CA: [APPLE], KR: [NF], TW: [NF], HK: [NF] }),
    "/tv/900004": { id: 900004, name: "Kitchen Republic", first_air_date: "2019-01-20", status: "Returning Series",
      seasons: [{ season_number: 0, air_date: "2019-01-01" }, { season_number: 1, air_date: "2019-01-20" }, { season_number: 2, air_date: "2020-01-19" }, { season_number: 3, air_date: "2021-01-17" }] },
    "/tv/900004/season/0/watch/providers": w({ US: [PV] }),
    "/tv/900004/season/1/watch/providers": w({ NL: [DP], PT: [DP], US: [DP, HULU], GB: [DP], FR: [DP], DE: [DP], IT: [DP], ES: [DP], AU: [DP], CA: [DP], JP: [DP] }),
    "/tv/900004/season/2/watch/providers": w({ US: [HULU, PAR], CA: [PAR], AU: [PAR], GB: [PAR], IN: [JIO] }),
    "/tv/900004/season/3/watch/providers": w({ US: [HULU] }),
    "/movie/900005": { id: 900005, title: "Paper Satellites", release_date: "2027-06-01" },
    "/movie/900005/watch/providers": w({}),
  };
  // path: the part after https://api.themoviedb.org/3, e.g. "/tv/900001"
  function answer(path, params) {
    if (path === "/search/multi") {
      const q = String(params.get("query") || "").toLowerCase().trim();
      const hits = titles.filter((t) => (t.name || t.title).toLowerCase().includes(q) || t.overview.toLowerCase().includes(q));
      return { results: hits.length ? hits : titles };
    }
    return Object.hasOwn(routes, path) ? JSON.parse(JSON.stringify(routes[path])) : null;
  }
  return { answer, titles: titles.map((t) => t.name || t.title) };
})();

/** Common subscriptions to pick from (plus "custom"). id is stable and stored with a subscription;
 *  domain is the service's website, used only for its logo. No prices: they differ per country and change. */
export interface CatalogEntry { id: string; name: string; domain: string; category: string }

const C = (category: string, rows: [string, string, string][]) => rows.map(([id, name, domain]) => ({ id, name, domain, category }));

export const SUBSCRIPTION_CATALOG: CatalogEntry[] = [
  ...C("Video streaming", [
    ["netflix", "Netflix", "netflix.com"], ["disney-plus", "Disney+", "disneyplus.com"], ["hbo-max", "HBO Max", "hbomax.com"], ["prime-video", "Prime Video", "primevideo.com"],
    ["apple-tv", "Apple TV+", "tv.apple.com"], ["videoland", "Videoland", "videoland.com"], ["skyshowtime", "SkyShowtime", "skyshowtime.com"], ["viaplay", "Viaplay", "viaplay.com"],
    ["npo-plus", "NPO Plus", "npo.nl"], ["paramount-plus", "Paramount+", "paramountplus.com"], ["crunchyroll", "Crunchyroll", "crunchyroll.com"], ["mubi", "MUBI", "mubi.com"],
    ["dazn", "DAZN", "dazn.com"], ["f1tv", "F1 TV", "formula1.com"], ["youtube-premium", "YouTube Premium", "youtube.com"], ["pathe-thuis", "Pathé Thuis", "pathe-thuis.nl"],
    ["rtp-play", "RTP Play", "rtp.pt"], ["filmin", "Filmin", "filmin.pt"], ["discovery-plus", "discovery+", "discoveryplus.com"], ["peacock", "Peacock", "peacocktv.com"],
  ]),
  ...C("Music & audio", [
    ["spotify", "Spotify", "spotify.com"], ["apple-music", "Apple Music", "music.apple.com"], ["youtube-music", "YouTube Music", "music.youtube.com"], ["deezer", "Deezer", "deezer.com"],
    ["tidal", "TIDAL", "tidal.com"], ["amazon-music", "Amazon Music Unlimited", "music.amazon.com"], ["audible", "Audible", "audible.com"], ["storytel", "Storytel", "storytel.com"],
    ["podimo", "Podimo", "podimo.com"], ["soundcloud", "SoundCloud Go", "soundcloud.com"],
  ]),
  ...C("Books & news", [
    ["kindle-unlimited", "Kindle Unlimited", "amazon.com"], ["kobo-plus", "Kobo Plus", "kobo.com"], ["everand", "Everand (Scribd)", "everand.com"], ["blinkist", "Blinkist", "blinkist.com"],
    ["readly", "Readly", "readly.com"], ["blendle", "Blendle", "blendle.com"], ["volkskrant", "de Volkskrant", "volkskrant.nl"], ["nrc", "NRC", "nrc.nl"], ["fd", "Het Financieele Dagblad", "fd.nl"],
    ["ad", "AD", "ad.nl"], ["parool", "Het Parool", "parool.nl"], ["telegraaf", "De Telegraaf", "telegraaf.nl"], ["nyt", "The New York Times", "nytimes.com"], ["economist", "The Economist", "economist.com"],
    ["guardian", "The Guardian", "theguardian.com"], ["ft", "Financial Times", "ft.com"], ["publico", "Público", "publico.pt"], ["expresso", "Expresso", "expresso.pt"], ["medium", "Medium", "medium.com"],
    ["substack", "Substack", "substack.com"],
  ]),
  ...C("Software & cloud", [
    ["icloud", "iCloud+", "icloud.com"], ["google-one", "Google One", "one.google.com"], ["microsoft-365", "Microsoft 365", "microsoft.com"], ["dropbox", "Dropbox", "dropbox.com"],
    ["adobe-cc", "Adobe Creative Cloud", "adobe.com"], ["1password", "1Password", "1password.com"], ["bitwarden", "Bitwarden", "bitwarden.com"], ["proton", "Proton", "proton.me"],
    ["nordvpn", "NordVPN", "nordvpn.com"], ["expressvpn", "ExpressVPN", "expressvpn.com"], ["surfshark", "Surfshark", "surfshark.com"], ["mullvad", "Mullvad VPN", "mullvad.net"],
    ["chatgpt", "ChatGPT Plus", "openai.com"], ["claude", "Claude", "claude.ai"], ["github", "GitHub", "github.com"], ["notion", "Notion", "notion.so"], ["canva", "Canva", "canva.com"],
    ["figma", "Figma", "figma.com"], ["slack", "Slack", "slack.com"], ["zoom", "Zoom", "zoom.us"], ["todoist", "Todoist", "todoist.com"], ["evernote", "Evernote", "evernote.com"],
    ["grammarly", "Grammarly", "grammarly.com"], ["setapp", "Setapp", "setapp.com"], ["jetbrains", "JetBrains", "jetbrains.com"], ["backblaze", "Backblaze", "backblaze.com"],
  ]),
  ...C("Gaming", [
    ["xbox-game-pass", "Xbox Game Pass", "xbox.com"], ["playstation-plus", "PlayStation Plus", "playstation.com"], ["nintendo-online", "Nintendo Switch Online", "nintendo.com"],
    ["ea-play", "EA Play", "ea.com"], ["ubisoft-plus", "Ubisoft+", "ubisoft.com"], ["geforce-now", "GeForce NOW", "nvidia.com"], ["discord-nitro", "Discord Nitro", "discord.com"],
    ["twitch", "Twitch Turbo", "twitch.tv"], ["patreon", "Patreon", "patreon.com"],
  ]),
  ...C("Fitness & health", [
    ["basic-fit", "Basic-Fit", "basic-fit.com"], ["strava", "Strava", "strava.com"], ["peloton", "Peloton", "onepeloton.com"], ["fitbit", "Fitbit Premium", "fitbit.com"],
    ["headspace", "Headspace", "headspace.com"], ["calm", "Calm", "calm.com"], ["myfitnesspal", "MyFitnessPal", "myfitnesspal.com"], ["garmin-connect", "Garmin Connect+", "garmin.com"],
  ]),
  ...C("Shopping & delivery", [
    ["amazon-prime", "Amazon Prime", "amazon.com"], ["bol-select", "bol Select", "bol.com"], ["uber-one", "Uber One", "uber.com"], ["just-eat-plus", "Just Eat+", "thuisbezorgd.nl"],
    ["hellofresh", "HelloFresh", "hellofresh.com"], ["picnic", "Picnic", "picnic.app"], ["glovo-prime", "Glovo Prime", "glovoapp.com"],
  ]),
  ...C("Learning", [
    ["duolingo", "Duolingo Super", "duolingo.com"], ["babbel", "Babbel", "babbel.com"], ["linkedin-premium", "LinkedIn Premium", "linkedin.com"], ["coursera", "Coursera Plus", "coursera.org"],
    ["masterclass", "MasterClass", "masterclass.com"], ["skillshare", "Skillshare", "skillshare.com"], ["brilliant", "Brilliant", "brilliant.org"],
  ]),
  ...C("Phone, internet & home", [
    ["ziggo", "Ziggo", "ziggo.nl"], ["kpn", "KPN", "kpn.com"], ["odido", "Odido", "odido.nl"], ["vodafone", "Vodafone", "vodafone.com"], ["simyo", "Simyo", "simyo.nl"],
    ["lebara", "Lebara", "lebara.nl"], ["meo", "MEO", "meo.pt"], ["nos", "NOS", "nos.pt"], ["ring", "Ring Protect", "ring.com"], ["nest-aware", "Google Nest Aware", "store.google.com"],
    ["anwb", "ANWB", "anwb.nl"],
  ]),
  ...C("Banking & finance", [
    ["revolut", "Revolut plan", "revolut.com"], ["bunq", "bunq", "bunq.com"], ["n26", "N26", "n26.com"], ["wise", "Wise", "wise.com"],
  ]),
];

export const CATALOG_BY_ID = new Map(SUBSCRIPTION_CATALOG.map((e) => [e.id, e]));

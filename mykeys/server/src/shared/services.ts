/** The services MyKeys can hold a key for, and the apps that can use each one. Used by the server and the page. */

/** The apps, by the id in their token (exports.sh). Fixed: an app that isn't listed gets nothing [A01-1]. */
export const APPS = [
  { id: "mycollections", name: "MyCollections", services: ["anthropic", "gemini", "tavily", "rapidapi", "brave", "serper", "googlelens", "googlevision"] },
  { id: "mylingo", name: "MyLingo", services: ["gemini", "anthropic"] },
  { id: "cvmatcher", name: "CV Matcher", services: ["anthropic", "fantastic"] },
  { id: "myfinances", name: "MyFinances", services: ["anthropic"] },
  { id: "myflights", name: "MyTrips", services: ["rapidapi"] },
  { id: "mysongs", name: "MySongs", services: ["rapidapi"] },
  { id: "streamscout", name: "StreamScout", services: ["tmdb", "mdblist", "omdb", "rapidapi"] },
  { id: "myparcels", name: "MyParcels", services: ["pkge", "17track"] },
] as const;
export type AppId = (typeof APPS)[number]["id"];

export interface Service { id: string; name: string; group: string; /** what the apps do with it */ what: string; /** where the key comes from */ how: string; link: string; /** said when a key doesn't fit */ shape: string }
export const SERVICES = [
  { id: "gemini", name: "Google Gemini", group: "AI", what: "Answers, writes and looks at photos, in the apps where you choose Gemini.", how: "Create a key in Google AI Studio. There is a free allowance, shared by every app that uses the key.",
    link: "https://aistudio.google.com/apikey", shape: "Paste the key exactly as Google AI Studio shows it (it starts with AQ. or AIza)." },
  { id: "anthropic", name: "Anthropic Claude", group: "AI", what: "Answers, writes and reads documents, in the apps where you choose Claude.", how: "Create a key in the Claude Console. You pay Anthropic for what you use.",
    link: "https://platform.claude.com/settings/keys", shape: "Paste the key exactly as Anthropic shows it (it starts with sk-ant-)." },
  { id: "rapidapi", name: "RapidAPI", group: "Several services", what: "One key for web search, flights, lyrics and streaming details.", how: "Copy your X-RapidAPI-Key. On rapidapi.com you also subscribe to each service an app uses; the app says which.",
    link: "https://rapidapi.com/developer/apps", shape: "Paste your RapidAPI key (letters and digits, from the X-RapidAPI-Key field)." },
  { id: "tavily", name: "Tavily", group: "Web search", what: "Searches the web and sends each page's text along.", how: "Free at tavily.com for 1,000 searches a month.",
    link: "https://app.tavily.com", shape: "Paste the key exactly as Tavily shows it (it starts with tvly-)." },
  { id: "brave", name: "Brave Search", group: "Web search", what: "Searches the web with Brave's own index.", how: "Create a key in the Brave Search API dashboard.",
    link: "https://api-dashboard.search.brave.com", shape: "Paste your Brave Search API key exactly as Brave shows it." },
  { id: "serper", name: "Serper", group: "Web search", what: "Google results, quick and low-cost.", how: "Sign up at serper.dev and copy the API key.",
    link: "https://serper.dev", shape: "Paste your Serper API key exactly as serper.dev shows it." },
  { id: "googlelens", name: "Google Lens (SerpApi)", group: "Image search", what: "Finds pages that show the same item as your photo.", how: "Sign up at serpapi.com and copy your Private API Key.",
    link: "https://serpapi.com/manage-api-key", shape: "Paste your SerpApi Private API Key exactly as serpapi.com shows it (64 letters and digits)." },
  { id: "googlevision", name: "Google Cloud Vision", group: "Image search", what: "Finds web pages that show the same picture.", how: "In Google Cloud, enable the Cloud Vision API and create an API key for it.",
    link: "https://console.cloud.google.com/apis/library/vision.googleapis.com", shape: "Paste the API key exactly as Google Cloud shows it (it starts with AIza)." },
  { id: "fantastic", name: "fantastic.jobs", group: "Jobs", what: "New jobs from company career pages and job boards.", how: "Copy the key from the fantastic.jobs dashboard.",
    link: "https://dashboard.fantastic.jobs", shape: "The fantastic.jobs key is letters, digits and underscores (it starts with zpka_)." },
  { id: "tmdb", name: "TMDB", group: "Films and series", what: "Films, series and where to watch them.", how: "On themoviedb.org, go to Settings → API and copy the key or the read access token.",
    link: "https://www.themoviedb.org/settings/api", shape: "Paste the API key or read access token exactly as shown on themoviedb.org." },
  { id: "mdblist", name: "MDBList", group: "Films and series", what: "Ratings from several sites in one place.", how: "On mdblist.com, go to Preferences and copy the API key.",
    link: "https://mdblist.com/preferences/", shape: "Paste the API key from mdblist.com → Preferences (letters and digits)." },
  { id: "omdb", name: "OMDb", group: "Films and series", what: "Ratings from IMDb and Rotten Tomatoes.", how: "Ask for a free key; OMDb sends it by e-mail.",
    link: "https://www.omdbapi.com/apikey.aspx", shape: "Paste the key from the e-mail OMDb sent you (letters and digits)." },
  { id: "pkge", name: "pkge.net", group: "Parcel tracking", what: "Follows parcels from most carriers.", how: "Copy the API key from your pkge.net business account.",
    link: "https://business.pkge.net", shape: "Paste the key exactly as pkge.net shows it." },
  { id: "17track", name: "17TRACK", group: "Parcel tracking", what: "Follows parcels from most carriers.", how: "Copy the security key from the 17TRACK API dashboard.",
    link: "https://api.17track.net", shape: "Paste the key exactly as 17TRACK shows it." },
] as const satisfies readonly Service[];
export type ServiceId = (typeof SERVICES)[number]["id"];

export const serviceOf = (id: unknown) => SERVICES.find((s) => s.id === id);
export const appOf = (id: unknown) => APPS.find((a) => a.id === id);
export const appsFor = (service: ServiceId) => APPS.filter((a) => (a.services as readonly string[]).includes(service));

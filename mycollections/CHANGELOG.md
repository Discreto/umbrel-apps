# Changelog

## 1.30.1 (2027-01-02)

- Sixteen more areas to choose from, such as Pharmaceuticals, Politics, Cities and countries, and Plain, no print.
- Inside an area, and in a series without numbers, the pictures are larger and shown whole, so a long lanyard is easy to see.

## 1.30.0 (2027-01-02)

- Rename a series, or change its maker, from its own page: tap the pencil. All its items change with it.
- Only the details that fit what you collect are shown: seal and packer for sugar packets, width and clip for lanyards, and so on. Edit collection lets you choose the kind yourself.
- Lanyards and pins can have an area, such as Football clubs or Telecommunications. Albums can then be seen By maker or By area.
- A series doesn't need an order any more: lanyards have none unless you say so, and any series can turn its numbers on or off.
- The list's Country column can be chosen again (the server didn't know it).
- Server (migration 12): `collections.kind`, `items.area` and `series_info.numbered`. PUT /collections/:id/series takes `rename`, which moves the items and the details in one transaction and answers 409 when the name is already another series. Web: `lib/kinds.ts` says which details each kind has; `lib/areas.ts` the known areas, kept in English and shown in the page's language.

## 1.29.1 (2027-01-01)

- Settings → APIs → Check the key: one web search shows whether the RapidAPI key from MyKeys works for Real-Time Web Search (`POST /api/settings/apis/rapidapi/check`, admins, 10 in 10 minutes).

## 1.29.0 (2027-01-01)

- Keys can come from the new app MyKeys: `server/src/mykeys/` (the same in every app) asks it every minute over an encrypted, per-app channel and keeps an encrypted copy, so the app works when MyKeys is stopped. Keys saved in the app are offered to MyKeys and let go only once they are safe there.
- While MyKeys answers, Settings → APIs shows the keys without changing them (409), and Settings → AI offers only an AI with a key, and Ollama when it answers. Without MyKeys nothing changes.

## 1.28.1 (2026-12-28)

- The Collections page starts with your figures: the largest collection's banner is gone.

## 1.28.0 (2026-12-28)

- Open a series in Albums to see it like a collector's catalogue: its details on top, and your items framed and in number order.
- The ones you miss show as empty places. Tap one to add it, with its maker, series and number already filled in.
- Items have a new field, Number in the series. The pencil on a series adds its logo, how many items it has, its reference, size, date and more.
- Server (`series.ts`, new; migration 11): `items.series_no` and a `series_info` row per collection, maker and series, saved with PUT /collections/:id/series and sent with the collection's items. A logo is at most 48 KB of JPEG, PNG or WebP, written again by sharp as a 192-pixel JPEG and kept in the database; its colour, dark enough for white text, is the details strip. Both are in the export.

## 1.27.0 (2026-12-28)

- With a Google Lens or Google Cloud Vision key, your photo is searched on the web on every scan, not only when the item has no words on it.
- Your photo is compared with the pictures on up to 8 pages found. Each similar item shows its picture and says Same item, Looks the same, Another design or Another thing.
- A page whose picture shows your exact item, with its words, can now fill the year, series, reference and value. A page that shows another design never does.
- Server (`ai/research/pictures.ts`, new): `comparePictures` sends the owner's photos and the pages' pictures in one AI call; "same" counts only when `namesInscription` accepts the words read in that picture. `fetchImage` and `pagePicture` (`page.ts`) read pictures through the same checked connection as pages: public http(s) only, 4 MB, JPEG, PNG, WebP or GIF by their bytes, made small with sharp and not kept. `lensSearch` makes one search a scan beside a search by words. `research_trace` logs each verdict.

## 1.26.0 (2026-12-28)

- Sugar packets from Portugal are looked for in Pacotada, Colnect, LastDodo, OLX, CustoJusto, Todocoleccion and Delcampe when Google finds nothing, by the brand and by the words on the packet.
- Year, series, catalogue reference, rarity and value come only from pages that name what is written on the item, not just its brand. Otherwise they stay Unknown.
- Other items of the same brand are listed under Similar items found, and their prices under Other prices seen.
- The report says when a fact is about the brand or product in general, not about your exact item.
- Server (`ai/research/pipeline.ts`): `keyInscriptions` and `namesInscription` say whether a page names the item beyond its brand; `readSynthesis`, `priceLines` and `aboutThisItem` use them. `fallbackQueries` has its own list for Portuguese sugar packets, and the results of all searches take turns. `SYNTH` gives `background` pages, which back Layer 2 facts only (`Claim.context`).

## 1.25.1 (2026-12-28)

- When Google blocks the search (no quota, plan or billing), the app now says so and shows Google's answer, instead of a time to retry that never works.
- A short Google limit is waited out once during the scan, so most scans finish with Google's results.
- Settings → AI counts completed, refused and failed Google searches apart.
- Server: `limitKind` and `rateLimitOf` (`ai/gemini.ts`) read Google's status, quota, limit, wait and message, and tell a short limit, a daily quota and a block apart; `groundedSearch` (`ai/chat.ts`) spaces searches by 4 s, tries a short limit once more, pauses until midnight Pacific Time after a daily quota and sets no pause for a block. One google_search call per scan. `research.refusal` and `googleRefusal` (GET /settings/ai) carry Google's answer without keys or project numbers.

## 1.25.0 (2026-12-27)

- When Google is paused or finds nothing, the search uses the language of the item's country: a sugar packet from Portugal is looked for as pacote de açúcar and saqueta de açúcar, and in Colnect.
- Retry search: when Google asks for a pause, the result says until when, and one tap searches again after that.
- Words already in a longer inscription are not listed again, and the language of the text comes only from words you can read, not from the brand's country.
- A name taken from a web page is shown in the language of the app; the report keeps the page's own title apart from what is written on the item.
- Server: `ai/research/language.ts` is new (`readableLanguage`, `withoutRepeats`, `countryLanguage`, `titleIn`, `kindIn`). `fallbackQueries` runs before two of the model's searches when grounding gives no usable page; `searchLanguage` replaces `o.language` in every search, and an issuer no longer overwrites the language of the text. `research.retryAt` and `googlePausedUntil` (GET /settings/ai) say when the pause ends; the pause stays out of `queries[]`.

## 1.24.0 (2026-12-27)

- The look of MyTrips, now in the shared UI kit: the menu in a bar at the top (a floating bar with + on a phone), the account menu, a side panel as a card that folds away, round cards, pill buttons and large covers.
- The start screen opens with your largest collection behind its latest photo, then your figures.
- Web app only: no server, API or data change.

## 1.23.0 (2026-12-27)

- Your items are shown like the photos in MyGallery: each in its own shape, in rows that fill the screen, by month, country or series.
- A bar on the right jumps through the months and years, or through the countries.
- An item opens full screen with only its photo: Info shows its details beside it, Edit opens the form, and a swipe or the arrow keys go to the next item.
- On a phone, the Edit item window no longer slides sideways when an item has a long catalogue link.
- Web: `PhotoGrid` lays items out in justified rows (`lib/photo-shape.ts`); each photo's shape is learnt as it loads and kept in this browser. `Scrubber` appears with three groups or more. `ItemView` is a full-screen viewer; zooming moved to `zoom-photo.tsx`, shared with `PhotoViewer`.
- Item form: grid columns and fields may shrink (`grid-cols-1`, `min-w-0`), so long text can't widen the window; the buttons on small photo tiles fit inside them.
- No server or API change.

## 1.22.2 (2026-12-27)

- Installable on Android, like MyGallery: the web app manifest has PNG icons (192 and 512 px, plus maskable ones) and there is an Apple touch icon, so Chrome offers Install app and the home-screen icon fills its shape.
- The manifest link has `crossorigin="use-credentials"`: with "Require Umbrel login" on, Chrome otherwise gets Umbrel's login page instead of the manifest and says the app cannot be installed.
- No server or API change.

## 1.22.1 (2026-12-22)

- Suggest from the photo: a maker, series or price never comes from a blog, news article or page that doesn't name the item.
- The AI report lists each inscription once, says how often and on which photo it was read, and keeps logos or names it recognised apart from what is written on the item.
- Colours read through glare on glossy, domed or foil items are marked as uncertain and not filled in.
- Each web page is cited once, its title is shown without its website twice, and with no source at all the value, rarity and catalogue stay Unknown.
- When no page names the item, Research identification is built from the maker and series (or the kind and its key inscription) instead of staying empty.
- Server (`server/src/ai/research/pipeline.ts`): `generalPage` also flags blogs and news/magazine articles; `readSynthesis` gives one S per canonical page and refuses a maker or series whose pages don't name the item (unless written on it); `readObservation` dedupes inscriptions (`seen`, `photos`) and sets `glare` (model flag or glossy/domed/foil words); `writtenOn`, `withoutSources`, `fallbackIdentity`, `siteless` are new; `reportOf` adds "Recognised, not written on the item", glare notes, inscription counts and photos, and the fallback identification; a maker recognised but not written is marked as such. LOOK asks for `photo` per inscription and `glare`.

## 1.22.0 (2026-12-22)

- Cut out with Google: in Enhance photo, choose With Google and your Gemini finds the item, so the cut-out follows its outline instead of taking parts of it away. The photo is sent to Google, as the enhancer says; On this Umbrel works as before and is used whenever Google can't help.
- Fixing the cut-out works like PicsArt: Restore and Erase brushes over the original shown faintly, tap an area to restore or erase all of it, a bigger brush, and zoom up to 3×.
- An item's main photo is shown whole, not cropped to a square.
- Zoom into photos when viewing them: pinch, double-tap, the mouse wheel or the + and − buttons, and drag to move around.
- Server: `photos/gemini-mask.ts` asks Gemini for the item's segmentation (polygon on 0–1000, or Gemini 2.5's base64 PNG of the box), draws it with numbers only and guides the U²-Net mask (`guided`: solid inside, on-device edge along the outline, clear outside). `with: "local" | "google"` on `enhance-preview` and `enhance`; `X-Cutout` and `X-Cutout-Note` say who cut it out and why not Google. Counted in the Gemini usage. Tap fills (`fill: true`, one point) restore or erase the connected area of the tapped colour. `GET /api/settings/ai` gives `geminiKeySet`.

## 1.21.0 (2026-12-19)

- What the item says comes first: a year, maker or series printed on it is kept and marked "from the photo". When a web page says something else, both are shown under Sources disagree.
- When Gemini answers without searching Google, it is asked once more to search.
- An item no page names is named from its own words ("Pacote de açúcar APPACDM Portalegre 2003"), never from its colours or drawing.
- A price counts only as an amount with its currency; Rio2016 and Rio 2016 are the same series; Rarity needs two websites.
- Google searches left today and this month are shown under Suggest from the photo (an estimate counted by the app), with a link to Google AI Studio.
- Use it now replaces every field the AI found; fields it left empty and your Notes stay as they are, and nothing is saved until you press Save.
- New Country filter in a collection, with flags and how many items each country has, in photos, list and albums; and a By country order.
- Server: `printedFacts`/`nameFromItem` read the year, series and maker from clear inscriptions; a differing page year or series goes to the disagreements; Google Search through Gemini is retried once when Gemini answers without grounding (`trace.grounded.retry`); rarity needs two hosts; a listing on another country's site that doesn't name the item is rejected with its own reason.

## 1.20.9 (2026-12-19)

- "Enhance photo" is now in Edit photo (the crop button on any photo), so it works on any photo, not only the cover.
- Fix the cut-out: when Enhance takes away part of the item, paint it back with Keep, or paint leftover background away with Remove; Keep more makes the parts the cut-out was unsure of solid. Undo stroke and Clear take it back.
- Server: `POST /api/photos/:id/enhance-preview` takes the touch-up (brush strokes don't fit in an address; the GET stays); `touch` on `/enhance`; strokes are numbers only, capped at 60 strokes and 3,000 points, drawn into the cut-out's alpha with librsvg. The preview also says which part of the photo it shows (`X-Frame`), so the brush lands where it's drawn with "Crop to the item" on.
- Fixed: the enhancer's error message (it read the wrong field and always said "This photo couldn't be enhanced.").

## 1.20.8 (2026-12-19)

Targeted fixes from the scan logs of 19 December (Atos Rio 2016, Delta Cafés lanyard, Havana Club lanyard, Café Tofa and Segafredo Zanetti sugar packets). Temperature 0, the JSON schemas, the exact/pack/sold price fields and the Gemini usage counters are unchanged.

- Why Google Search through Gemini gave no page is now on its own line in the report, never among the searches.
- A page counts as used only when a kept field, price or fact comes from it. Company, finance, press-release, category and social-media pages are never taken for the item; a company's page may only confirm the maker.
- An item listing on another country's eBay or shop counts when it names the item, like the same shop's other mirrors.
- A price counts only when its listing shows the item's own words, not the brand alone (a Segafredo packet of another blend is a similar item).
- A brand printed on the item stays among the logos on every scan, and the report shows where the brand comes from (Havana Club: Cuba) apart from the item's country.
- The country is kept in one spelling (Brasil → Brazil) and shown in Portuguese in the Portuguese report; the photo's own reading stays in the log.

## 1.20.7 (2026-12-19)

- Albums view: a third view in a collection groups items as albums, first by maker or issuer (with a "No maker or issuer" album), then by series (with a "Not in a series" album), then the items. A breadcrumb goes back up; a collection with one maker opens straight on its series. Web UI only, no server or data changes.

## 1.20.6 (2026-12-19)

- No write-up step: with no Description field since 1.20.5, Suggest from the photo no longer asks the AI for descriptions (one AI call less per scan); the WRITE prompt and schema are gone and the suggestion no longer carries descriptions.
- Gemini usage counted on this Umbrel: every Gemini request and every Google search, per day and month (Pacific Time, as Google counts), kept across restarts. Settings → AI shows the Google searches left against your limits (by default 1,500 a day and 5,000 a month, both editable) with a link to AI Studio's usage and rate limits; the suggestion shows what's left. At a limit, Google Search through Gemini isn't asked until it resets.
- Photo step: only letters actually printed on the item or its card go into Inscriptions (no names recognised from a mascot), and no brand, franchise or character is named from a look-alike drawing.
- Year: a recurring campaign's founding year ("since 1987") is never taken as an edition's year; the SYNTH prompt asks for the edition's year by its colours or markings, else nothing.
- Sources and Similar items show the page's own title with its website; stray punctuation after a website ("fandom.com)") is removed; pages in Latin-1/Windows-1252 keep their accents ("Póvoa de Varzim"); a generic series ("Brinde / merchandising promocional") is refused.

## 1.20.5 (2026-12-19)

- The item's Description field is gone from the form, the item page and the table columns (the owner's choice). Text already saved stays stored, untouched.
- Notes are the owner's alone: "Use it" no longer adds the inscriptions to them.
- Research: a bare country or a single word ("Mexico") is never the item's name; the photo's own name is used instead. Cuba, Uruguay and the other World Cup and Euro countries are known (a Havana Club lanyard's "Cuba" was refused as "not a country"). Company-data and review directories (ZoomInfo, Ampliz, RocketReach, Yelp…) are left out of the results.
- The `grounding_rate_limited` log line includes Google's own message.

## 1.20.4 (2026-12-19)

- Enhance photo keeps the photo's own size and framing: no more zooming in on the item. A straightened photo is cut back to its own size around its centre. "Crop to the item" (off by default) crops to the item with an even margin, as before, with or without a cut-out.

## 1.20.3 (2026-12-18)

- Issuer's country, not the motif's: a promotional item from a known local issuer (Vomar, Albert Heijn, Jumbo, Continente, Pingo Doce…) is searched as that country's item, in its language and on its marketplaces. A national team or country shown on it ("MEXICO", "WK shirts") becomes the motif, listed apart in the report, and pages naming it are fine. The issuer's websites (marktplaats.nl, lastdodo.nl) are never dropped as "another country". The owner's own country, when it isn't the motif, still wins.
- Photo step: national-team names, flags, crests and foreign words on a promotional item never override a local issuer's country or language; "MEXICO" alone isn't a language.
- Google Search through Gemini: a 429 (rate limit or quota) is no longer retried; the log line `grounding_rate_limited` gives Google's quota id and retry time, and the step pauses for at least 5 minutes (an hour when a daily quota ran out), so the next items go straight to the app's own searches. The report says "paused until HH:MM UTC".
- Catalogue reference: a count ("LastDodo 32 items") or a number from an area or list page is never a catalogue reference; only one item's own reference is kept.

## 1.20.2 (2026-12-17)

- Google Search through Gemini: when it gives no pages, the trace and report say why (Gemini didn't use the tool, Google searched but gave no pages, or Gemini's error message).
- Prices: only prices the model marks as this exact item count; similar items, mixed sets ("Pin Set 4/4", display frames, lots) and other editions are shown apart. Price lines must name the item's own subject or text and its type.
- Photo step: looks at every photo and backing card twice and gives every legible line in full, franchise and edition names included.
- Searches: up to 7 words; joining words are dropped only when a search is too long; price searches always keep the main name, subject and type with the series.
- Write-up: web addresses written with a space before the ending ("mercari. com") are joined.

## 1.20.1 (2026-12-17)

- When Google Search through Gemini adds no pages, the report says why (failed with Gemini's message, no pages, or pages that couldn't be opened), and the log keeps its searches, page count and answer.
- Price lines need the main name as a whole word: "Disney" no longer matches "Disneyland".

## 1.20.0 (2026-12-17)

- Search with Google: with Gemini as the AI, Gemini searches Google itself (Google Search grounding), as in the Gemini app. The app reads the pages Google gives (each checked like any address: no private or local addresses), with the part of Gemini's answer each page supports, and checks every field and price against them as before. On by default; Settings → AI → Search with Google turns it off. Works without a web search service; when Google gives fewer than 4 pages, the app's own searches run on the search service as before.
- The report lists Google's searches, marked "(Google, through Gemini)".

## 1.19.5 (2026-12-17)

- Prices from search results are read only on pages that sell or list items (marketplaces, collector catalogues, shop product pages), and only on lines that name the kind of item: no more prize money, tickets or books from news and awards pages.
- When no price is for this exact item, listings of the same series that name the item and its kind give a marked ballpark ("listings of the same series or campaign") instead of no value at all.
- The marketplace price search runs on the item's marketplaces only (e.g. olx.pt, ebay.com), not the open web.
- A short acronym in capitals counts as part of the item's name ("AMADORA BD").

## 1.19.4 (2026-12-17)

- Research: the item's main name is its own name, never a generic word ("LAST SHIP", not "MUSICAL"; "AMADORA", not "Internacional"); a short inscription such as "Pirilampo Mágico" is used whole.
- Research: searches use the item's word in the item's language only (no Dutch "speldjes" on a Portuguese pin), and the plain search keeps printed years and edition numbers ("Pirilampo Mágico 2008 pins", "AMADORA 35º Banda Desenhada fita").
- Prices: a listing counts only when it names the item; a listing for another year's edition, or one the model marks as a similar item (new `exact` key), is shown apart under other prices, never averaged into Estimated value. Price lines need the item's name, not only the kind of thing.
- Sources: one result per page (same address in another form or the same title), no encyclopaedia mirrors (grokipedia, wikiwand…), and text read in the wrong encoding is repaired ("MÃ¡gico" → "Mágico").
- Series is not taken from sellers' listing titles alone when the item doesn't show it; a year such as "Siglo XX" is kept when the results give the same century in any language or numerals.
- Write-up: no space inside web addresses ("ebay.com", not "ebay. com"); a sentence quoting text the item doesn't clearly show is dropped; the photo step copies only letters it can read in stylised lettering; more UK spellings (theatres, catalogues).

## 1.19.3 (2026-12-17)

- Research: the campaign guess is used in up to two searches, and there is always one plain search with the main word, the other text on the item and the item's word, with no guessed year (e.g. "Vomar FRANKRIJK speldje").
- Research: catalogue and listing snippets written as "key: value" fields, tables or checklists support fields and prices like sentences do; a listing's price on its own field line ("Prijs: € 2,50") is read with the line that names the item.
- Research: a price for a set or lot whose count isn't given is kept and shown under other prices, marked "a set or lot", not counted as one item's price; a price in a currency with no rate is shown with its currency.
- Research: the price searches always include the plain search on the main local marketplace, so an empty series never skips them.

## 1.19.2 (2026-12-17)

- Research: the search step also names the campaign or series the item likely belongs to (for example a supermarket's World Cup pins, "WK 2010 speldjes"), and writes at least two searches with it. When the results give no series, the price searches use that guess. The guess is only searched, never shown as a fact.

## 1.19.1 (2026-12-17)

- Research: when the results give no price, two more searches ask for prices ("<name> <series> prijs" and the main local marketplace) and every line that names the item with a price is read, including pack prices per item.
- Research: a collector's page or PDF is no longer dropped because the app guessed it was about another country; only the model's relevance check and the other-country host rule apply. Searches with letters from another script are dropped.
- Material and Colours are filled from what the photo shows; new Colours and Clip / attachment specifications.
- Specifications depend on the kind of item: lanyards show Material, Colours and Clip / attachment; pins show Material, Hardware / backing and Colours; stamps gain Colours.

## 1.19.0 (2026-12-17)

- Agentic research with a cloud AI (Gemini, Claude); Ollama keeps the step-by-step research:
  1. The model writes 4 short, natural searches from what the photo shows (2–5 words, in the item's language). The app removes brackets, OR and site: from them, and adds the main inscription when one leaves it out ("sitee", "Vomar"). The app's own searches are a fallback.
  2. Each search runs on the open web, up to 10 results each, with no site lists. Results are deduplicated by address, up to 40 in all.
  3. The model reads all the results together in one step. It names the relevant ones, and the ones left out with why. It gives Year or period, Maker or issuer, Series or edition, Country, Rarity, Catalogue reference, the prices and up to 8 facts, each with the results that support it. Catalogue entries and listings count even as bullet or table text.
- The app checks the model's reading, against all the results a field cites together (not one sentence):
  - The value's words or year must be in those results.
  - Results of another country, by name or by website, are left out.
  - A museum's note on one object's owner is never a series.
  - Catalogue references come only from collector databases, never a listing number.
  - Prices are read by the app in any currency, divided per item for packs and converted to euros.
  - Facts need most of their words and every number in the results they cite; the others are listed as unverified.
- Searches return up to 10 results (was 8).

## 1.18.6 (2026-12-17)

- Websites of another country, by their country-code domain, are no longer read or used for prices: a Brazilian shop called "Évora" (shopevora.com.br) for a lanyard from Évora, Portugal. The item's own marketplaces and collector catalogues are exempt (`hostElsewhere`).
- A country written on the item no longer rejects pages: a Dutch Vomar pin reading "FRANKRIJK" may be on pages that name France (`elsewhere`).
- Pages that name only the issuer are no longer read: a supermarket's "lowest prices" page for a Vomar pin. The page must also name another word on the item, or the object ("pin", "speldje").
- The names taken from the first results must hold a word written on the item, never a generic phrase such as "Fita do evento".
- With no product name, round 2 searches the words on the item with the collectors' own word for the object ("FRANKRIJK Vomar speldje").
- Dutch, Portuguese and Spanish words for the object (speldje, keycord, fita…) count as the object on pages.

## 1.18.5 (2026-12-16)

- Estimated value from search results: when no page read gives a price, the titles and snippets of the search results that name the item (its product name, or every word written on it) and no other country give one. Each result counts its first price (a pack price per item), in any common currency, converted to euros. These are asking prices, marked "(prices in search results)", and each result is listed as a source.
- The research log puts pages and fields on lines of their own (`research_pages`, `research_fields`). One long line was being cut short.

## 1.18.4 (2026-12-16)

- Series or edition never takes a museum's note on one object's owner ("used by …", "worn by …", "gift of …").
- Catalogue reference comes only from collector databases (Colnect, Numista, LastDodo, PinPics…), never a WorthPoint or marketplace listing number ("#1826346606").
- The second-round searches use short, clean names: brackets removed, at most five words, no OR lists ("Rio 2016 summer Olympics Lanyard price").
- Prices in dollars, pounds, reais and other common currencies always count: when the European Central Bank's rates can't be fetched, fixed approximate rates are used, and the report says "converted … at approximate rates".

## 1.18.3 (2026-12-16)

- The "Hints for AI" box is removed from the item form: the check of what was read, before the search, covers it. The API still accepts a hint.
- Searches always lead with what is written on the item ("sitee ÉVORA"). A hint only adds its other words after it, and never replaces the inscription with generic words such as "transportes".

## 1.18.2 (2026-12-16)

- Estimated value from the issuer's own shop: a pack price on the page or in its search snippet ("5 vrijheid-pins €7,50", "set van 5 voor € 7,50", "€ 7,50 per 5 stuks") counts per item (€ 1,50) even when the reader gave no price (`packPrice`). Only on rank-1 pages about the item; a date such as "4 en 5 mei € 7,50" is never a pack.
- The search snippet is kept with the page text, so prices that a script-built shop page shows only in the snippet are read.
- UK spelling in the report (summary, identification, Layer 2 and 3 facts, unverified facts): stylised, organisation, recognised, analyse, labelled, theatre, metre…

## 1.18.1 (2026-12-16)

- Price searches: the issuer's own websites (its webshop, found among the first results) and the marketplaces with every name the results use ("vrijheid-pin OR vrijheidspin prijs").
- Rarity is Common when the issuer's own page offers the item as campaign material or to order (campagnemateriaal, communicatiemateriaal, webshop, bestellen…).
- Background pages: one word in common with the item is no longer enough (a page about the Statue of Liberty for "VRIJHEID"). Once the results name the product or issuer, a page must name one of them; before that, at least two of the item's words. Unrelated pages no longer take a source number.
- Descriptions: each inscription exactly as read (a near copy such as "VRIJHEID DRAAG JE IT" is corrected), no double full stops, and countries with their article ("from the Netherlands", "dos Países Baixos", "do Brasil").

## 1.18.0 (2026-12-16)

- Two search rounds:
  - Round 1 adds one word for what the item shows, in its language: "VRIJHEID DRAAG JE UIT pin fakkel" (`visual_words`).
  - Then the model names the product and its issuer from the first results ("Vrijheidspin", "Nationaal Comité 4 en 5 mei"). A name is kept only when a result that names something on the item holds it, so a Disney pin in the same results is never taken.
  - Round 2 searches with those names, anywhere on the web and on the local marketplaces: "Vrijheidspin Nationaal Comité 4 en 5 mei", "Vrijheidspin prijs" (`secondQueries`).
- The issuer's own websites, webshop and social accounts rank as official (facebook.com/<account> counts as that account's site).
- Unranked pages that aren't catalogues or listings (the issuer's posts, PDFs, blogs) are background when they name the product or the issuer, instead of being rejected as "a page about another item".
- Country: when the photo gives none, the language plus a page about the item on that country's websites (Dutch + webshop.4en5mei.nl → Netherlands), marked in the report.
- From the pages, each marked in the report:
  - Series: the product or series name as the pages write it.
  - Year or period: "c. 2018–2026" from the years the pages say the series has been sold.
  - Rarity: Common when pages say it is sold or handed out every year, nationwide or in packs.
  - Estimated value: per item when the price is for a pack the page names (5 for € 7,50 → € 1,50).
- With a cloud AI (Gemini, Claude) up to 6 pages are read; with Ollama still 4.
- The description says what the design visibly forms, and the collector notes name the country.

## 1.17.0 (2026-12-16)

- Searches for items with text in Portuguese, Spanish, French, Italian, German or Dutch:
  - They are written in that language and without quotes.
  - The title: "Pirilampo Mágico 2008 pin".
  - The whole web, for official, campaign and local collector pages: "Pirilampo Mágico pin colecionismo".
  - The collector catalogues.
  - The local marketplaces first, without the year: "Pirilampo Mágico pin preço".
  - English items keep the quoted title.
- Pages about the same series or campaign are read:
  - A listing of another year or design of the same series is read for prices and the organiser only, never for this item's year or number (`seriesPage`).
  - A page naming another year in its title is no longer "about this item".
  - Pages about other brands or countries are still never read.
- The reader also gives each page's context: the organiser of the campaign or series, how many were made or distributed, and a price of the same series. Each value must be on the page. From these:
  - **Maker or issuer:** the item's own maker, else the campaign's organiser (e.g. FENACERCI), marked "(organiser of the campaign or series)".
  - **Rarity:** the page's own word, else "common" when a page says 100,000 or more were made or distributed ("milhões"), marked.
  - **Estimated value:** this item's prices, else a range from listings of the same series, marked "(listings of the same series or campaign)". Small prices ("1 €") now count.
  - The campaign's organiser and the rarity inferred from quantity are not counted as this object's provenance.
- Descriptions have four parts, as natural paragraphs:
  - what it is and shows;
  - the campaign or event behind it;
  - physical details;
  - collector notes (series, issuer, how common, the price range and where), only from the checked details.
  - Every sentence is still checked. Up to about 280 words per language.
- The trace logs the issuer, rarity and series price candidates, each with why it was kept or rejected.

## 1.16.0 (2026-12-16)

- Searches for local and campaign items:
  - Words read one by one ("Pirilampo", "Mágico", "2008") are searched as the whole phrase on the item, in quotes.
  - The object is named plainly: "pin", not "button / tin pin" (`queryKind`).
  - In Portuguese or Spanish, the local search is the exact phrase with the object's name in that language.
  - An issuer such as FENACERCI is added only when it is on the item or in the owner's hint, never guessed.
- HTML entities are decoded in page text, search titles and snippets, descriptions and reports before anything is checked or shown (`research/entities.ts`). This covers named, numeric, upper-case and double-encoded entities ("M&amp;aacute;gico" → "Mágico"). Tags and "<" ">" are still removed afterwards.
- British English for what the photo model wrote (summary, category, features, colours, materials; never the inscriptions): "football", not "soccer ball"; "grey", "colour".
- Portugal's words in the writing prompt: bola de futebol, cor, catálogo, desconhecido, edição.

## 1.15.0 (2026-12-16)

- Only relevant pages are read (`relevance()` in `research/pipeline.ts`):
  - A catalogue, shop or listing page (rank 8–9) that isn't about this item is never read, not even for background. A Pirilampo Mágico 2008 pin had been given PinPics' "Blue Fairy" and "Cast Award" pages.
  - Other pages, such as official sites, encyclopaedias and news, give background only when they name something on the item.
  - A page that names only another country is never read.
  - Fewer pages are read, so runs are also quicker.
- A year from one shop or listing only is no longer put in the Year field or used in the description. The report still shows it as "(one shop or listing only, not verified)". The top fields hold only values that passed the checks.
- With no verified fact about the object and at most one about what it shows, "represents" is cut to one sentence.
- The suggestion says "By gemini-… (Google Gemini)". It had said "(Anthropic)" for every cloud model.
- Writing rules:
  - Portugal's words for epoxy dome ("acabamento em resina epóxi"), unknown ("desconhecido"), edition and series.
  - British spelling for organisation, recognised and aluminium, in the prompt and fixed afterwards.
- The `research_trace` log and `cli/research.js` now explain each decision:
  - each page found, whether it was read, and why;
  - each candidate year, maker, series, catalogue number, price or rarity, whether it was kept or rejected, and why.

## 1.14.2 (2026-12-16)

- Gemini refused every request with "response_schema.properties[condition].enum[6]: cannot be empty". Gemini doesn't accept "" as an enum value, so condition and rarity are now plain strings in the schema. They are still checked against their lists when read, and "" still means unknown. A test walks every schema for empty or repeated enum values, and the fake Gemini in the tests now refuses them as Google does.

## 1.14.1 (2026-12-16)

- The Gemini key field accepts Google AI Studio's newer auth keys (`AQ.…`) as well as the older `AIza…` keys. Both are sent in the `x-goog-api-key` header to the native Gemini endpoint.

## 1.14.0 (2026-12-16)

- Google Gemini as a third AI provider (Settings → AI → "Gemini (Google, cloud)"), next to Ollama and Claude. New `server/src/ai/gemini.ts` calls the REST API (`generateContent`) with fetch: no SDK, no new dependency. Temperature 0; `responseMimeType: application/json` with a response schema for each step (`server/src/ai/research/schemas.ts`: reading the photo, reading a page, writing), so the answer keeps to the expected keys and enums ("" allowed everywhere: Unknown, never a guess). The sentence checks, the country rules, Confirm what the AI read and the trace work the same for every provider.
- Rate limits: a 429, 500 or 503 is tried again up to 4 times, after Google's Retry-After or 2 s, 4 s, 8 s (at most a minute); then a clear "Gemini asks to slow down" message. A wrong key, an unknown model or a refusal each get their own message. Thinking parts are ignored.
- The Gemini key is added under Connections → APIs (checked with Google before it is saved, stored encrypted like the others, sent only in the `x-goog-api-key` header, never logged). The model is any `gemini-…` name (default `gemini-3.5-flash-lite`; `gemini-3.1-flash-lite` and `gemini-3.5-flash` suggested).
- Environment defaults for a fresh install (Settings saved in the app win): `GEMINI_API_KEY`, `GEMINI_MODEL`, `SEARCH_PROVIDER`, `SEARXNG_URL`, `RAPIDAPI_KEY`, next to `ENABLE_LENS_FALLBACK`. An invalid value is ignored alone (and refused at startup). See `.env.example`.
- SearXNG as a web search service, at `SEARXNG_URL` from the environment only (JSON format on). Private addresses are allowed (it runs on your network); link-local / metadata addresses, credentials and paths are refused, as for Ollama.
- The same search words in another case or with quotes and punctuation are one search, not two; the research trace lists each search with the websites it was limited to.

## 1.13.0 (2026-12-16)

- "Country or region" is a searchable dropdown (the shared kit's SearchSelect): every ISO 3166-1 country and territory plus the European Union and the Canary Islands, each with the kit's flag, named in the chosen language by the browser (`Intl.DisplayNames`); then regions and former countries without a flag (England, Scotland, Wales, Northern Ireland, the Azores, Madeira, Catalonia, the Soviet Union, Yugoslavia, Czechoslovakia, East and West Germany…), in English and European Portuguese. New `web/src/lib/countries.tsx` and `components/country-field.tsx`.
- An item keeps the English name, so it reads the same in both languages and the research understands it. Names typed before (English, Portuguese, or "USA", "UK", "Holland"…) are recognised and shown with their flag; anything else stays as typed, at the top of the list. No server or data change.
- The flag shows next to the country in the item view, the list's Country column and the "Confirm what the AI read" panel.

## 1.12.0 (2026-12-16)

- Sentence-level check of the descriptions (`server/src/ai/research/verify.ts`). Every sentence of the English and Portuguese text is checked against what the photo model saw (inscriptions, logos, marks, features, the owner's hint) and the facts verified on pages about this item. A sentence is dropped when it holds a number, a name (a capitalised word past the first) or a country that no evidence gives, or when it claims official status, a maker or issuer, a meaning or symbolism, or something on the back without a fact or photo behind it. When a part has as many sentences in both languages, a sentence dropped in English is dropped in Portuguese too. The report lists every removed sentence with its reason ("Removed from the description").
- The "represents" paragraph is only written with verified facts. Google Lens' best guess and related names go into the writing prompt, and can name the item, only when a page about this item (not one of Lens' own look-alike matches) names them.
- The photo model's country becomes Unknown when the image search or the results that name the item only name another country, and nothing is filtered by it. A name taken from a page must share a distinctive word with the item; the photo model's own name can't name another country or be in another script.
- Diagnostic log per run (`research_trace`, stdout only, never sent to the browser): what the photo model read, the country decision, the searches, the pages and whether each is about the item, where the name came from, whether Lens' names were used, and each dropped sentence with its reason. `node server/dist/cli/research.js --limit 5` prints the same.
- "Confirm what the AI read before searching" in Settings → AI (off by default; `PUT /api/settings/ai/confirm-reading`, admin only). When on, the run stops after the photo is read; the item window shows the category, country and inscriptions to correct; `POST /api/describe-jobs/:id/reading` (owner only, schema-checked, 409 when not waiting) goes on. After 15 minutes the run goes on as read.
- Enhance photo: brightness and contrast (−50 to +50) and sharpness (0 to 100) sliders. The preview reuses the cut-out kept in memory; `adjust` on `POST /api/photos/:id/enhance` and `brightness`, `contrast`, `sharpness` on the preview are range-checked.

## 1.11.0 (2026-12-16)

- Opening an item (grid, list or wishlist) shows it read-only (`components/item-view.tsx`): photos (tap for full screen), then the filled-in details under the same topics as the form and the list, the catalogue link, specifications, your own fields and the AI report. **Edit** opens the existing form (`ItemForm`, unchanged); a new item opens the form directly. No API change.

## 1.10.3 (2026-12-16)

- Pages, names and facts about an item from another country are left out when the item's country is known (from the form, the photo or the hint). A Spanish Correos pin had been named "PIN "ИСТОРИЯ ПОЧТЫ РОССИИ" (HISTORIA DEL CORREO DE RUSIA)" from a shop page about a Russian postal pin that also says "Correo". A page that names another country and not the item's own isn't about the item; a name in another script than the item's (Cyrillic on a Latin-lettered pin) isn't its name. Country names are matched as whole words in English, Portuguese, Spanish, French, German, Dutch, Italian and the country's own script; "Made in …" doesn't count.

## 1.10.2 (2026-12-15)

- A fact about the object only counts from a page about this item, in a passage that names it: its own distinctive text, else its logos and what it shows, or the owner's hint. Shop pages listing many items had given a Correos pin "sold through Shop Disney to cast members due to COVID-19". Such claims now read "The source isn't about this item." ("A fonte não é sobre este item.").
- A catalogue reference needs its number ("Colnect" alone isn't one); the page stays under Similar items.
- Names on the item are never translated in either language ("Correos", never "Correios"). "pin de medalha" becomes "pin esmaltado". The English name and description get British spelling (colour, grey, centre, jewellery, catalogue…).

## 1.10.1 (2026-12-15)

- Quicker Suggest from the photo on a CPU. Ollama's log on the owner's Umbrel showed about 9 photo tokens a second: 3 photos at 896 px took 8 minutes to read, and each web page about a minute. Now only the cover photo goes in at 896 px and the others at 448 px (about a quarter of the tokens). At most 4 pages are read (3 kept for pages about the item itself), with 1,000 characters each (8 pages of 1,500 before). Ollama's context is 4,096 tokens plus 300 for each extra photo.

## 1.10.0 (2026-12-15)

- Enhance photo opens a preview: the item is cut out of its photo on the Umbrel by U²-Net-p (4.7 MB, Apache-2.0, shipped in the image as `models/u2netp.onnx` and refused unless its SHA-256 matches), run with ONNX Runtime's WebAssembly build (`onnxruntime-web` 1.31.1, Microsoft; the native build doesn't run on the Alpine image). Cropped to the item with a 9 % margin, levels from the item's own 1st–99th percentile (×1.35 at most), a touch of contrast and a fine sharpen.
- Backgrounds: Auto (a light item gets Dark slate #1E293B, a dark one Off-white #F8FAFC, others Soft grey #E2E8F0), Off-white, Soft grey, Dark slate, Matte black #0F172A, Transparent (PNG), any colour, or No cut-out (the tidy-up of before). Reset goes back to Auto; Apply adds the result next to the original, which stays.
- The last three cut-outs are kept in memory, so changing the background is instant; one cut-out at a time. New `GET /api/photos/:id/enhance-preview?bg=` (owner only, 900 px, no-store); `POST /api/photos/:id/enhance` takes `background` (none = as before).
- Docker image: only ONNX Runtime's Node.js entry and its one WebAssembly build are kept (about 20 MB with the model).

## 1.9.0 (2026-12-15)

- No guesses: the report and the suggestion say "Unknown" ("Desconhecido") for a year, maker, series, catalogue reference, rarity or value that no page about this item gives. The vision model is asked only for subjects written or shown on the item; "interpreted" subjects are dropped, and the report's "Possible interpretation, not shown on the item" line is gone.
- At most four searches, all about the collectible: the exact title with the kind of object (the owner's hint first); the collector catalogues for that kind (pins: PinPics, PinTradingDB, Colnect, LastDodo; coins: Numista, Colnect, LastDodo; stamps: Colnect, LastDodo, Delcampe; else Colnect, LastDodo, WorthPoint); the item's own language (or what it shows, for English); and the marketplaces for prices (local ones by country or language, then eBay and Delcampe). No Wikipedia topic searches.
- The image search (Google Lens / Cloud Vision) runs first only when nothing on the item names it; otherwise only when the catalogue and marketplace searches found nothing (`ENABLE_LENS_FALLBACK`, default on). An item with nothing to go on and no image-search match isn't searched at all.
- Search cache (migration 10, `search_cache`): web and image search answers are kept for 7 days (keyed by a SHA-256 of the service and the words or photo bytes, at most 200 rows), so trying again costs no credits and no wait.
- Faster on a CPU: photos go to the vision model at most 896 px; Ollama keeps 4,096 tokens of context (a little more with several photos) instead of 8,192; temperature 0 (the repeat-loop retry stays). A separate text model reads the pages and writes (Settings → AI → Text model, default qwen2.5:3b; until it's downloaded the vision model writes). The vision model only reads the photo.
- The vision model is asked for a precise kind of object (enamel pin, epoxy dome pin, woven jacquard lanyard, commemorative stamp, circulation coin…).
- `node server/dist/cli/research.js --limit 5`: times Suggest from the photo on the latest items with a photo, step by step, without saving anything.
- `.env.example`: optional `OLLAMA_VISION_MODEL`, `OLLAMA_TEXT_MODEL`, `ENABLE_LENS_FALLBACK` defaults (validated at startup; Settings saved in the app win).

## 1.8.0 (2026-12-15)

- Items get a country or region and specifications (migration 9: `items.country`, `items.specs` JSON with known keys only: material, hardware, denomination, status, perforation, metal, mintMark; short plain texts, empty ones dropped). The form shows the specifications for the kind of collection, from its name in English, Portuguese or Dutch (pins/crachás/lanyards/keycords; stamps/selos/postzegels; coins/moedas/munten) or the item's category, plus any the item already has. Country is a list column under Origin; both are in the export.
- One "Catalogue ID / link" field: the code, or a pasted catalogue address, which keeps the link and reads the code (Colnect, Numista N#, LastDodo, PinPics PP, PinTradingDB). The research names a catalogue page without a number by the catalogue ("PinPics"), never a bare domain.
- Condition and rarity show what each choice means under the field (and as the option's tooltip). "How" has "Event / giveaway".
- "Hints for AI (optional)" above Suggest from the photo. The hint and the form's category, country and year go to the research (plain text, 200/60/60/30 characters): the hint and form are given to the vision model as the owner's words (not text on the item), the category and country replace the model's, and the first web search is the hint with the category.
- "Use it" fills only empty fields (name, description, category, country, rarity, value and the rest); the collection never changes.

## 1.7.0 (2026-12-15)

- Group by series or edition, in the photo grid and the list (on by default, "Group by series" next to the order turns it off; remembered in the browser). Series names are compared without regard to capitals and extra spaces; the header shows the spelling used most (on a tie, the one with capitals), the number of items and their estimated value together (value × quantity), and folds the series away when clicked. Items without a series (or "Unknown") come last under "Not in a series", or without a header when no item has a series. The chosen order applies inside each series.
- Suggest from the photo receives the collection's series names (up to 100, most used first). A series found on the web that is or contains one of them, word for word, becomes that name ("Amadora BD 34th" → "Amadora BD"); with no series found, a known series whose words are all on the item or in its suggested name is suggested, marked "as in this collection".

## 1.6.0 (2026-12-13)

- Edit photo, like MyGallery's editor: the crop button on each photo in the item opens it. Turn left or right, drag the crop frame or its corners, hold it to a shape (Free, 1:1, 4:3, 3:2, 16:9), and set brightness, contrast and saturation (double-click a slider to put it back). The preview shows the result; Save has the Umbrel make the photo from the untouched original with sharp (JPEG, 2,000 pixels at most on the long side, no metadata), so editing again never loses quality. The original is kept, and Undo edits brings it back. An edited photo keeps its place (and stays the cover) and gets a new id, so every screen shows the new version at once.
- Removing a photo, an item, a collection or a person also removes the originals kept for edited photos.

## 1.5.12 (2026-12-13)

- Google Lens: when the matches carry no shop prices, one more search of Lens's products for the same image adds up to 4 priced shop pages (2 SerpApi searches then, instead of 1). Pages Lens matched that can't be fetched are still read by their title (they were dropped before).
- The catalogue link is filled from a collector database's page about the item (e.g. PinPics) when it gives no number; PinPics is searched with the collector catalogues and PinTradingDB / DisneyPins count as collector databases.
- Object provenance is left out of the suggestion and the report when nothing documents the object (it said "Unverified" every time).
- Portuguese: films are "filme" (never "película"); a few Brazilian words a small model uses are replaced with Portugal's (equipa, telemóvel, ecrã, registo, contacto, autocarro).

## 1.5.11 (2026-12-13)

- Google Lens as the image search, through SerpApi (Settings → APIs → Google Lens (SerpApi); free plan 250 searches a month, one per suggestion). The cover photo is made a JPEG under 500 KB, uploaded to SerpApi and searched with Google Lens; the matching shops and pages are read like Cloud Vision's, and a shop price Lens gives for a page about this item counts towards the value. The key is checked when saved (SerpApi's account page, which costs no search). When Lens fails and a Cloud Vision key is saved, Cloud Vision answers instead and the report says why Lens failed.

## 1.5.10 (2026-12-13)

- The estimated value is now the average of the prices found on pages about this item, with the range and how many prices it is based on. Prices in dollars, pounds, yen and other currencies are converted to euros at the European Central Bank's daily reference rate (fetched from the ECB's fixed address, cached for 12 hours; when it can't be fetched, only euro prices count and the report says so). Sold prices and price guides count first; when there are none, asking prices in shops and listings are used and the report says so. Prices over three times or under a third of the median are left out and listed. "Use it" fills the average.
- A year or release date given by only one shop or listing about this same item is filled in, marked "(one shop or listing only)" in the report; it doesn't count towards object provenance.

## 1.5.9 (2026-12-13)

- A Google Cloud Vision key is tried before it is saved (one 1×1 image, from the free 1,000 a month): a refused key isn't saved and Settings says why, from Google's fixed reason codes: key not valid, Cloud Vision API not enabled, no billing account, key restricted to other APIs, websites or IP addresses. The same reasons appear in the report and the activity log when a saved key stops working. Google's own message text is never shown.

## 1.5.8 (2026-12-13)

- What Google's image search recognises now reaches the description: the writer is told Google's best guess and the names linked to the picture (film, characters, brand) and uses them when they fit what is visible; the suggested name is Google's guess when pages show the same picture and no page about the item gave a better one. Before, the image search only steered the web searches, so a Beauty and the Beast pin could come back without the film's name.
- The activity log records whether the image search ran (off, failed with its reason, or how many pages and names it found), without any content.

## 1.5.7 (2026-12-12)

- The time left during the first step (looking at the photo, which also loads the model from disk) no longer falls back to the whole run's usual time, which showed "Almost done…" at step 1 of 10. Until a step has finished, the usual time is shared over the steps still to come (at least a minute each, at least 3 minutes for the first), so "Almost done…" only shows in the last step.

## 1.5.6 (2026-12-12)

- The time left while "Suggest from the photo" runs follows the run itself: the server counts the model calls (look at the photo, read each page, write) and how long the finished ones took on this machine, and estimates the rest from that (server/src/ai/progress.ts). Before, it counted down from the median of past runs, which ended in "Almost done…" for many minutes once a run read more pages than earlier ones. Before the first call ends it still starts from the usual time.
- The waiting text says which page is being read and which step it is ("Reading and checking page 3 of 8… (step 4 of 10)").

## 1.5.5 (2026-12-12)

- Image search, for every collection: with a Google Cloud Vision key in Settings → APIs (new "Image search" group), "Suggest from the photo" first asks Google's Web Detection about the cover photo, like Google Lens. The pages that show this same picture count as pages about this item and are read first; Google's best guess and the names it links to the picture start the web searches (also in collector catalogues and Wikipedia), so items whose picture is known to the web are identified even when only a date is legible. The photo is sent inline (base64) with the key in a header to one fixed address; the answer is untrusted (plain text, http(s) pages, capped) and pages are read through the page reader that blocks private addresses (server/src/ai/research/lens.ts). The report shows what the image search found and how many pages show the picture. Without a key nothing changes and no photo leaves the Umbrel for it.

## 1.5.4 (2026-12-12)

- An item that only shows a date or a number (a pin with "2013") is no longer "identified" by it. Before, every page with "2013" and "pin" counted as being about the item, so other pins' year, maker and price were taken as its own (provenance "High"), similar items were unrelated, and facts about the year 2013 (Wikipedia) became the item's history (historical verification "High").
- Now a date or number alone is not a subject or a logo; such an item isn't searched in catalogues, listings or Wikipedia; no page counts as about it; facts about a subject are not checked ("Nothing on the item names what it shows"); visual identification is low; and the description describes only what is visible. Generic words (pin, enamel, badge, colours…) no longer identify an item either.
- Portuguese descriptions: "enamel" is "esmalte" (pin esmaltado), and more collectibles in Portugal's words (íman, emblema, moeda, selo, postal, caneca, dedal, medalha, nota).

## 1.5.3 (2026-12-12)

- Object provenance was nearly always "Unverified": of up to 25 search results only the six best-ranked were read, so catalogue and listing pages (ranks 8 and 9), the only ones about the item itself, rarely got a place. Now 8 pages are read and up to 4 places go to pages about the item (results of the item searches, or pages whose title and text hold most of the item's words); at most 2 pages of one website (pickSources).
- The item's details checked on pages about this item (year, maker, series, catalogue number) now count towards object provenance, with the documented levels: high with 2+ facts or details from 2+ websites, one ranked 1–5; medium with a source ranked 1–5, 2+ websites, or a catalogue entry that also gives the maker or year; else low.
- One more search in local marketplaces, chosen by the country shown on the item or else the language of its text (e.g. OLX and CustoJusto for Portugal, Leboncoin for France, Kleinanzeigen for Germany, Marktplaats, Subito, Allegro, Mercado Livre, Yahoo Auctions Japan…), in the language of the text (server/src/ai/research/markets.ts). Their pages count as listings.
- The report's "Searched for" shows how many results each search returned.

## 1.5.2 (2026-12-12)

- The AI report reads in European Portuguese when the app is in Portuguese: headings, field names, levels, subject types, source kinds and the fixed reasons are put into Portuguese line by line (web/src/lib/report-pt.ts), also for reports already kept with items. What the model or a web page wrote stays as written. The report is marked translate="no", so the page translator no longer mixes English and Portuguese word by word.
- The descriptions: the model writes the British English text first, then the same text in European Portuguese, with Portugal's usage spelled out in the prompt (no Brazilian forms, AO90 spelling, collectibles in Portugal's words, names and inscriptions kept as written).
- Portuguese texts: "por ex." everywhere, and a wrong agreement fixed ("só vê essas").

## 1.5.1 (2026-12-12)

- The AI report lists every field, also when nothing was seen or found ("—" in Layer 1; "not found", or "not researched" without web search, under Details), so every report has the same shape. Reports already kept with items change when Suggest from the photo runs again.
- A claim that only repeats the text printed on the item (e.g. "THE LAST SHIP BY STING THE MUSICAL") is no longer a verified fact: "It only repeats the text on the item."
- Subjects can be a "work" (show, musical, film, series, book, album, artwork) or a "person". The photo prompt explains each type; a "brand" or "organisation" whose name or inscription says musical, film, show… becomes a work. A work's or person's own website ranks like an event's (5).

## 1.5.0 (2026-12-12)

- Items have four new fields under **Origin**: Year or period, Maker or issuer, Series or edition, and Catalogue reference with a link (migration 7: five text columns, empty for existing items). They can be list columns, are searched and are in the data export (which now also holds rarity, value and the collection's own fields).
- The item form is grouped under headings: What it is, Origin, Condition and value, How you got it, Your fields, Storage and notes. The list shows its columns in the same topics, with a heading row over them and a line between topics; the Columns dialog lists them the same way and moves columns within their topic. The photo column no longer shrinks to nothing in a wide list.
- Suggest from the photo collects more:
  - The photo step also reads printed dates, maker's marks and small print, numbers, the language of the text and a country only when shown.
  - The app builds the searches itself: the exact text in quotes, what the item shows, one in the language of its text (Tavily "advanced", 2 credits each), then collector catalogues and listings (Colnect, Numista, WorthPoint, eBay, Delcampe, todocoleccion, Catawiki) and Wikipedia (basic). 5 searches, at most 6 sources of ~1,500 characters.
  - Each source is read on its own (one short text-only call per source), with the item's details the page gives.
  - Background facts may be a looser paraphrase (60 % of their words, 45 % with the quote, and at least two) than facts about the object (70 % / 50 %). Shops and listings count when two different websites say the same; the report marks those.
  - Year, maker, series, catalogue number, rarity and value are filled only from a page about this item that holds their words: year/maker/series from a ranked source or two websites, catalogue numbers from Colnect/Numista, rarity only in the scale's words, value only in euros from a price guide or a sold listing. Other prices are listed in the report, not used. A year printed on the item gives "c. 2016" when no source dates it.
  - The description comes in three paragraphs: what it is, what it represents, notable details.
  - "Use it" fills the new fields (only when empty), the collection's own fields named Country, Place, Year, Maker or Series, and adds the inscriptions to Notes. The suggestion shows what it found by topic, with the websites, and a list of similar items found.
  - The single "confidence" and "region" fields of a suggestion are gone (the three ratings already say it).

## 1.4.2 (2026-12-11)

- Settings keeps the same size on every tab: the four panels share one grid cell, so the page has the height of the tallest tab and switching tabs no longer moves the page or shows and hides the scrollbar. The app's scroll area keeps room for its scrollbar (`scrollbar-gutter: stable`), so content never shifts sideways. Hidden tabs are invisible and inert.

## 1.4.1 (2026-12-11)

- Inside a collection, items were grouped under the month they were added ("December 2026"), whatever date they have. Now the grid is grouped by the date you got them (month, or year when only a year is set; "No date" last) and that is the default order. Ordering by when items were added shows them without headings; those choices are now called "Last added first" and "First added first".
- The side panel's collection cards show square photos too, like Your collections and the grid inside a collection (they were a low strip that showed only the middle of tall photos).
- Phone: the search box gets its own row above I have / Wishlist and the order (its placeholder was cut off), and the item form's photos are smaller so the fields come into view sooner.

## 1.4.0 (2026-12-10)

- Settings → AI and Web research are one card. Provider, model, Claude model and web search save as soon as they are picked (same PUT endpoints, password confirmation unchanged); the Save buttons are gone.
- When AI Queue is in use the Ollama address field is hidden behind "Use another Ollama server". The model list shows the vision models in Ollama and the chosen one (plus the recommended one when none is downloaded); other suggestions, text-only models and a free model name are under "More models".
- Settings is split into four tabs in the shared UI kit (`SettingsPage`): General (the app's own settings, Notifications), Connections (APIs, Pocket ID, Public address), Account (Security, People) and Data (Activity, Your data). A tab with nothing in it for this person is hidden, every tab stays mounted (typed values survive a switch) and the chosen tab is kept for the browser tab's session.
- The activity log moved out of Security into its own Activity section under Data (new `activity` slot) and loads 10 events at a time; Signed-in devices folds into one line with the count (`SignedInDevices`).
- Hints that pointed to "APIs below" now say "Connections → APIs". No API, route or stored setting changed.

## 1.3.1 (2026-12-10)

- Items have a Quantity (migration 6: a whole number from 1 to 100,000, 1 for every item until now). It sits next to Category in the item form, is a list column (shown by default in collections whose columns were never changed) and shows as ×3 on a photo when it is more than 1. Collection counts and totals still count items, not copies.
- The collection cards on Your collections show their latest photos as squares in a tight row, cut the same way as the photo grid inside a collection, instead of a wide, low strip that cut tall items such as lanyards.

## 1.3.0 (2026-12-10)

- Uses the new AI Queue app (ai-queue/, its own Umbrel app) when it is installed: every Ollama call of Suggest from the photo goes through it with this app's own token (AI_QUEUE_TOKEN, derived per install in exports.sh) and the run's ticket, so CV Matcher, MyCollections and later apps take turns in one line. Without AI Queue, or with another Ollama address in Settings → AI, Ollama is called directly as before.
- While a run waits in that shared line, GET /api/describe-jobs/:id adds `shared: { ahead, apps }` and the item form says "Waiting for Ollama: 2 requests are ahead of yours (CV Matcher)." The app's own line (one photo at a time, at most 6 waiting) stays.
- A call through AI Queue may take up to 3 hours (waiting included); straight to Ollama it stays 60 minutes.
- Settings → AI says when AI Queue is in use (GET /api/settings/ai has `queue`).

## 1.2.5 (2026-12-10)

- "Ollama: prediction aborted, token repeat limit reached": Ollama stops a model that keeps repeating the same words, which a 3B model sometimes does when asked for JSON. Requests now use a light repeat penalty (1.1), and when Ollama stops one for repeating, the app tries once more with a little more variety (temperature 0.6, repeat penalty 1.25). If that also loops, the message says so in plain words.
- A Suggest from the photo error pops up as a notice and shows in a red box right under the Suggest button, instead of in small text at the bottom of the form.

## 1.2.4 (2026-12-10)

- Suggest from the photo kept failing when Ollama was busy: Ollama answers one request at a time, and other apps (CV Matcher) use it too, so a step could wait 15 minutes or more. The page now waits up to 2 hours (was about 30 minutes), a running job is kept up to 3 hours instead of being cleared after 30 minutes, and each request to Ollama may take up to 60 minutes (was 25).
- Suggest runs now go one at a time, in order (at most 6 waiting), and a waiting run says how many photos are ahead of it ("Waiting in line: 2 photos are ahead of yours"). Requests from other apps to Ollama can't be seen from here, so the page still says Ollama may be busy with another app when a run takes long.
- Pressing Suggest from the photo again while a run for that item is waiting or going joins it instead of sending the photos to the model a second time.
- After 5 minutes (or 1.5 × the usual time) the page says that Ollama may be busy with another app, and that closing the window doesn't stop the run.

## 1.2.3 (2026-12-09)

- Settings has the same layout and order of sections in every app: the app's own settings first, then Notifications, APIs, People, Pocket ID, Public address, Security and Your data. Sections an app doesn't have are left out. Every setting and saved value stays as it was.

## 1.2.2 (2026-12-09)

- Research no longer rejects every fact a small model writes in its own words. Each claim is now checked against the sentences of the sources: a sentence (or two neighbouring ones) must hold the claim's numbers, at least 70 % of its content words (50 % when it also holds the model's quote) and every object word it uses. Source ids are read however the model writes them ("S1", "[S1]", "Source 1", 1), a fact that cites the wrong source counts for the source that says it, and the source's own sentence is kept as the quote. Invented facts, wrong years and object claims backed only by event history stay unverified.
- Words printed together on an item ("Rio2016") are also searched in pages as their parts ("Rio 2016"), so the excerpts the model reads are about the item.
- Tags are removed from the app: the item form, the tag filter above a collection, the Tags column and the AI's tag suggestions. Tags already saved stay in the database (not shown, still found by search), so nothing is lost.
- Items have a Category (new column, migration 5). "Use it" puts the AI's category there instead of into the tags; the list's default columns are now Category, Condition, Got it and Price, and a Tags column chosen before shows Category in its place. Search also looks in the category.
- The item form groups related fields: Name, Category, Description; Condition and Rarity; Got it and How; Price and Estimated value; the collection's own fields; Kept where and Collection; Notes. The Columns list follows the same order, and Estimated value joins the default list columns next to Price.
- When the model returns no facts at all, Historical verification says so instead of "No historical fact could be matched".

## 1.2.1 (2026-12-09)

- The first web search API you add is used for research straight away; before, it also had to be chosen under Web research, so a Tavily key added under APIs could leave research off.

## 1.2.0 (2026-12-09)

- Settings → APIs: every outside service MyCollections uses, with its key, in one list. Add an API picks from the services the app can use.
- Web research can now use Real-Time Web Search on RapidAPI, Brave Search or Serper as well as Tavily. Add one under APIs, then choose it under Web research.
- The Anthropic key for Claude moved from AI descriptions to APIs. Keys you saved before keep working.

## 1.1.0 (2026-12-09)

- “Suggest from the photo” is now a research pipeline (the owner's spec of 9 Dec 2026), replacing the cataloguing prompt of 2 Dec: the vision model reads the photos (exact text, logos, colours, materials, features, observed vs interpreted subjects); the app searches the web with Tavily (at most 3 searches, 5 sources, pages read by the app when Tavily has no text); the model lists claims with quotes; the app checks every quote, number and object/subject layer itself; three deterministic confidence ratings; descriptions in pt-PT then en-GB from verified facts only. Rarity, value and country are no longer guessed.
- Settings → Web research: Tavily on or off, API key stored encrypted, admin only, password confirmation.
- Enhance photo: straighten (1–15°), crop to the item, grey-world white balance, contrast stretch, mild sharpening; a new JPEG next to the original (sharp 0.35.6).
- Photos can be reordered by dragging or with arrows; the order must name each photo once. Removing a photo asks for a second click and is logged.
- The description field holds up to 4,000 characters (two descriptions).

## 1.0.0 (2026-12-09)

- What's new is shorter: one entry per version, with only the changes you'll notice.
- Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).

## 0.7.0 (2026-12-05)

- Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.
- Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.
- Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.
- Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.

## 0.6.1 (2026-12-03)

- “Suggest from the photo” no longer fails with “Ollama isn't answering” when Ollama is busy with another app (like CV Matcher's job feed): it waits its turn, however long that takes, and the countdown keeps going.

## 0.6.0 (2026-12-03)

- Settings → AI checks each model in Ollama and shows which ones read photos. Text-only models, like mistral, are marked “Only reads text” and listed last, without a Use button.
- Choosing a text-only model for “Suggest from the photo” now says plainly that it can't read photos and names one that can, instead of Ollama's “Multimodal data provided…”.

## 0.5.0 (2026-12-02)

- Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.
- Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.
- Each person has their own collections and sees only those. What was already in the app now belongs to the first account.
- Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.
- AI settings are for admins.
- The AI model list shows every model installed in Ollama, also ones added later or by another app.

## 0.4.0 (2026-12-02)

- “Suggest from the photo” uses your new cataloguing prompt word for word: identification, country of origin, value with sold and asking prices, rarity on your scale, confidence and sources, with the description in English and Portuguese.
- With Claude, the AI searches the web for the item (when your Anthropic account allows it); a local model answers from the photos.
- “Use it” fills in the name, both descriptions, rarity, value, tags and the collection's Country field, and keeps the full report with the item (AI report, with clickable sources).
- Rarity uses your scale: Common, Uncommon, Rare, Very rare, Extremely rare, Unknown (items rated Scarce or Unique keep their rating).
- Photos view like a phone gallery: square photos edge to edge, grouped by month, the number of photos on items with several, the name on hover.
- Tap a photo while editing an item to see it full screen; swipe or use the arrows for the others.

## 0.3.1 (2026-12-02)

- “Suggest from the photo” keeps waiting through short connection drops (Wi-Fi, the tunnel, a phone locking) and shows the suggestion when the connection is back. Before, one dropped check stopped the wait with “Failed to fetch”, although the AI had finished on your Umbrel.
- A lost connection now says so plainly (“Can't reach the app right now…”) instead of “Failed to fetch”, the same in every app.

## 0.3.0 (2026-12-02)

- Rarity (from Common to Unique) and an estimated value for every item.
- Each collection can have its own fields (e.g. Country, Year, Series), shown in the item form.
- List view → Columns: choose which columns the table shows and in what order, per collection.
- “Suggest from the photo” uses your cataloguing prompt, looks at up to 4 photos of the item, and suggests a name, description, rarity and value range; “Use it” fills them in.
- Fixed: editing part of an item could reset fields that weren't sent (the app itself always sent the whole form).
- Forms line up: a hint under one field no longer pushes the fields next to it down, and buttons in a form sit level with the boxes (the same in every app).
- Settings → delete everything: a short label (Type DELETE to confirm) with what it removes underneath, instead of a sentence that wrapped.

## 0.2.0 (2026-12-02)

- AI waits count down: instead of a stopwatch of how long it has been running, you see about how long is left, worked out from how long the last runs took (the same in every app).
- “Suggest from the photo” starts from a sensible guess (about 1.5 min with a local model, 15 s with Claude) and learns from your own runs.

## 0.1.3 (2026-12-02)

- “Suggest from the photo” works on Umbrels whose graphics chip Ollama can't use (“Unsupported device”): the model now runs on the processor.

## 0.1.2 (2026-12-02)

- “Suggest from the photo” no longer fails with “Request failed (502)”: a local model often needs more than two minutes, and the request was cut off. The AI now works in the background and the suggestion appears when it's ready, also through your tunnel.

## 0.1.1 (2026-12-01)

- Dates in Settings and the activity log use Portuguese month names when Portuguese is chosen.
- A missing Portuguese text in Settings → Security is translated.

## 0.1.0 (2026-12-01)

- First release: collections, items (photos, description, tags, acquired, how, price, condition, kept at,
  notes, wishlist), photo upload (JPEG/PNG/WebP by magic bytes, 12 MB, 12 per item, shrunk in the browser),
  AI description from the cover photo (Ollama vision model by default, or Claude), wishlist, statistics,
  search; account, sessions, CSRF, headers, logging, public address, export and delete-all from the shared base.

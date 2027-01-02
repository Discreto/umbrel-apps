/** What's new lists only what a person would notice: new or removed features and fixes they'd feel.
 *  A patch release (x.y.1, x.y.2…) adds its notes to its x.y entry and moves that entry's version and date to it;
 *  it gets no entry of its own. Leave out alignment, wording, AI/Ollama internals and "the same in every app" polish:
 *  those stay in CHANGELOG.md / the commit. */
/** Release notes shown in What's new (newest first). Keep CHANGELOG.md in step. */
export interface Release { version: string; date: string; title: string; summary: string; items: string[] }

export const RELEASES: Release[] = [
  {
    version: "1.30.1", date: "2027-01-02", title: "Details that fit what you collect",
    summary: "Lanyards by area, series you can rename, and only the fields each kind of collection needs.",
    items: [
      "Rename a series, or change its maker, from its own page: tap the pencil. All its items change with it.",
      "Only the details that fit what you collect are shown: seal and packer for sugar packets, width and clip for lanyards, and so on. Edit collection lets you choose the kind yourself.",
      "Lanyards and pins can have an area, such as Football clubs or Telecommunications. Albums can then be seen By maker or By area.",
      "A series doesn't need an order any more: lanyards have none unless you say so, and any series can turn its numbers on or off.",
      "Sixteen more areas to choose from, such as Pharmaceuticals, Politics, Cities and countries, and Plain, no print.",
      "Inside an area, and in a series without numbers, the pictures are larger and shown whole, so a long lanyard is easy to see.",
    ],
  },
  {
    version: "1.29.1", date: "2027-01-01", title: "Your keys in one place",
    summary: "With the new app MyKeys, you add a key once for all your apps.",
    items: [
      "Keys you saved here show up in MyKeys. Confirm them there and nothing else changes.",
      "Settings → AI offers only what works now: an AI with a key, and Ollama when it is running.",
      "Without MyKeys, you add keys here as before.",
      "Settings → APIs can check whether your RapidAPI key works for this app's service.",
    ],
  },
  {
    version: "1.28.1", date: "2026-12-28", title: "Series like a collector's catalogue",
    summary: "Each series has its own page, with your items in order and the ones you miss.",
    items: [
      "Open a series in Albums to see it like a collector's catalogue: its details on top, and your items framed and in number order.",
      "The ones you miss show as empty places. Tap one to add it, with its maker, series and number already filled in.",
      "Items have a new field, Number in the series. The pencil on a series adds its logo, how many items it has, its reference, size, date and more.",
      "The Collections page starts with your figures: the largest collection's banner is gone.",
    ],
  },
  {
    version: "1.27.0", date: "2026-12-28", title: "Search and compare by picture",
    summary: "Your photo is searched on the web and compared with the pictures on the pages found.",
    items: [
      "With a Google Lens or Google Cloud Vision key, your photo is searched on the web on every scan, not only when the item has no words on it.",
      "Your photo is compared with the pictures on up to 8 pages found. Each similar item shows its picture and says Same item, Looks the same, Another design or Another thing.",
      "A page whose picture shows your exact item, with its words, can now fill the year, series, reference and value. A page that shows another design never does.",
    ],
  },
  {
    version: "1.26.0", date: "2026-12-28", title: "Sugar packets, and stricter facts",
    summary: "Portuguese sugar packets are looked for where collectors catalogue and sell them, and only pages that name your item fill its fields.",
    items: [
      "Sugar packets from Portugal are looked for in Pacotada, Colnect, LastDodo, OLX, CustoJusto, Todocoleccion and Delcampe when Google finds nothing, by the brand and by the words on the packet.",
      "Year, series, catalogue reference, rarity and value come only from pages that name what is written on the item, not just its brand. Otherwise they stay Unknown.",
      "Other items of the same brand are listed under Similar items found, and their prices under Other prices seen.",
      "The report says when a fact is about the brand or product in general, not about your exact item.",
    ],
  },
  {
    version: "1.25.1", date: "2026-12-28", title: "Searching the way local collectors do",
    summary: "When Google is paused, items are searched in their own country's language, and you can retry with one tap.",
    items: [
      "When Google is paused or finds nothing, the search uses the language of the item's country: a sugar packet from Portugal is looked for as pacote de açúcar and saqueta de açúcar, and in Colnect.",
      "Retry search: when Google asks for a pause, the result says until when, and one tap searches again after that.",
      "Words already in a longer inscription are not listed again, and the language of the text comes only from words you can read, not from the brand's country.",
      "A name taken from a web page is shown in the language of the app; the report keeps the page's own title apart from what is written on the item.",
      "When Google blocks the search (no quota, plan or billing), the app now says so and shows Google's answer, instead of a time to retry that never works.",
      "A short Google limit is waited out once during the scan, so most scans finish with Google's results.",
      "Settings → AI counts completed, refused and failed Google searches apart.",
    ],
  },
  {
    version: "1.24.0", date: "2026-12-27", title: "A new look",
    summary: "The same look as MyTrips: a menu at the top, round cards and large covers.",
    items: [
      "The start screen opens with your largest collection behind its latest photo, then your figures.",
      "The menu is at the top, and on a phone at the bottom with a + to add something. Language, light or dark, Settings and Sign out are under your initial.",
      "The side panel is a card of its own; the « button folds it away.",
    ],
  },
  {
    version: "1.23.0", date: "2026-12-27", title: "Items like MyGallery",
    summary: "A collection now looks like your photo gallery, and an item opens full screen on its photo.",
    items: [
      "Your items are shown like the photos in MyGallery: each in its own shape, in rows that fill the screen, by month, country or series.",
      "A bar on the right jumps through the months and years, or through the countries.",
      "An item opens full screen with only its photo: Info shows its details beside it, Edit opens the form, and a swipe or the arrow keys go to the next item.",
      "On a phone, the Edit item window no longer slides sideways when an item has a long catalogue link.",
    ],
  },
  {
    version: "1.22.2", date: "2026-12-27", title: "Cut out with Google",
    summary: "Enhance photo can let Google find the item, so cut-outs stop losing parts of it, and fixing them works like PicsArt.",
    items: [
      "Cut out with Google: in Enhance photo, choose With Google and your Gemini finds the item, so the cut-out follows its outline instead of taking parts of it away. The photo is sent to Google, as the enhancer says; On this Umbrel works as before and is used whenever Google can't help.",
      "Fixing the cut-out works like PicsArt: Restore and Erase brushes over the original shown faintly, tap an area to restore or erase all of it, a bigger brush, and zoom up to 3×.",
      "An item's main photo is shown whole, not cropped to a square.",
      "Zoom into photos when viewing them: pinch, double-tap, the mouse wheel or the + and − buttons, and drag to move around.",
      "Suggest from the photo: a maker, series or price never comes from a blog, news article or page that doesn't name the item.",
      "The AI report lists each inscription once, says how often and on which photo it was read, and keeps logos or names it recognised apart from what is written on the item.",
      "Colours read through glare on glossy, domed or foil items are marked as uncertain and not filled in.",
      "Each web page is cited once, its title is shown without its website twice, and with no source at all the value, rarity and catalogue stay Unknown.",
      "When no page names the item, Research identification is built from the maker and series (or the kind and its key inscription) instead of staying empty.",
      "Install MyCollections on your phone: in Chrome on Android, open the ⋮ menu and choose Install app (or Add to home screen). It opens full screen, with its own icon.",
    ],
  },
  {
    version: "1.21.0", date: "2026-12-19", title: "Printed facts and a country filter",
    summary: "Suggest from the photo trusts what is printed on the item, Use it replaces the details, and a collection can be filtered and ordered by country.",
    items: [
      "What the item says comes first: a year, maker or series printed on it is kept and marked \"from the photo\". When a web page says something else, both are shown under Sources disagree.",
      "When Gemini answers without searching Google, it is asked once more to search.",
      "An item no page names is named from its own words (\"Pacote de açúcar APPACDM Portalegre 2003\"), never from its colours or drawing.",
      "A price counts only as an amount with its currency; Rio2016 and Rio 2016 are the same series; Rarity needs two websites.",
      "Google searches left today and this month are shown under Suggest from the photo (an estimate counted by the app), with a link to Google AI Studio.",
      "Use it now replaces every field the AI found; fields it left empty and your Notes stay as they are, and nothing is saved until you press Save.",
      "New Country filter in a collection, with flags and how many items each country has, in photos, list and albums; and a By country order.",
    ],
  },
  {
    version: "1.20.9", date: "2026-12-19", title: "Search with Google",
    summary: "With Gemini, Suggest from the photo now lets Gemini search Google itself, like the Gemini app, so it finds the same listings and prices.",
    items: [
      "Gemini searches Google for your item, its listings and prices, and the pages it finds are read and checked by the app like any other source.",
      "It's on by default and can be turned off in Settings → AI → Search with Google. Google gives 5,000 of these searches a month free, then bills them to your Gemini key.",
      "When Google Search adds nothing, the report now says why.",
      "Only prices of your exact item count towards Estimated value; similar items, mixed sets and other editions are listed apart.",
      "A promotional item from a local shop (such as a Vomar pin showing \"MEXICO\") is now searched as that shop's country's item, in its language and on its marketplaces; the country shown on it is listed as the motif.",
      "When Google's search quota runs out, Search with Google pauses for a while and your items are researched with the other web search straight away.",
      "Catalogue reference is filled only with one item's own reference, never a count such as \"32 items\".",
      "Enhance photo keeps your photo's size instead of zooming in on the item; tick \"Crop to the item\" to crop it as before.",
      "The Description field is removed, and the AI never fills in Notes.",
      "Settings → AI shows how many Google searches are left today and this month, against limits you can change, with a link to Google AI Studio.",
      "Fewer wrong guesses: no inscriptions read from a mascot, no franchise named from a look-alike, no campaign founding year as the item's year, and no generic series.",
      "Sources show the page's own title, and accented letters on Portuguese pages are kept.",
      "New Albums view in a collection: one album per maker or issuer, inside it one album per series plus \"Not in a series\", and inside those the items. Handy for sugar packets and other series.",
      "Why Google Search through Gemini gave no page is now on its own line in the report, never among the searches.",
      "A page counts as used only when a kept field, price or fact comes from it. Company, finance, press-release, category and social-media pages are never taken for the item; a company's page may only confirm the maker.",
      "An item listing on another country's eBay or shop counts when it names the item, like the same shop's other mirrors.",
      "A price counts only when its listing shows the item's own words, not the brand alone (a Segafredo packet of another blend is a similar item).",
      "A brand printed on the item stays among the logos on every scan, and the report shows where the brand comes from (Havana Club: Cuba) apart from the item's country.",
      "The country is kept in one spelling (Brasil → Brazil) and shown in Portuguese in the Portuguese report; the photo's own reading stays in the log.",
      "\"Enhance photo\" is now in Edit photo (the crop button on any photo), so it works on any photo, not only the cover.",
      "Fix the cut-out: when Enhance takes away part of the item, paint it back with Keep, or paint leftover background away with Remove; Keep more makes the parts the cut-out was unsure of solid. Undo stroke and Clear take it back.",
    ],
  },
  {
    version: "1.19.5", date: "2026-12-17", title: "Research like an assistant",
    summary: "With Gemini or Claude, Suggest from the photo now writes its own searches and reads all the results together before filling the fields.",
    items: [
      "The AI writes four short searches from what your photo shows, always with the main name on the item, and searches the whole web.",
      "It reads all the results at once and fills Year, Maker, Series, Country, Rarity, Catalogue reference and Estimated value from the results that support them. Each field is still checked against those results.",
      "Results from another brand or country, museum owner notes and listing numbers are still left out, and prices in any currency are converted to euros, per item for packs.",
      "When no price turns up, it searches marketplaces and price pages again and reads each line that names your item. Material and Colours are filled from the photo, and the specifications now fit the kind of item: lanyards get Colours and Clip / attachment instead of Hardware / backing.",
      "Promotional items are searched with the campaign they most likely belong to (for example a supermarket's World Cup pins), so their prices are easier to find.",
      "There is always one plain search with the text on your item, prices in a listing's or catalogue's fields are read too, and a price for a whole set is shown apart instead of being taken as one item's price.",
      "Searches use your item's own name and the years and edition numbers printed on it, in its language. Prices only count from listings that name your item; other years and similar items are shown apart, duplicate and copied sources are left out, and web addresses are written correctly.",
      "Prices are read only from shops, marketplaces and catalogues, never from news or award pages. When no listing is for your exact item, listings of the same series give a marked ballpark.",
    ],
  },
  {
    version: "1.18.6", date: "2026-12-17", title: "Second search with the product's name",
    summary: "Suggest from the photo searches again with the names the first results give, and fills more fields from official and local pages.",
    items: [
      "When the first search finds what your item is called and who issues it (for example \"Vrijheidspin\" by the Nationaal Comité 4 en 5 mei), a second search uses those names, on the web and on local marketplaces.",
      "The issuer's own website, webshop and social media posts now count as official sources.",
      "Country, Series, Year or period (for example c. 2018–2026), Rarity and Estimated value can now be filled from those pages, each marked in the report. A price for a pack is shown per item.",
      "Prices are also looked up on the issuer's own webshop, Rarity is Common for official campaign material, pages that only share a word with your item are no longer listed as sources, and descriptions keep the inscription exactly as written.",
      "A pack price on the issuer's own webshop (for example 5 pins for €7,50) now fills Estimated value per item, and the report uses UK spelling throughout.",
      "The “Hints for AI” box is gone (you check what was read before the search anyway), and searches always start with the text on your item, such as “sitee ÉVORA”.",
      "Prices in dollars, pounds or reais are converted to euros for Estimated value, and Series and Catalogue reference no longer pick up a museum's owner note or a listing number.",
      "When the pages read give no price, Estimated value comes from the prices in search results that name your item, marked as such.",
      "Suggest from the photo no longer reads shops from another country that share a name with your item, or a brand's pages that don't mention the item.",
    ],
  },
  {
    version: "1.17.0", date: "2026-12-16", title: "Fuller entries for local items",
    summary: "Suggest from the photo searches in your item's language and fills the issuer, rarity and value from the series when pages back them.",
    items: [
      "Items with Portuguese (or Spanish, French…) text are searched in that language across the whole web, including campaign and local collector pages and local marketplaces.",
      "Maker or issuer can be the organiser of the campaign or series (e.g. FENACERCI), Rarity can be Common when pages say millions were distributed, and Estimated value can come from listings of the same series. Each is marked so you know where it came from.",
      "Descriptions are fuller: what it shows, the campaign behind it, details and collector notes, each sentence still checked.",
    ],
  },
  {
    version: "1.16.0", date: "2026-12-16", title: "No facts from other items",
    summary: "Suggest from the photo reads only pages about your item, and fills only what it could check.",
    items: [
      "Catalogue, shop and listing pages about another item are never read, so their names and facts can't end up in your item.",
      "Year, maker, series, catalogue reference, rarity and value are filled only when a page about your item backs them; otherwise they stay Unknown.",
      "With little checked, the description says only what the photo shows and what was verified.",
      "The suggestion names the AI that wrote it correctly, including Gemini.",
      "Searches use the whole phrase on your item (for example \u201cPirilampo Mágico 2008\u201d pin), and accented letters from websites show correctly.",
    ],
  },
  {
    version: "1.14.2", date: "2026-12-16", title: "Gemini for Suggest from the photo",
    summary: "Settings → AI can use Google Gemini: quick, with answers in a fixed form.",
    items: [
      "Settings → AI → Gemini (Google, cloud): Gemini reads the photos and writes the suggested descriptions. Add your key from Google AI Studio in Connections → APIs (new AQ. keys and older AIza keys both work). The photos go to Google.",
      "Answers keep to a fixed form, and anything Gemini can't see or find stays Unknown. The same checks as before remove any sentence nothing backs.",
      "When Gemini is busy, the app waits and tries again before giving up.",
      "Your own SearXNG can be the web search, and the same search is never run twice.",
    ],
  },
  {
    version: "1.13.0", date: "2026-12-16", title: "Countries with their flags",
    summary: "Country or region is a list of every country, with its flag, and regions and former countries (England, the Azores, the Soviet Union…). Type to find one.",
    items: [
      "Country or region is a list of every country, with its flag, and regions and former countries (England, the Azores, the Soviet Union…). Type to find one.",
      "The country shows its flag in the item, the list and when you check what the AI read. Names typed before are recognised.",
    ],
  },
  {
    version: "1.12.0", date: "2026-12-16", title: "Descriptions checked sentence by sentence",
    summary: "Only what the photo shows or a page about your item says, and you can check what the AI read.",
    items: [
      "Every sentence of a suggested description is checked, not only its numbers: a name, a country, who made or issued it, that it is official, what it means or commemorates, or what is on the back must come from the photo or from a fact on a page about this item. Anything else is left out, and the report lists what was removed and why.",
      "No sentence about meaning or symbolism without a verified fact, and Google Lens' look-alike names are only used when a page about your item names them too.",
      "When the photo, the image search and the pages disagree on the country, the country is Unknown. A name from a page must share a word with your item.",
      "Settings → AI → Confirm what the AI read before searching (off by default): Suggest from the photo stops after reading the photo, so you can correct the category, country and inscriptions first.",
      "Enhance photo has brightness, contrast and sharpness sliders; changing them or the background doesn't cut the item out again.",
    ],
  },
  {
    version: "1.11.0", date: "2026-12-16", title: "See it first, then Edit",
    summary: "An item opens to look at; Edit shows the form.",
    items: [
      "Opening an item shows its photos and details topic by topic, with only what you filled in. Tap a photo to see it large.",
      "Edit opens the form, with the photos, Suggest from the photo, Enhance photo and Delete. Adding an item still opens the form straight away.",
    ],
  },
  {
    version: "1.10.3", date: "2026-12-16", title: "Photos on a clean background",
    summary: "Enhance photo cuts the item out and sets it on a background that suits it.",
    items: [
      "Enhance photo cuts the item out of its photo, on your Umbrel, evens out the light and crops it with an even margin.",
      "Auto picks a background that contrasts with the item: dark for light items, light for dark ones. Or choose off-white, soft grey, dark slate, matte black, any colour, or transparent.",
      "You see a preview before anything is saved. Apply adds the result next to the original, which stays as it was.",
      "Suggest from the photo is quicker on your Umbrel: the cover photo is read in full detail and the others smaller, and fewer web pages are read.",
      "Suggestions only use facts from pages about your item, a catalogue reference needs its number, and names on the item are never translated.",
      "Pages, names and facts about an item from another country are left out: a Spanish pin no longer gets the name of a Russian one.",
    ],
  },
  {
    version: "1.9.0", date: "2026-12-15", title: "Research without guesses",
    summary: "“Unknown” instead of guesses, fewer and better searches, and quicker on your Umbrel.",
    items: [
      "Year, maker, series, catalogue reference, rarity and value say “Unknown” when no page about the item gives them, instead of a guess.",
      "At most four searches, all for the collectible itself: its title, the collector catalogues for its kind (PinPics, Numista, Colnect, LastDodo…), its own language, and marketplaces for prices. No more Wikipedia topics.",
      "Google Lens is only used when the item has no readable name, or when the other searches found nothing.",
      "Searches are remembered for a week: trying an item again is quicker and costs no search credits.",
      "Settings → AI has a text model for reading pages and writing (qwen2.5:3b by default). The vision model only reads the photo.",
    ],
  },
  {
    version: "1.8.0", date: "2026-12-15", title: "A fuller item form",
    summary: "Country, specifications, one catalogue field, and hints for the AI.",
    items: [
      "Items have a country or region, and specifications for the kind of collection: material and hardware for pins and lanyards; denomination, status and perforation for stamps; denomination, metal and mint mark for coins.",
      "Catalogue reference and link are one field: type the code, or paste the catalogue page's address and the code is read from it (Colnect, Numista, LastDodo, PinPics).",
      "Condition and rarity explain each choice under the field. Rarity has “Unknown”, and “How” has “Event / giveaway”.",
      "“Hints for AI” above Suggest from the photo: what you know about the item, used first. The category, country and year you filled in are used too.",
      "“Use it” only fills empty fields: what you typed or chose stays as it is.",
    ],
  },
  {
    version: "1.7.0", date: "2026-12-15", title: "Grouped by series",
    summary: "Items of the same series or edition are shown together.",
    items: [
      "A collection groups its items by series or edition, in the photo grid and in the list. Each series has a header with how many items it has and what they are worth together; click it to fold the series away.",
      "Series names match whatever their capitals and spaces (“Amadora BD” and “amadora bd” are one series). Items without a series come last, and the order you chose applies inside each series.",
      "“Group by series” next to the order turns grouping off and on.",
      "Suggest from the photo uses the series names already in the collection: “Amadora BD 34th” becomes “Amadora BD”.",
    ],
  },
  {
    version: "1.6.0", date: "2026-12-13", title: "Edit photos",
    summary: "Crop, turn and adjust an item's photos, like in MyGallery.",
    items: [
      "Each photo in an item has an Edit photo button: turn it left or right, crop it (free or to a shape: 1:1, 4:3, 3:2, 16:9), and set its brightness, contrast and saturation.",
      "The original is kept: edit again at any time, or Undo edits to bring it back.",
    ],
  },
  {
    version: "1.5.12", date: "2026-12-13", title: "Where it comes from",
    summary: "Suggest from the photo finds more, and the item form is grouped by topic.",
    items: [
      "Items have a year or period, a maker or issuer, a series or edition, and a catalogue reference with a link. They can be columns in the list.",
      "The item form, the list and the Columns dialog are grouped by topic: What it is, Origin, Condition and value, How you got it, Your fields, Storage and notes.",
      "Suggest from the photo searches collector catalogues, sold listings and Wikipedia too, and reads every source on its own.",
      "It fills the year, maker, series, catalogue number, rarity and value only when a page about this item says so, and shows where each came from.",
      "The estimated value is the average of the prices found on pages about this item, in any currency, converted to euros at the European Central Bank's daily rate. Sold prices and price guides count first, otherwise asking prices; “Use it” fills in the average.",
      "A year or release date given by only one shop or listing is filled in too, marked as such in the report.",
      "Google Lens can be the image search (Settings → APIs → Google Lens (SerpApi), free for 250 searches a month): it finds the shops and pages showing the same item, with their prices. Google Cloud Vision stays as the fallback.",
      "When Google Lens's matches show no prices, it also looks at Lens's shopping results for the same picture, so the value has prices to work with.",
      "A collector database's page about the item (PinPics and others) fills the catalogue link, also when it gives no number.",
      "Object provenance is shown only when a source documents the object; it no longer says “Unverified” on every item.",
      "Portuguese descriptions use Portugal's words: “filme”, not “película”.",
      "The description has three short paragraphs: what it is, what it represents and its details. The text on the item goes into Notes.",
      "The suggestion lists similar items it found, with links.",
      "The AI report shows every field, also the ones where nothing was found.",
      "Shows, musicals, films and books are named as such, and the text on the item no longer counts as a checked fact.",
      "In Portuguese, the AI report is in Portuguese too, and the Portuguese descriptions are written as in Portugal.",
      "Pages about the item itself (catalogues and listings) are always read, and the year, maker or catalogue number they confirm now count towards object provenance.",
      "It also searches the local marketplaces of the country the item comes from, and the report shows how many results each search returned.",
      "An item that only shows a date or a number is no longer matched to other items or events of that year: the suggestion describes only what is visible.",
      "Image search, like Google Lens, for every collection: add a Google Cloud Vision key in Settings → APIs and the suggestion first finds the web pages that show the same picture, and what it recognises (the film, the characters) goes into the name and description. The key is checked when you add it, and Settings says what to fix in Google Cloud.",
      "While it works, the time left follows the real run, and it shows which page it is reading and which step it is on.",
    ],
  },
  {
    version: "1.4.2", date: "2026-12-11", title: "Simpler Settings",
    summary: "Settings is split into four tabs, and the AI settings fit in one short card.",
    items: [
      "Settings → AI is one card: who describes the photo, the model and checking the facts on the web. Each choice is saved straight away.",
      "With AI Queue, the Ollama address stays out of sight; “Use another Ollama server” brings it back.",
      "The model list shows the models in Ollama that read photos; the others are under More models.",
      "Settings has four tabs: General for what the app does, Connections for APIs, Pocket ID and the public address, Account for your password, devices and people, and Data for the activity log and your data.",
      "Signed-in devices fold into one line with how many there are; open it to see the list.",
      "The activity log has its own section under Data and shows 10 events at a time.",
      "Items are grouped by the date you got them, not the day you added them, and the side panel shows square photos too.",
    ],
  },
  {
    version: "1.3.1", date: "2026-12-10", title: "Quantity",
    summary: "Say how many of an item you have, and collection photos as squares.",
    items: [
      "Items have a Quantity, next to Category. It's a list column, and a photo shows ×3 when you have more than one.",
      "Your collections shows each collection's photos as squares, the same way as inside the collection.",
    ],
  },
  {
    version: "1.3.0", date: "2026-12-10", title: "One line for the AI",
    summary: "With the AI Queue app, your apps take turns with Ollama, and you see who is ahead.",
    items: [
      "Install AI Queue from the store and MyCollections, CV Matcher and later apps take turns with Ollama in one line.",
      "Suggest from the photo then shows how many requests are ahead of yours, and from which apps, for example “Waiting for Ollama: 2 requests are ahead of yours (CV Matcher).”",
      "Settings → AI says when AI Queue is in use.",
    ],
  },
  {
    version: "1.2.5", date: "2026-12-10", title: "Research finds more facts",
    summary: "Facts from the web are checked against what the sources say, not word for word.",
    items: [
      "Research now checks each fact against the sentences of its sources, so a fact in the AI's own words, or with the wrong source number, is no longer thrown out. Facts no source states still are.",
      "Text printed together on an item, such as “Rio2016”, also finds pages that write “Rio 2016”.",
      "Tags are gone. Items have a Category instead, which “Use it” fills in and the list shows as a column.",
      "The item form puts related fields side by side, such as Price and Estimated value, or Condition and Rarity.",
      "When the AI gets stuck repeating itself it tries once more by itself, and a Suggest error now pops up instead of hiding at the bottom.",
      "Suggest from the photo shows your place in the queue, no longer gives up while Ollama is busy with another app, and pressing it again joins the same run.",
    ],
  },
  {
    version: "1.2.1", date: "2026-12-09", title: "APIs, and more web searches",
    summary: "All your keys under Settings → APIs, and more search services for research.",
    items: [
      "Settings → APIs: every outside service MyCollections uses, with its key, in one list. Add an API picks from the services the app can use.",
      "Web research can now use Real-Time Web Search on RapidAPI, Brave Search or Serper as well as Tavily. Add one under APIs, then choose it under Web research.",
      "The Anthropic key for Claude moved from AI descriptions to APIs. Keys you saved before keep working.",
      "The first web search API you add is used for research straight away; before, it also had to be chosen under Web research.",
    ],
  },
  {
    version: "1.1.0", date: "2026-12-09", title: "Researched descriptions, Enhance photo",
    summary: "Suggestions checked against web sources, a photo tidy-up, and photos in any order.",
    items: [
      "“Suggest from the photo” now researches the item on the web (add a free Tavily key in Settings → Web research) and keeps only facts a source really supports. The report lists its sources and what couldn't be verified.",
      "Three confidence ratings, each with its reason: visual identification, historical verification and object provenance.",
      "Descriptions come in European Portuguese first, then British English, written from verified facts only. Rarity and value are no longer guessed.",
      "Enhance photo: a tidied copy of the cover photo (straightened, cropped to the item, colour and light corrected, sharpened) is added next to the original.",
      "Reorder an item's photos by dragging them or with their arrows. Removing a photo asks for a second click.",
    ],
  },
  {
    version: "1.0.0", date: "2026-12-09", title: "Version 1.0",
    summary: "A shorter What's new, and version 1.0.",
    items: [
      "What's new is shorter: one entry per version, with only the changes you'll notice.",
      "Version 1.0: from now on, a new feature raises the middle number (1.1, 1.2…) and a fix the last one (1.0.1).",
    ],
  },
  {
    version: "0.7.0", date: "2026-12-05", title: "Sign in with Pocket ID",
    summary: "Sign in with a passkey through Pocket ID, your own sign-in server.",
    items: [
      "Sign in with Pocket ID: one passkey (Face ID, fingerprint or your phone) through your own Pocket ID server opens the app. Your account, role and data here stay as they are, and your password keeps working.",
      "Link your Pocket ID once in Settings → Pocket ID, or on the sign-in page by entering your password once. Accounts are never matched by name or email.",
      "Someone new can sign in with Pocket ID and ask for an account; an admin approves it in Settings → People, as before. People who only use Pocket ID confirm critical actions with their passkey.",
      "Admins connect the app to Pocket ID in Settings → Pocket ID. A Pocket ID sign-in lasts at most 24 hours, so someone removed in Pocket ID is out by the next day.",
    ],
  },
  {
    version: "0.6.1", date: "2026-12-03", title: "Which models read photos",
    summary: "Text-only models are marked, with a clear message.",
    items: [
      "Settings → AI checks each model in Ollama and shows which ones read photos. Text-only models, like mistral, are marked “Only reads text” and listed last, without a Use button.",
    ],
  },
  {
    version: "0.5.0", date: "2026-12-02", title: "People and admins",
    summary: "Several people, each with their own data, approved by an admin.",
    items: [
      "Several people can use the app: on the sign-in page anyone can ask for an account, and an admin approves or turns it down in Settings → People. Admins can also switch requests off.",
      "Admins and regular users: the first account is the admin. Admins add people, make others admin, turn accounts off or on, set new passwords and look after the settings that are the same for everyone.",
      "Each person has their own collections and sees only those. What was already in the app now belongs to the first account.",
      "Lost your password and your recovery codes? The Umbrel's owner can still get in: the app gives a folder name to create in its data folder with Umbrel's Files app, then you choose a new password.",
    ],
  },
  {
    version: "0.4.0", date: "2026-12-02", title: "Your cataloguing prompt, a gallery view",
    summary: "A full identification report from your prompt, photos like a phone gallery, and a photo viewer.",
    items: [
      "“Suggest from the photo” uses your new cataloguing prompt word for word: identification, country of origin, value with sold and asking prices, rarity on your scale, confidence and sources, with the description in English and Portuguese.",
      "“Use it” fills in the name, both descriptions, rarity, value, tags and the collection's Country field, and keeps the full report with the item (AI report, with clickable sources).",
      "Rarity uses your scale: Common, Uncommon, Rare, Very rare, Extremely rare, Unknown (items rated Scarce or Unique keep their rating).",
      "Photos view like a phone gallery: square photos edge to edge, grouped by month, the number of photos on items with several, the name on hover.",
      "Tap a photo while editing an item to see it full screen; swipe or use the arrows for the others.",
    ],
  },
  {
    version: "0.3.1", date: "2026-12-02", title: "Rarity, your own fields and columns",
    summary: "Rarity and value per item, fields and columns per collection, and a sharper AI.",
    items: [
      "Rarity (from Common to Unique) and an estimated value for every item.",
      "Each collection can have its own fields (e.g. Country, Year, Series), shown in the item form.",
      "List view → Columns: choose which columns the table shows and in what order, per collection.",
      "“Suggest from the photo” uses your cataloguing prompt, looks at up to 4 photos of the item, and suggests a name, description, rarity and value range; “Use it” fills them in.",
    ],
  },
  {
    version: "0.2.0", date: "2026-12-02", title: "AI countdown",
    summary: "“Suggest from the photo” shows about how long is left.",
    items: [
      "AI waits count down: instead of a stopwatch of how long it has been running, you see about how long is left, worked out from how long the last runs took (the same in every app).",
    ],
  },
  {
    version: "0.1.3", date: "2026-12-02", title: "Your collections, with photos",
    summary: "A catalogue for your pins, lanyards, coins and anything else you collect, with photos, details, a wishlist and AI descriptions.",
    items: [
      "Collections shown as covers of their latest items; inside, items as photo cards or a list, with search, tags and order.",
      "Each item: photos (the first is the cover), description, tags, when and how you got it, price, condition and where it's kept.",
      "“Suggest from the photo”: an AI describes the item. Ollama on your Umbrel by default, so photos stay home; Claude if you prefer.",
      "Wishlist of what you're still looking for, and statistics per collection and year.",
      "Português (Portugal) or English (UK); your own sign-in, Public address, export and delete-all.",
    ],
  },
];

export const LATEST = RELEASES[0]!;
const SEEN_KEY = "mycollections-seen-release";
export function hasUnseenRelease(): boolean {
  try { return localStorage.getItem(SEEN_KEY) !== LATEST.version; } catch { return false; }
}
export function markReleasesSeen() {
  try { localStorage.setItem(SEEN_KEY, LATEST.version); } catch { /* private mode */ }
}

/* Reference data: countries, default categories and rules, known merchant websites. */

// [iso2, iso3, English name, other names (Dutch / Portuguese / local), currency]
export const COUNTRY_DATA: [string, string, string, string[], string][] = [["NL", "NLD", "Netherlands", ["NEDERLAND", "HOLLAND", "PAISES BAIXOS"], "EUR"], ["BE", "BEL", "Belgium", ["BELGIE", "BELGIQUE", "BELGIEN", "BELGICA"], "EUR"], ["LU", "LUX", "Luxembourg", ["LUXEMBURG", "LUXEMBURGO"], "EUR"], ["DE", "DEU", "Germany", ["DUITSLAND", "DEUTSCHLAND", "ALEMANHA"], "EUR"], ["FR", "FRA", "France", ["FRANKRIJK", "FRANCA"], "EUR"], ["PT", "PRT", "Portugal", [], "EUR"], ["ES", "ESP", "Spain", ["SPANJE", "ESPANA", "ESPANHA"], "EUR"], ["IT", "ITA", "Italy", ["ITALIE", "ITALIA"], "EUR"], ["AT", "AUT", "Austria", ["OOSTENRIJK", "OSTERREICH", "OESTERREICH"], "EUR"], ["IE", "IRL", "Ireland", ["IERLAND", "IRLANDA"], "EUR"], ["GR", "GRC", "Greece", ["GRIEKENLAND", "GRECIA", "HELLAS"], "EUR"], ["FI", "FIN", "Finland", ["FINLANDIA", "SUOMI"], "EUR"], ["EE", "EST", "Estonia", ["ESTLAND", "EESTI"], "EUR"], ["LV", "LVA", "Latvia", ["LETLAND", "LATVIJA"], "EUR"], ["LT", "LTU", "Lithuania", ["LITOUWEN", "LIETUVA"], "EUR"], ["SK", "SVK", "Slovakia", ["SLOWAKIJE", "SLOVENSKO"], "EUR"], ["SI", "SVN", "Slovenia", ["SLOVENIE", "SLOVENIJA"], "EUR"], ["HR", "HRV", "Croatia", ["KROATIE", "CROACIA", "HRVATSKA"], "EUR"], ["MT", "MLT", "Malta", [], "EUR"], ["CY", "CYP", "Cyprus", ["CYPRUS", "CHIPRE"], "EUR"], ["GB", "GBR", "United Kingdom", ["VERENIGD KONINKRIJK", "ENGLAND", "ENGELAND", "REINO UNIDO", "SCOTLAND"], "GBP"], ["CH", "CHE", "Switzerland", ["ZWITSERLAND", "SCHWEIZ", "SUISSE", "SUICA"], "CHF"], ["NO", "NOR", "Norway", ["NOORWEGEN", "NORGE", "NORUEGA"], "NOK"], ["SE", "SWE", "Sweden", ["ZWEDEN", "SVERIGE", "SUECIA"], "SEK"], ["DK", "DNK", "Denmark", ["DENEMARKEN", "DANMARK", "DINAMARCA"], "DKK"], ["IS", "ISL", "Iceland", ["IJSLAND", "ISLANDIA"], "ISK"], ["PL", "POL", "Poland", ["POLEN", "POLSKA", "POLONIA"], "PLN"], ["CZ", "CZE", "Czechia", ["TSJECHIE", "CESKO", "CZECH REPUBLIC", "CHEQUIA"], "CZK"], ["HU", "HUN", "Hungary", ["HONGARIJE", "MAGYARORSZAG", "HUNGRIA"], "HUF"], ["RO", "ROU", "Romania", ["ROEMENIE", "ROMENIA"], "RON"], ["BG", "BGR", "Bulgaria", ["BULGARIJE"], "BGN"], ["RS", "SRB", "Serbia", ["SERVIE", "SRBIJA"], "RSD"], ["ME", "MNE", "Montenegro", [], "EUR"], ["AL", "ALB", "Albania", ["ALBANIE"], "ALL"], ["TR", "TUR", "Turkey", ["TURKIJE", "TURKIYE", "TURQUIA"], "TRY"], ["MA", "MAR", "Morocco", ["MAROKKO", "MARROCOS", "MAROC"], "MAD"], ["TN", "TUN", "Tunisia", ["TUNESIE", "TUNISIE"], "TND"], ["EG", "EGY", "Egypt", ["EGYPTE", "EGITO"], "EGP"], ["CV", "CPV", "Cape Verde", ["KAAPVERDIE", "CABO VERDE"], "CVE"], ["ZA", "ZAF", "South Africa", ["ZUID-AFRIKA", "AFRICA DO SUL"], "ZAR"], ["AE", "ARE", "United Arab Emirates", ["VERENIGDE ARABISCHE EMIRATEN", "EMIRADOS", "DUBAI", "ABU DHABI"], "AED"], ["IL", "ISR", "Israel", [], "ILS"], ["US", "USA", "United States", ["VERENIGDE STATEN", "ESTADOS UNIDOS"], "USD"], ["CA", "CAN", "Canada", [], "CAD"], ["MX", "MEX", "Mexico", ["MEXICO"], "MXN"], ["BR", "BRA", "Brazil", ["BRAZILIE", "BRASIL"], "BRL"], ["AR", "ARG", "Argentina", ["ARGENTINIE"], "ARS"], ["CL", "CHL", "Chile", [], "CLP"], ["CO", "COL", "Colombia", ["COLOMBIE"], "COP"], ["PE", "PER", "Peru", [], "PEN"], ["CR", "CRI", "Costa Rica", [], "CRC"], ["CU", "CUB", "Cuba", [], "CUP"], ["DO", "DOM", "Dominican Republic", ["DOMINICAANSE REPUBLIEK", "REPUBLICA DOMINICANA"], "DOP"], ["CW", "CUW", "Curacao", ["CURACAO"], "ANG"], ["AW", "ABW", "Aruba", [], "AWG"], ["SR", "SUR", "Suriname", [], "SRD"], ["JP", "JPN", "Japan", ["JAPAO"], "JPY"], ["CN", "CHN", "China", [], "CNY"], ["HK", "HKG", "Hong Kong", [], "HKD"], ["KR", "KOR", "South Korea", ["ZUID-KOREA", "COREIA DO SUL"], "KRW"], ["TH", "THA", "Thailand", ["TAILANDIA"], "THB"], ["VN", "VNM", "Vietnam", ["VIETNAME"], "VND"], ["ID", "IDN", "Indonesia", ["INDONESIE", "BALI"], "IDR"], ["MY", "MYS", "Malaysia", ["MALEISIE", "MALASIA"], "MYR"], ["SG", "SGP", "Singapore", ["SINGAPURA"], "SGD"], ["PH", "PHL", "Philippines", ["FILIPIJNEN", "FILIPINAS"], "PHP"], ["IN", "IND", "India", [], "INR"], ["LK", "LKA", "Sri Lanka", [], "LKR"], ["AU", "AUS", "Australia", ["AUSTRALIE"], "AUD"], ["NZ", "NZL", "New Zealand", ["NIEUW-ZEELAND", "NOVA ZELANDIA"], "NZD"]];

/** ISO3 codes that are also ordinary words; only trusted after "Land:". */
export const AMBIGUOUS_ISO3 = new Set(["ARE", "BEL", "BRA", "CAN", "CUB", "DOM", "EST", "FIN", "IND", "ISR", "MAR", "MEX", "PER"]);

// name, color, kind, fixed, icon, parent
export const DEFAULT_CATEGORIES: [string, string, "expense" | "income" | "transfer", 0 | 1, string, string | null][] = [["Groceries","#2f9e44","expense",0,"shopping-cart",null],["Restaurants & cafés","#f08c00","expense",0,"utensils",null],["Transport","#1971c2","expense",0,"train-front",null],["Travel & holidays","#0ca678","expense",0,"plane",null],["Shopping","#c2255c","expense",0,"shopping-bag",null],["Entertainment","#7048e8","expense",0,"ticket",null],["Health","#e03131","expense",0,"heart-pulse",null],["Mortgage","#94A3B8","expense",1,"house",null],["Home & furniture","#a87b5d","expense",0,"house",null],["VvE","#7c8ba1","expense",1,"landmark",null],["Bank costs","#A1A1AA","expense",1,"credit-card",null],["Utilities","#1098ad","expense",1,"plug",null],["Energy","#f59f00","expense",1,"zap","Utilities"],["Heating","#e8590c","expense",1,"flame","Utilities"],["Water","#339af0","expense",1,"droplet","Utilities"],["Internet & TV","#15aabf","expense",1,"wifi","Utilities"],["Mobile phone","#0b7285","expense",1,"smartphone","Utilities"],["Insurance","#5c7cfa","expense",1,"shield",null],["Subscriptions","#ae3ec9","expense",1,"repeat",null],["Taxes & government","#868e96","expense",1,"landmark",null],["Cash","#a9a28f","expense",0,"banknote",null],["Other","#adb5bd","expense",0,"circle-help",null],["Salary & income","#37b24d","income",0,"wallet",null],["Transfers & savings","#ced4da","transfer",0,"arrow-left-right",null]];

/**
 * Built-in keyword rules (regular expressions, matched case-insensitively against the
 * counterparty name and description). Tuned for Dutch and Portuguese merchants.
 * noCard=1: ignores payments at a card terminal, so lunch in the VodafoneZiggo office canteen
 * isn't counted as your internet bill.
 */
// category, pattern, direction, noCard
export const DEFAULT_RULES: [string, string, "any" | "out" | "in", 0 | 1][] = [
  ["Mortgage", "hypothe|mortgage|cr[eé]dito habita", "out", 1],
  ["VvE", "\\bvve\\b|vereniging van eigenaars|owners association|condom[ií]nio", "out", 1],
  ["Bank costs", "kosten oranjepakket|kosten tweede rekeninghouder|kosten .*pakket|bankkosten|account fee|comiss[aã]o de manuten|basic package fee", "out", 0],
  ["Heating", "stadsverwarming|warmtelink|eneco warmte|vattenfall warmte|warmtebedrijf|ennatuurlijk", "out", 1],
  ["Home & furniture", "ikea|westwing|koloniaal teakhuis|kwantum|leen bakker|\\bjysk\\b|sohome|home24|loods 5|xenos|zara home|maisons du monde", "out", 0],
  ["Restaurants & cafés", "cafeteria|kantine|canteen|bedrijfsrestaurant|catering|\\bhq\\b.*\\bcce\\b", "out", 0],
  ["Groceries", "albert heijn|\\bah to go\\b|\\bah \\d|jumbo|\\blidl|\\baldi\\b|plus supermarkt|\\bdirk\\b|\\bcoop\\b|\\bspar\\b|ekoplaza|picnic|vomar|hoogvliet|pingo doce|continente|intermarch|mercadona|carrefour|auchan|minipre[cç]o|\\brewe\\b|\\bedeka\\b|delhaize|colruyt|tesco|sainsbury|gall ?& ?gall|slijterij|\\bmitra\\b", "out", 0],
  ["Restaurants & cafés", "restaurant|\\bcaf[eé]\\b|coffee|koffie|\\bbar\\b|pizz|mcdonald|burger king|\\bkfc\\b|starbucks|thuisbezorgd|uber ?\\*? ?eats|deliveroo|domino|febo|\\bpastelaria|\\btasca\\b|brasserie|bakkerij|bakery|trattoria|osteria|taverna|gelat|tapas|pret a manger|dishoom|cervejaria|marisqueira|churrasqueira|boulangerie|patisserie|food market|time out market", "out", 0],
  ["Travel & holidays", "\\bklm\\b|transavia|easyjet|ryanair|\\btap air|\\btap portugal|vueling|lufthansa|wizz ?air|booking\\.com|airbnb|hotel|expedia|hostel|\\bcorendon|\\btui\\b|sunweb|schiphol", "out", 0],
  ["Transport", "ns groep|\\bns\\b.*reizigers|\\bns-|ov-chipkaart|translink|\\bgvb\\b|\\bret\\b|\\bhtm\\b|\\barriva|connexxion|\\bshell\\b|\\besso\\b|\\bbp\\b|tinq|tango|totalenergies|\\bgalp\\b|q-park|parkeer|parking|\\bparkmobile|yellowbrick|\\buber\\b|\\bbolt\\b|swapfiets|\\bcp comboios|\\bmetro|ferr(y|ies)", "out", 0],
  ["Energy", "vattenfall|eneco|essent|greenchoice|vandebron|budget energie|energiedirect|engie|powerpeers|frank energie|tibber|\\bedp\\b|\\bgalp energia|endesa|iberdrola|stadsverwarming|warmtelink", "out", 1],
  ["Water", "waternet|evides|vitens|\\bpwn\\b|brabant water|\\bwml\\b|dunea|oasen|waterbedrijf|\\bepal\\b|[aá]guas d", "out", 1],
  ["Internet & TV", "ziggo|\\bkpn\\b|delta fiber|\\bcaiway|odido thuis|youfone thuis|\\bmeo\\b|\\bnos\\b|vodafone thuis", "out", 1],
  ["Mobile phone", "vodafone|t-mobile|odido|tele2|simyo|lebara|\\bben\\b|youfone|hollandsnieuwe|lycamobile", "out", 1],
  ["Insurance", "verzeker|insurance|seguro|centraal beheer|interpolis|\\bohra\\b|\\bfbto\\b|zilveren kruis|\\bcz\\b|\\bvgz\\b|menzis|\\bunive\\b|\\banwb\\b", "out", 1],
  ["Health", "apotheek|pharmacy|farm[aá]cia|huisarts|tandarts|dentist|fysio|ziekenhuis|hospital|\\bgp\\b|optician|opticien|\\bhans anders|specsavers", "out", 0],
  ["Subscriptions", "netflix|spotify|disney|\\bdazn\\b|google one|sport ?tv|eleven sports|benfica ?tv|viaplay|videoland|apple\\.com|itunes|google \\*|youtube|\\bhbo\\b|\\bmax\\b.*stream|icloud|chatgpt|openai|anthropic|claude\\.ai|dropbox|microsoft|adobe|patreon", "out", 0],
  ["Entertainment", "path[eé]|vue cinema|kinepolis|ticketmaster|eventim|\\bmuse(um|o|i|e)\\b|basic-fit|sportschool|\\bgym\\b|\\bsteam\\b|playstation|nintendo|xbox|efteling", "out", 0],
  ["Shopping", "bol\\.com|amazon|coolblue|zalando|\\bhema\\b|\\baction\\b|mediamarkt|primark|\\bh ?& ?m\\b|decathlon|kruidvat|\\betos\\b|blokker|gamma|praxis|karwei|wehkamp|\\bzara\\b|uniqlo|fnac|worten|\\bel corte", "out", 0],
  ["Taxes & government", "belastingdienst|gemeente|waterschap|\\bcjib\\b|\\brdw\\b|autoridade tribut|\\bfinan[cç]as\\b", "out", 1],
  ["Cash", "geldautomaat|\\batm\\b|cash withdrawal|levantamento|opname", "out", 0],
  ["Salary & income", "salaris|salary|\\bloon\\b|vencimento|ordenado|\\buwv\\b|toeslag|teruggaaf|refund", "in", 0],
  ["Transfers & savings", "spaarrekening|savings|\\bsparen\\b|poupan[cç]a|revolut|\\bwise\\b|bunq|tikkie|top-?up|eigen rekening|own account", "any", 0],
];

/** Merchant → website, to fetch the shop's own icon. */
export const KNOWN_LOGOS: [string, string][] = [
  ["albert heijn|\\bah to go\\b", "ah.nl"],
  ["jumbo", "jumbo.com"],
  ["\\blidl", "lidl.nl"],
  ["\\baldi\\b", "aldi.nl"],
  ["dirk v|\\bdirk\\b", "dirk.nl"],
  ["plus supermarkt", "plus.nl"],
  ["picnic", "picnic.app"],
  ["ekoplaza", "ekoplaza.nl"],
  ["pingo doce", "pingodoce.pt"],
  ["continente", "continente.pt"],
  ["mercadona", "mercadona.es"],
  ["carrefour", "carrefour.com"],
  ["\\bns groep|\\bns reizigers|ns-", "ns.nl"],
  ["\\bgvb\\b", "gvb.nl"],
  ["\\bshell\\b", "shell.com"],
  ["\\buber\\b(?! ?\\*? ?eats)", "uber.com"],
  ["uber ?\\*? ?eats", "ubereats.com"],
  ["\\bbolt\\b", "bolt.eu"],
  ["swapfiets", "swapfiets.nl"],
  ["thuisbezorgd", "thuisbezorgd.nl"],
  ["deliveroo", "deliveroo.nl"],
  ["starbucks", "starbucks.com"],
  ["mcdonald", "mcdonalds.com"],
  ["burger king", "burgerking.nl"],
  ["\\bklm\\b", "klm.com"],
  ["transavia", "transavia.com"],
  ["easyjet", "easyjet.com"],
  ["ryanair", "ryanair.com"],
  ["\\btap air|\\btap portugal", "flytap.com"],
  ["vueling", "vueling.com"],
  ["booking\\.com", "booking.com"],
  ["airbnb", "airbnb.com"],
  ["vattenfall", "vattenfall.nl"],
  ["eneco", "eneco.nl"],
  ["essent", "essent.nl"],
  ["greenchoice", "greenchoice.nl"],
  ["vandebron", "vandebron.nl"],
  ["waternet", "waternet.nl"],
  ["vitens", "vitens.nl"],
  ["evides", "evides.nl"],
  ["ziggo", "ziggo.nl"],
  ["\\bkpn\\b", "kpn.com"],
  ["odido|t-mobile", "odido.nl"],
  ["vodafone", "vodafone.nl"],
  ["zilveren kruis", "zilverenkruis.nl"],
  ["centraal beheer", "centraalbeheer.nl"],
  ["interpolis", "interpolis.nl"],
  ["\\banwb\\b", "anwb.nl"],
  ["netflix", "netflix.com"],
  ["spotify", "spotify.com"],
  ["disney", "disneyplus.com"],
  ["videoland", "videoland.com"],
  ["bol\\.com", "bol.com"],
  ["amazon", "amazon.nl"],
  ["coolblue", "coolblue.nl"],
  ["zalando", "zalando.nl"],
  ["\\bhema\\b", "hema.nl"],
  ["\\baction\\b", "action.com"],
  ["ikea", "ikea.com"],
  ["mediamarkt", "mediamarkt.nl"],
  ["decathlon", "decathlon.nl"],
  ["kruidvat", "kruidvat.nl"],
  ["\\betos\\b", "etos.nl"],
  ["path[e\u00e9]", "pathe.nl"],
  ["basic-fit", "basic-fit.com"],
  ["ing hypothe|\\bing\\b", "ing.nl"],
  ["rabobank", "rabobank.nl"],
  ["abn amro", "abnamro.nl"],
  ["revolut", "revolut.com"],
  ["belastingdienst", "belastingdienst.nl"],
  ["\\bpaypal", "paypal.com"],
  ["apple\\.com|itunes", "apple.com"],
  ["google", "google.com"],
];

export const CARD_PAYMENT_PATTERN = "betaalautomaat|pasvolgnr|\\bbea\\b|betaalpas|pasnr|card_payment|\\bterm:|apple pay|google pay|\\bcompra\\b";

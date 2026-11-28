"use strict";
// VPN providers and the countries they have servers in (ISO 3166-1 alpha-2).
// Hand-maintained, approximate lists compiled from the providers' public server pages.
// Providers add and drop locations often: pick "Custom list" in Settings to override.
// Pure data, no I/O, so the browser test page can use this file unchanged.

const LIST_DATE = "2026-11";

const L = (s) => Object.freeze(s.split(/\s+/).filter(Boolean));

const NORD = L(`AL AD AR AM AU AT AZ BS BD BE BZ BM BT BO BA BR BN BG KH CA KY CL CO CR HR CY CZ DK DO EC EG SV EE FI FR
  GE DE GH GR GL GU GT HN HK HU IS IN ID IE IM IL IT JM JP JE KZ KE LA LV LB LI LT LU MY MT MX MD MC MN ME MA
  MM NP NL NZ NG MK NO PK PA PG PY PE PH PL PT PR RO RS SG SK SI ZA KR ES LK SE CH TW TH TT TR UA AE GB US UY UZ VE VN`);

const MULLVAD = L(`AL AU AT BE BR BG CA CL CO HR CY CZ DK EE FI FR DE GR HK HU ID IE IL IT JP MY MX NL NZ NG NO PE PH PL
  PT RO RS SG SK SI ZA ES SE CH TH TR UA GB US`);

const AVAST = L(`AR AU AT BE BR BG CA CL CZ DK FI FR DE GR HK HU IN IE IL IT JP LU MY MX NL NZ NO PL PT RO SG SK ZA
  KR ES SE CH TR UA GB US`);

// Order: roughly by popularity. `all: true` means virtual locations in (nearly) every country.
const VPNS = Object.freeze([
  { id: "nordvpn", name: "NordVPN", countries: NORD },
  { id: "expressvpn", name: "ExpressVPN", countries: L(`AL DZ AD AR AM AU AT AZ BS BD BE BT BM BO BA BR BN BG KH CA KY CL
    CO CR HR CY CZ DK DO EC EG EE FI FR GE DE GH GR GU GT HN HK HU IS IN ID IE IM IL IT JM JP JE KZ KE LA LV LB LI LT LU
    MO MY MT MX MD MC MN ME MA MM NP NL NZ NG MK NO PK PA PE PH PL PT PR RO RS SG SK SI ZA KR ES LK SE CH TW TH TT TR UA
    AE GB US UY UZ VE VN`) },
  { id: "surfshark", name: "Surfshark", countries: L(`AL DZ AD AO AR AM AU AT AZ BS BH BD BE BZ BM BT BO BA BR BN BG KH
    CA CL CO CR HR CY CZ DK DO EC EG EE FI FR GE DE GH GR GL GT HN HK HU IS IN ID IE IM IL IT JP KZ KE LA LV LB LI LT LU
    MY MT MX MD MC MN ME MA MZ MM NP NL NZ NG MK NO PK PA PG PY PE PH PL PT PR QA RO RS SG SK SI ZA KR ES LK SE CH TW TH
    TT TR UA AE GB US UY UZ VE VN`) },
  { id: "protonvpn", name: "Proton VPN", countries: L(`AL DZ AO AR AM AU AT AZ BH BD BE BT BA BR BG KH CA TD CL CO CR HR
    CY CZ DK EC EG SV EE ET FI FR GE DE GH GR HK HU IS IN ID IQ IE IL IT JP JO KZ KE KW LV LB LY LT LU MY MT MU MX MD MN
    ME MA MZ MM NP NL NZ NG MK NO OM PK PA PE PH PL PT PR QA RO RW SA SN RS SG SK SI SO ZA KR SS ES LK SD SE CH TW TJ TZ
    TH TG TN TR TM UG UA AE GB US UY UZ VE VN YE`) },
  { id: "cyberghost", name: "CyberGhost", countries: L(`AL DZ AD AO AR AM AU AT BS BD BE BA BR BG KH CA CL CO CR HR CY CZ
    DK DO EC EG EE FI FR GE DE GH GR GL HK HU IS IN ID IE IM IL IT JP KZ KE LA LV LB LI LT LU MO MY MT MX MD MC MN ME MA
    NP NL NZ NG MK NO PK PA PH PL PT QA RO RS SG SK SI ZA KR ES LK SE CH TW TH TR UA AE GB US UY VE VN`) },
  { id: "pia", name: "Private Internet Access", countries: L(`AL DZ AD AR AM AU AT BS BD BE BO BA BR BG KH CA CL CN CO CR
    HR CY CZ DK EC EG EE FI FR GE DE GR GL GT HK HU IS IN ID IE IM IL IT JP KZ LV LI LT LU MO MY MT MX MD MC MN ME MA NP
    NL NZ NG MK NO PA PE PH PL PT QA RO RS SA SG SK SI ZA KR ES LK SE CH TW TR UA AE GB US UY VE VN`) },
  { id: "mullvad", name: "Mullvad", countries: MULLVAD },
  { id: "ipvanish", name: "IPVanish", countries: L(`AL AR AU AT BE BA BR BG CA CL CO CR HR CY CZ DK EE FI FR GE DE GR HK
    HU IS IN ID IE IL IT JP KR LV LT LU MY MX MD NL NZ MK NO PE PH PL PT RO RS SG SK SI ZA ES SE CH TW TH TR UA AE GB US
    VN`) },
  { id: "purevpn", name: "PureVPN", countries: L(`AR AU AT BH BE BR BG KH CA CL CO CR CZ DK EG EE FI FR DE GR HK HU IS IN
    ID IE IL IT JP KZ KE LV LT LU MY MT MX MD NL NZ NG NO PK PA PE PH PL PT QA RO SA SG SK SI ZA KR ES LK SE CH TW TH TR
    UA AE GB US UY VN`) },
  { id: "windscribe", name: "Windscribe", countries: L(`AL AR AU AT AZ BE BA BR BG KH CA CL CO HR CY CZ DK EC EE FI FR GE
    DE GH GR HK HU IS IN ID IE IL IT JP KZ KE LV LT LU MY MX MD MC NL NZ MK NO PK PA PE PH PL PT RO RS SG SK SI ZA KR ES
    SE CH TW TH TR UA AE GB US VN`) },
  { id: "hotspotshield", name: "Hotspot Shield", countries: L(`AR AM AU AT BS BD BE BA BR BG KH CA CL CO CR HR CY CZ DK DO
    EC EG EE FI FR GE DE GH GR GT HK HU IS IN ID IE IL IT JM JP KZ KE KG LA LV LT LU MO MY MT MX MD MC MN ME MA NP NL NZ
    NG MK NO PK PA PY PE PH PL PT PR QA RO SA RS SG SK SI ZA KR ES LK SE CH TW TH TR UA AE GB US UY UZ VE VN`) },
  { id: "hideme", name: "hide.me", countries: L(`AL DZ AR AM AU AT AZ BS BD BE BO BA BR BG KH CA CL CO CR HR CY CZ DK EC
    EG EE FI FR GE DE GR GL HK HU IS IN ID IE IM IL IT JP KZ KE LV LT LU MY MT MX MD MC MN ME MA NL NZ NG MK NO PK PA PE
    PH PL PT RO RS SG SK SI ZA KR ES LK SE CH TW TH TR UA AE GB US UY UZ VE VN`) },
  { id: "hma", name: "HMA (Hide My Ass)", all: true, countries: L("") },
  { id: "tunnelbear", name: "TunnelBear", countries: L(`AR AU AT BE BR BG CA CL CO CY CZ DK EE FI FR DE GR HU IS IN ID IE
    IL IT JP KE LV LT MY MX MD NL NZ NG NO PE PH PL PT RO RS SG SK SI ZA KR ES SE CH TW TH TR UA GB US`) },
  { id: "privatevpn", name: "PrivateVPN", countries: L(`AL AR AU AT BE BA BR BG CA CL CO CR HR CY CZ DK EE FI FR DE GR HK HU
    IS IN ID IE IL IT JP LV LT LU MY MX MD NL NZ MK NO PA PE PH PL PT RO RS SG SK SI ZA KR ES SE CH TW TH TR UA AE GB US
    VN`) },
  { id: "vyprvpn", name: "VyprVPN", countries: L(`DZ AR AU AT BH BE BR BG CA CL CO CR CZ DK EG FI FR DE GR HK HU IS IN ID
    IE IL IT JP KR LV LT LU MO MY MT MX NL NZ NO PA PH PL PT QA RO SA SG SK SI ES SE CH TW TH TR UA AE GB US UY VN`) },
  { id: "ivacy", name: "Ivacy", countries: L(`AR AU AT BH BE BR BG CA CL CO CR CZ DK EG EE FI FR DE GR HK HU IS IN ID IE IL
    IT JP KZ KE LV LT LU MY MT MX MD NL NZ NG NO PK PA PE PH PL PT QA RO SA SG SK SI ZA KR ES LK SE CH TW TH TR UA AE GB
    US VN`) },
  { id: "privadovpn", name: "PrivadoVPN", countries: L(`AR AU AT BE BR BG CA CL CO HR CZ DK FI FR DE GR HK HU IS IN ID IE
    IL IT JP KR MY MX NL NZ NO PH PL PT RO RS SG ZA ES SE CH TW TR UA AE GB US`) },
  { id: "astrill", name: "Astrill", countries: L(`AU AT BE BR BG CA CL CO CR CZ DK EE FI FR DE GR HK HU IS IN ID IE IL IT
    JP KZ LV LT LU MY MX MD NL NZ NO PA PH PL PT RO RS SG SK ZA KR ES SE CH TW TH TR UA AE GB US VN`) },
  { id: "fastestvpn", name: "FastestVPN", countries: L(`AU AT BE BR BG CA CL CZ DK EE FI FR DE GR HK HU IS IN IE IL IT JP LV
    LT LU MY MX MD NL NZ NO PL PT RO RS SG SK ZA KR ES SE CH TW TH TR UA AE GB US`) },
  { id: "torguard", name: "TorGuard", countries: L(`AU AT BE BR BG CA CL CZ DK FI FR DE GR HK HU IS IN IE IL IT JP LV LT LU
    MY MX MD NL NZ NO PL PT RO RS SG SK ZA KR ES SE CH TW TH TR UA AE GB US VN`) },
  { id: "ivpn", name: "IVPN", countries: L(`AU AT BE BR BG CA CZ DK FI FR DE GR HK HU IS IL IT JP LU MY MX NL NZ NO PL PT RO
    RS SG SK ZA ES SE CH UA GB US`) },
  { id: "strongvpn", name: "StrongVPN", countries: L(`AU AT BE BR CA CZ DK FI FR DE HK IN IE IL IT JP LU MX NL NO PL PT RO
    SG ZA KR ES SE CH TR GB US`) },
  { id: "airvpn", name: "AirVPN", countries: L("AT BE BG CA CH CZ DE ES FI FR GB HK IT JP LT LV NL NO PL RO RS SE SG UA US") },
  { id: "mozillavpn", name: "Mozilla VPN", countries: MULLVAD },
  { id: "nortonvpn", name: "Norton VPN", countries: L(`AU AT BE BR CA CZ DK FI FR DE HK HU IN IE IL IT JP MX NL NZ NO PL RO
    SG ZA ES SE CH GB US`) },
  { id: "mcafee", name: "McAfee VPN", countries: L(`AR AU AT BE BR CA CL CZ DK FI FR DE HK HU IN IE IL IT JP LU MY MX NL NZ
    NO PL PT RO SG ZA KR ES SE CH TW TR AE GB US`) },
  { id: "bitdefender", name: "Bitdefender VPN", countries: L(`AR AU AT BE BR BG CA CL CZ DK EG FI FR DE GR HK HU IN ID IE IL
    IT JP KR LU MY MX NL NZ NO PK PH PL PT RO SA SG SK ZA ES SE CH TW TH TR UA AE GB US VN`) },
  { id: "avast", name: "Avast SecureLine VPN", countries: AVAST },
  { id: "avg", name: "AVG Secure VPN", countries: AVAST },
  { id: "kaspersky", name: "Kaspersky VPN", countries: L(`AR AU AT BE BR BG CA CL CO CZ DK EG FI FR DE GR HK HU IN ID IE IL
    IT JP KZ LV LT LU MY MX MD NL NZ NO PK PH PL PT RO SG SK ZA KR ES SE CH TW TH TR UA AE GB US VN`) },
]);

// Not providers, but valid choices in the VPN dropdown.
const SPECIAL = Object.freeze([
  { id: "custom", name: "Custom list" },
  { id: "none", name: "No VPN" },
]);
const IDS = new Set([...VPNS.map((v) => v.id), ...SPECIAL.map((v) => v.id)]);
const byId = new Map(VPNS.map((v) => [v.id, v]));

/**
 * What the report needs to know about the chosen VPN.
 * -> { id, name, covers(cc) -> boolean } or null for "none"
 */
function vpnFor(settings) {
  const id = settings.vpnProvider;
  if (id === "none") return null;
  if (id === "custom") {
    const set = new Set(settings.customVpnCountries || []);
    return { id, name: "your VPN", covers: (cc) => set.has(cc) };
  }
  const v = byId.get(id) || byId.get("nordvpn");
  const set = new Set(v.countries);
  return { id: v.id, name: v.name, covers: (cc) => v.all === true || set.has(cc) };
}

// For the browser: every choice, with its country list.
function catalog() {
  return {
    updated: LIST_DATE,
    vpns: VPNS.map((v) => ({ id: v.id, name: v.name, all: v.all === true, countries: [...v.countries] })),
    special: SPECIAL.map((v) => ({ ...v })),
  };
}

module.exports = { VPNS, SPECIAL, IDS, vpnFor, catalog, LIST_DATE, NORD };

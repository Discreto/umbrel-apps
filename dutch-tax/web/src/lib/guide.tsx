import type { ReactNode } from "react";
import { BD } from "@tax/shared";

export const L = {
  how: BD + "nl/belastingaangifte/content/hoe-aangifte-inkomstenbelasting-doen",
  digid: "https://www.digid.nl",
  wr: BD + "nl/box-3/content/werkelijk-rendement-belastingaangifte",
  ext: BD + "nl/belastingaangifte/content/ik-moet-aangifte-doen-maar-ik-wil-graag-uitstel-kan-dat",
  after: BD + "bldcontentnl/belastingdienst/prive/inkomstenbelasting/hoe_werkt_inkomstenbelasting/aangifte_doen/wat_gebeurt_er_na_de_aangifte",
  obj: BD + "nl/bezwaar-en-beroep/content/eisen-bezwaar",
  fix: BD + "nl/belastingaangifte/content/ik-heb-een-foutje-ontdekt",
  red: BD + "nl/bezwaar-en-beroep/content/verzoek-om-vermindering-van-aanslag-inkomstenbelasting",
  late: BD + "nl/bezwaar-en-beroep/content/te-laat-voor-bezwaar-wat-nu",
  proc: "https://download.belastingdienst.nl/academie/kennisnetwerk/dl/proces_inkomstenbelasting.pdf",
  nav: BD + "bldcontentnl/standaard_functies/prive/contact/rechten_en_plichten_bij_de_belastingdienst/navorderingsaanslag",
  nobrief: BD + "nl/box-3/content/zonder-brief-formulier-opgaaf-werkelijk-rendement-invullen",
  faq: BD + "nl/box-3/content/veelgestelde-vragen-opgaaf-werkelijk-rendement",
  what: BD + "nl/box-3/content/wat-is-mijn-werkelijk-rendement",
  ex: BD + "nl/box-3/content/rekenvoorbeelden-berekening-werkelijk-rendement",
  form: BD + "nl/box-3/content/formulier-opgaaf-werkelijk-rendement",
  nofinal: BD + "nl/box-3/content/definitieve-aanslag-zonder-opgaaf-werkelijk-rendement",
  box3: "https://belastingdienst.nl/box3",
};

export type Step = { title: string; body: ReactNode; links: [string, string][] };
export type Track = "file" | "fix" | "box3";

const K = ({ children }: { children: ReactNode }) => (
  <kbd className="bg-muted rounded border px-1.5 py-0.5 font-sans text-[13px] whitespace-nowrap">{children}</kbd>
);

export function steps(track: Track, y: number, goCalc: ReactNode): Step[] {
  if (track === "file") return [
    { title: "Check that you need to file", body: <p>You usually get a letter (aangiftebrief) asking you to file. You may also file without one, for example to get money back.</p>, links: [["Ways to file: online, app or paper", L.how], ["Filing up to 5 years back (PDF)", L.proc]] },
    { title: "Arrange your DigiD", body: <p>You log in with your own DigiD. Tax partners each need their own; you cannot share one. To file for someone else you need a machtiging (DigiD Machtigen).</p>, links: [["DigiD", L.digid], ["Logging in and partners", L.how]] },
    { title: "Collect your documents", body: <p>Use the checklist for {y} under {goCalc}: salary statements, bank and investment statements for 1 January {y}, mortgage and WOZ, receipts for deductions.</p>, links: [] },
    { title: "Open the return", body: <p>Log in to Mijn Belastingdienst. Under <K>Inkomstenbelasting</K>, choose <K>Belastingjaar {y}</K>. Online filing for {y} opens on 1 March {y + 1}. Lived abroad part of the year? You need the M return instead.</p>, links: [["Online, app or paper", L.how]] },
    { title: "Check every pre-filled amount", body: <p>Compare salary, benefits, home and bank figures with your own documents. Change anything that is wrong or missing.</p>, links: [] },
    { title: "Fill in box 3", body: <p>Enter your savings, investments and debts on 1 January {y}. If they are above the tax-free allowance, the return asks whether you want to report your actual return. The Belastingdienst calculates both and uses the lower.</p>, links: [["Actual return in the tax return", L.wr], ["What counts as actual return", L.what]] },
    { title: "Sign and send before 1 May", body: <p>Send it by 1 May {y + 1}. Need more time? Ask for extension before 1 May in Mijn Belastingdienst; you then have until 1 September.</p>, links: [["Asking for extension", L.ext]] },
    { title: "Check the assessment", body: <p>Filed before 1 April? You normally hear before 1 July. The final assessment comes within 3 years. Disagree? Object within 6 weeks of the date on the assessment.</p>, links: [["What happens after filing", L.after], ["How to object", L.obj]] },
  ];
  if (track === "fix") return [
    { title: "Check the deadline", body: <p>You can change a return up to 5 years after the tax year, even after a final assessment. For {y} that is 31 December {y + 5}; the Belastingdienst must receive it by then.</p>, links: [["Changing a return", L.fix], ["Request after the objection period", L.late]] },
    { title: "Pick the right route", body: <ul className="list-disc space-y-1 pl-5"><li><b>Assessment less than 6 weeks old:</b> object (bezwaar).</li><li><b>Filed online, want to change something:</b> reopen the return (next step).</li><li><b>Box 3 actual return was lower:</b> use the Opgaaf werkelijk rendement (third guide).</li><li><b>Filed on paper, or objection period passed:</b> request a reduction (verzoek om ambtshalve vermindering).</li><li><b>Never filed for {y}:</b> you can still file within 5 years.</li></ul>, links: [["How to object", L.obj], ["Request a reduction", L.red], ["Filing late (PDF)", L.proc]] },
    { title: "Reopen the return online", body: <><p>Log in to Mijn Belastingdienst and choose <K>Belastingjaar {y}</K>. Then:</p><ul className="mt-1 list-disc space-y-1 pl-5"><li>Filed online: click <K>Mijn aangifte inkomstenbelasting wijzigen</K>.</li><li>Filed with the Verkorte Aangifte: <K>Menu</K> → <K>Aangifte wijzigen of aanvullen</K>, and change the regular return.</li><li>Filed with the app: click <K>Aangifte inkomstenbelasting doen</K>; changes are made there, not in the app.</li></ul></>, links: [["Changing a return", L.fix]] },
    { title: "Make the change and send it again", body: <p>Under <K>Aangifte inkomstenbelasting {y}</K>, open the section with the error and correct it. Go to <K>Naar ondertekenen</K>, click <K>Opslaan en naar ondertekenen</K> and finish. The last return you send is the one processed.</p>, links: [["Changing a return", L.fix]] },
    { title: "Or write a letter", body: <p>Include your name, address, the date, the tax year ({y}), why the return or assessment is wrong, and your signature; a phone number helps. Send it to your belastingkantoor.</p>, links: [["What to put in the letter", L.fix], ["Request a reduction", L.red]] },
    { title: "Tax partners", body: <p>Want to change how you and your partner divided income or box 3 assets? That must be done within 6 weeks after the date of both final assessments.</p>, links: [["Changing a return", L.fix]] },
    { title: "If you paid too little", body: <p>Correct it yourself too. The Belastingdienst can send an additional assessment (navordering) within 5 years after the year.</p>, links: [["Additional assessments", L.nav]] },
  ];
  return [
    { title: "Check that you can report it", body: <p>For 2021–2024 you can always report your actual return, without a letter and without having objected earlier. For 2017–2020 only if you received a letter. From 2025 you report it in the yearly return.</p>, links: [["Can I fill in the form without a letter?", L.nobrief], ["Questions about the form", L.faq]] },
    { title: `Work out your actual return for ${y}`, body: <p>Add interest, dividends, rent and all changes in value, including unrealised ones, minus costs and interest paid. There is no tax-free allowance on the actual return. Fill it in under {goCalc} to see the outcome.</p>, links: [["What counts as actual return", L.what], ["Worked examples", L.ex]] },
    { title: "Look up your box 3 income", body: <p>Without a letter you need the amount called <K>Voordeel sparen en beleggen</K> from your return or assessment for {y}.</p>, links: [["Where to find the amounts", L.nobrief]] },
    { title: "Fill in the form online", body: <p>Log in to Mijn Belastingdienst, click <K>Inkomstenbelasting</K>, choose <K>{y}</K> and open the form <K>Opgaaf werkelijk rendement</K>. For 2020–2024 it is only online and cannot be downloaded. For 2025 and later use the yearly return instead.</p>, links: [["Where to find the form", L.form]] },
    { title: "One form per year; partners separately", body: <p>Fill in a separate form for each year. Tax partners may each send their own.</p>, links: [["Questions about the form", L.faq]] },
    { title: "What happens next", body: <p>The Belastingdienst always uses the outcome that is better for you. If your actual return is lower, you get a new assessment and pay less or get money back. Got a final assessment before they handled your form? You do not need to do anything.</p>, links: [["Final assessment without my actual return", L.nofinal], ["All about box 3", L.box3]] },
  ];
}

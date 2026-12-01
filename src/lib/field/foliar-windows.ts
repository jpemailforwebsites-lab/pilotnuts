/**
 * Foliar spray windows for the Apply row. A window is a timing cue, not a need.
 * Open never sets a rate. Budget math stays in season-plan and budget.ts.
 *
 * Full source names (also on each cell):
 * UC NG4-96 Peacock, Christensen, Hirschfelt, N fertilization BMPs
 * Christensen NG6-94 Foliar Fertilization of Grapevines
 * UC 2006 Christensen, Beede, Peacock, California Agriculture 60(2):100-103
 * UC raisin ch.14 Christensen and Peacock, UC ANR 3393
 * UC Lodi K notes
 * WSU EM111E Vineyard Nutrient Management in Washington State (T = table)
 * OSU Skinkis and Schreiner, Monitoring vineyard nutrition
 * NC State ch.9 Wolf, NC Winegrape Grower's Guide
 * TAMU EHT-143 Nitrogen Management in Vineyards
 * AWRI N viti-note
 * AWRI trace elements viti-note
 * AWRI petiole viti-note
 * AWRI copper FAQ
 * AWRI sulfur and fermentation page
 * AWRI 2021 sulfur eBulletin
 * AWRI Dog book 2026/27
 * Hannam et al. 2014 AJEV 65:89
 * Virginia Tech Viticulture Notes July 2015
 * Cornell Grapes 101 Potassium
 * Cornell FLGP 2015 bloom N note
 * UGA AESL wine grape petiole page
 * Kocide 3000 EPA label (Reg. 91411-2, 2016)
 */
import type { Nutrient } from "./budget.ts";
import type { DisplayStage } from "./phenology.ts";
import { classesFromReports } from "./season-plan.ts";
import type { LabReport } from "./plan-evidence.ts";

export type WindowState = "Open" | "Caution" | "Avoid";

export type FoliarCell = {
  state: WindowState;
  reason: string;
  low?: string;
  src: string[];
};

export type FoliarGap = { low?: string; src: string[] };

export type FoliarWindow = {
  state: WindowState | null;
  reason: string;
  /** Reason as shown. Open at Post adds the stop sentence. */
  shown: string;
  low: string;
  src: string[];
};

const STOP = "Stop once leaves have dropped.";

const FULL: Record<string, string> = {
  "UC NG4-96": "UC NG4-96 Peacock, Christensen, Hirschfelt, N fertilization BMPs",
  "Christensen NG6-94": "Christensen NG6-94 Foliar Fertilization of Grapevines",
  "UC 2006": "UC 2006 Christensen, Beede, Peacock, California Agriculture 60(2):100-103",
  "UC raisin ch.14": "UC raisin ch.14 Christensen and Peacock, UC ANR 3393",
  "UC Lodi K notes": "UC Lodi K notes",
  "OSU": "OSU Skinkis and Schreiner, Monitoring vineyard nutrition",
  "OSU (Schreiner 2010)": "OSU Skinkis and Schreiner, Monitoring vineyard nutrition",
  "OSU monitoring": "OSU Skinkis and Schreiner, Monitoring vineyard nutrition",
  "NC State ch.9": "NC State ch.9 Wolf, NC Winegrape Grower's Guide",
  "TAMU EHT-143": "TAMU EHT-143 Nitrogen Management in Vineyards",
  "AWRI N viti-note": "AWRI N viti-note",
  "AWRI trace elements": "AWRI trace elements viti-note",
  "AWRI petiole viti-note": "AWRI petiole viti-note",
  "AWRI copper FAQ": "AWRI copper FAQ",
  "AWRI sulfur and fermentation": "AWRI sulfur and fermentation page",
  "AWRI 2021 sulfur eBulletin": "AWRI 2021 sulfur eBulletin",
  "AWRI Dog book 2026/27": "AWRI Dog book 2026/27",
  "Hannam 2014": "Hannam et al. 2014 AJEV 65:89",
  "Virginia Tech 2015": "Virginia Tech Viticulture Notes July 2015",
  "Cornell Grapes 101": "Cornell Grapes 101 Potassium",
  "Cornell FLGP 2015": "Cornell FLGP 2015 bloom N note",
  "UGA AESL": "UGA AESL wine grape petiole page",
  "Kocide 3000 label": "Kocide 3000 EPA label (Reg. 91411-2, 2016)",
};

const WSU = "WSU EM111E Vineyard Nutrient Management in Washington State (T = table)";

function cell(state: WindowState, reason: string, src: string[], low?: string): FoliarCell {
  return low ? { state, reason, low, src } : { state, reason, src };
}

/** A missing stage has no source. Cu budbreak and shoot keep a deficiency line and no state. */
export const FOLIAR_WINDOWS: Record<Nutrient, Partial<Record<DisplayStage, FoliarCell>>> = {
  N: {
    /* UC NG4-96 Peacock, Christensen, Hirschfelt, N fertilization BMPs */
    Dormant: cell("Avoid", "No leaves to take it up.", ["UC NG4-96"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Budbreak: cell("Caution", "Vines are running on stored N, and the leaves are still small.", ["WSU EM111E"], "Pale, small leaves and slow shoots."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T12; TAMU EHT-143 Nitrogen Management in Vineyards */
    Shoot: cell("Open", "No harm found now, but foliar N won't cover spring needs.", ["WSU EM111E T12", "TAMU EHT-143"], "Pale older leaves, small leaves, short gaps between leaves."),
    /* TAMU EHT-143 Nitrogen Management in Vineyards; Cornell FLGP 2015 bloom N note; OSU Skinkis and Schreiner, Monitoring vineyard nutrition */
    Bloom: cell("Caution", "Extra N near flowering can shake berries off the bunch and cost set.", ["TAMU EHT-143", "Cornell FLGP 2015", "OSU"], "Poor set, but too much N now can also cost set."),
    /* TAMU EHT-143 Nitrogen Management in Vineyards */
    Set: cell("Open", "A light spray can lift juice N for the ferment in vines that are short of N.", ["TAMU EHT-143"], "Weak growth, pale lower leaves."),
    /* TAMU EHT-143 Nitrogen Management in Vineyards */
    Lag: cell("Open", "Can lift juice N for the ferment. Spray in cool hours, since leaves can burn.", ["TAMU EHT-143"], "Pale mid and lower leaves."),
    /* Hannam et al. 2014 AJEV 65:89; AWRI N viti-note; Virginia Tech Viticulture Notes July 2015; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Veraison: cell("Caution", "A light urea spray can lift juice N, but higher juice N can raise rot risk. Talk to your winemaker first.", ["Hannam 2014", "AWRI N viti-note", "Virginia Tech 2015", "WSU EM111E"], "Low juice N, a pale canopy, and weak red color."),
    /* TAMU EHT-143 Nitrogen Management in Vineyards; AWRI N viti-note */
    Harvest: cell("Avoid", "Late N during ripening can hurt berry quality.", ["TAMU EHT-143", "AWRI N viti-note"], "Low juice N. Test the juice before harvest."),
    /* UC NG4-96 Peacock, Christensen, Hirschfelt, N fertilization BMPs; AWRI N viti-note; TAMU EHT-143 Nitrogen Management in Vineyards */
    Post: cell("Open", "Won't change this year's fruit. Refills next spring's reserves while the leaves are green. In cold-winter sites, don't push soft late growth.", ["UC NG4-96", "AWRI N viti-note", "TAMU EHT-143"], "A pale canopy after harvest means reserves may be short next spring."),
  },
  P: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T15 */
    Budbreak: cell("Caution", "Cold, wet soil limits P, but the leaves are too small for a spray.", ["WSU EM111E T15"], "Young leaves can look unusually dark green."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); Christensen NG6-94 Foliar Fertilization of Grapevines */
    Shoot: cell("Open", "In WSU's P window from 4-6 leaves. California trials saw little benefit.", ["WSU EM111E", "Christensen NG6-94"], "Dark green young leaves."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29; OSU Skinkis and Schreiner, Monitoring vineyard nutrition */
    Bloom: cell("Open", "In WSU's P window. Oregon trials found little effect on fruit quality.", ["WSU EM111E T29", "OSU (Schreiner 2010)"], "Mostly leaf color. Confirm with a test, since red leaves later can also be virus."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29 */
    Set: cell("Open", "In WSU's P window.", ["WSU EM111E T29"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); UC raisin ch.14 Christensen and Peacock, UC ANR 3393 */
    Lag: cell("Open", "WSU's last split falls here. Spray in cool hours.", ["WSU EM111E", "UC raisin ch.14"], "Reddish-purple lower leaves on reds, light pink on whites."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29; OSU Skinkis and Schreiner, Monitoring vineyard nutrition */
    Veraison: cell("Open", "A weak window, since vines take up very little P now.", ["WSU EM111E T29", "OSU"], "The same lower-leaf reddening, easy to confuse with virus."),
  },
  K: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* UC raisin ch.14 Christensen and Peacock, UC ANR 3393; Cornell Grapes 101 Potassium */
    Budbreak: cell("Caution", "The leaves are still small. Early yellow lower leaves before bloom are not a sign of K.", ["UC raisin ch.14", "Cornell Grapes 101"], "Don't read early lower-leaf fading as low K."),
    /* Christensen NG6-94 Foliar Fertilization of Grapevines; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Shoot: cell("Open", "No harm found now, but a foliar K spray rarely fixes a shortage.", ["Christensen NG6-94", "WSU EM111E"], "True K scorch usually waits until mid to late summer."),
    /* UC raisin ch.14 Christensen and Peacock, UC ANR 3393; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Bloom: cell("Open", "No harm found now, but a foliar K spray rarely fixes a shortage.", ["UC raisin ch.14", "WSU EM111E"], "Uncommon now. Severe cases can show around bloom."),
    /* Christensen NG6-94 Foliar Fertilization of Grapevines; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Set: cell("Open", "The fruit starts pulling K. A foliar K spray rarely fixes a shortage.", ["Christensen NG6-94", "WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T17; NC State ch.9 Wolf, NC Winegrape Grower's Guide */
    Lag: cell("Caution", "Low K weakens fruit color and sugar, but a spray is only a short patch. Heat burn can look like K scorch.", ["WSU EM111E T17", "NC State ch.9"], "Leaf edges fade yellow and then scorch on mid-shoot leaves, with green along the main veins."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); UC Lodi K notes; Cornell Grapes 101 Potassium */
    Veraison: cell("Caution", "Extra K can raise juice pH and dull red color. WSU: no K after veraison starts.", ["WSU EM111E", "UC Lodi K notes", "Cornell Grapes 101"], "Mid-shoot scorch often shows by now."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); UC raisin ch.14 Christensen and Peacock, UC ANR 3393 */
    Harvest: cell("Caution", "Extra K can raise juice pH and dull red color, and it's too late for this year's fruit.", ["WSU EM111E", "UC raisin ch.14"], "Scorch on weak vines. Juice pH is a lab question."),
    /* Christensen NG6-94 Foliar Fertilization of Grapevines; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Post: cell("Open", "No harm found on green leaves, but foliar K rarely fixes a shortage.", ["Christensen NG6-94", "WSU EM111E"]),
  },
  Ca: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T20, T29 */
    Budbreak: cell("Open", "Rarely needed. WSU marks the early season for Ca.", ["WSU EM111E T20, T29"], "Stunted growth, small pale leaves."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T20, T29 */
    Shoot: cell("Open", "Rarely needed. Early is best.", ["WSU EM111E T20, T29"], "Stunted growth, small pale leaves."),
  },
  Mg: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Budbreak: cell("Open", "Possible once there are leaves. Symptoms usually wait until late summer.", ["WSU EM111E"], "Usually shows mid to late summer."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29 */
    Shoot: cell("Open", "In WSU's Mg window.", ["WSU EM111E T29"], "Young vines may show first."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29 */
    Bloom: cell("Open", "In WSU's Mg window.", ["WSU EM111E T29"], "Still early for edge bleaching."),
    /* NC State ch.9 Wolf, NC Winegrape Grower's Guide; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Set: cell("Open", "Epsom salt sprays started after bloom work better than waiting for late-summer symptoms.", ["NC State ch.9", "WSU EM111E"], "First signs on young vines or acid soils."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T19; UC raisin ch.14 Christensen and Peacock, UC ANR 3393 */
    Lag: cell("Open", "A spray still works, and earlier is better. Spray in cool hours.", ["WSU EM111E T19", "UC raisin ch.14"], "The oldest leaves yellow from the edge in, with green along the veins. Reds fade reddish."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); UC raisin ch.14 Christensen and Peacock, UC ANR 3393 */
    Veraison: cell("Open", "A spray can patch the canopy but won't rebuild soil Mg.", ["WSU EM111E", "UC raisin ch.14"], "The same oldest-leaf pattern. Don't mistake it for K."),
    /* UC raisin ch.14 Christensen and Peacock, UC ANR 3393 */
    Harvest: cell("Caution", "Late to start a spray series. Map the weak spots instead.", ["UC raisin ch.14"], "The same oldest-leaf pattern."),
  },
  S: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T21, T29 */
    Shoot: cell("Open", "A sulfate spray is in WSU's S window. Rarely needed.", ["WSU EM111E T21, T29"], "Olive-green lower leaves, red or purple on reds, mid to late season."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29 */
    Bloom: cell("Open", "A sulfate spray is in WSU's S window.", ["WSU EM111E T29"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); AWRI 2021 sulfur eBulletin */
    Set: cell("Open", "No harm found for sulfate. Elemental sulfur can burn above 32 C with humidity above 70%.", ["WSU EM111E", "AWRI 2021 sulfur eBulletin"], "Lower leaves discolor mid to late season."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); AWRI 2021 sulfur eBulletin */
    Lag: cell("Open", "No harm found for sulfate. Elemental sulfur can burn above 32 C with humidity above 70%.", ["WSU EM111E", "AWRI 2021 sulfur eBulletin"], "Lower leaves discolor mid to late season."),
    /* AWRI Dog book 2026/27 */
    Veraison: cell("Open", "Sulfate is fine if the label allows. Elemental sulfur may already be inside the export wait: 30 days, or 12 weeks for dusting sulfur.", ["AWRI Dog book 2026/27"]),
    /* AWRI sulfur and fermentation page; AWRI Dog book 2026/27 */
    Harvest: cell("Avoid", "Elemental sulfur near pick can cause rotten-egg smells and slow ferments. AWRI: 30 days, or 12 weeks for dusting sulfur.", ["AWRI sulfur and fermentation", "AWRI Dog book 2026/27"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Post: cell("Open", "Sulfate on green leaves only.", ["WSU EM111E"]),
  },
  B: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T22 */
    Dormant: cell("Avoid", "No leaves to take it up. Soil boron is a separate route.", ["WSU EM111E T22"], "After a dry fall and winter, next spring's lower leaves may be crinkled with raised veins."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Budbreak: cell("Caution", "The leaves are still small, and the spray window is still ahead.", ["WSU EM111E"], "Mottled veins near the shoot tip, and tips starting to die back."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); NC State ch.9 Wolf, NC Winegrape Grower's Guide; UGA AESL wine grape petiole page; UC 2006 Christensen, Beede, Peacock, California Agriculture 60(2):100-103 */
    Shoot: cell("Open", "Boron sets the bunch, and low boron gives uneven set. Best about 2 weeks before bloom.", ["WSU EM111E", "NC State ch.9", "UGA AESL", "UC 2006"], "Zigzag tips, cupped or mottled young leaves, weak flower clusters."),
    /* AWRI petiole viti-note; WSU EM111E Vineyard Nutrient Management in Washington State (T = table); NC State ch.9 Wolf, NC Winegrape Grower's Guide */
    Bloom: cell("Open", "Low boron now means poor set. Only a split half pass as the flowers open.", ["AWRI petiole viti-note", "WSU EM111E", "NC State ch.9"], "Flower and cluster dieback, with set starting to suffer."),
    /* UC 2006 Christensen, Beede, Peacock, California Agriculture 60(2):100-103; WSU EM111E Vineyard Nutrient Management in Washington State (T = table); UC raisin ch.14 Christensen and Peacock, UC ANR 3393 */
    Set: cell("Caution", "This year's set is already decided, and summer boron can burn young leaves. Fall is the safer pass.", ["UC 2006", "WSU EM111E", "UC raisin ch.14"], "Uneven bunches with many tiny seedless berries. Zinc, bloom weather and virus can look the same."),
    /* UC 2006 Christensen, Beede, Peacock, California Agriculture 60(2):100-103 */
    Lag: cell("Caution", "Past the set window. Summer boron can burn leaf edges.", ["UC 2006"], "Shot berries are already set, with tip burn if B is still short."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Veraison: cell("Caution", "The fruit is locked in. If a veraison test is low, plan an early spray next season.", ["WSU EM111E"], "Fruit symptoms are already set."),
    /* UC 2006 Christensen, Beede, Peacock, California Agriculture 60(2):100-103; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Harvest: cell("Avoid", "No boron window for this crop.", ["UC 2006", "WSU EM111E"]),
    /* UC 2006 Christensen, Beede, Peacock, California Agriculture 60(2):100-103; OSU Skinkis and Schreiner, Monitoring vineyard nutrition */
    Post: cell("Open", "Fall boron on green leaves feeds next year's bunches, and UC found it worked better than prebloom. Won't change this year's fruit.", ["UC 2006", "OSU monitoring"], "Next year's clusters are forming in the buds now."),
  },
  Zn: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Budbreak: cell("Caution", "The leaves are still small. The set pass is 2-3 weeks before bloom.", ["WSU EM111E"], "Small, pale, wide-notched oldest leaves with short gaps between leaves."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T23; Christensen NG6-94 Foliar Fertilization of Grapevines; UC raisin ch.14 Christensen and Peacock, UC ANR 3393; AWRI trace elements viti-note */
    Shoot: cell("Open", "Zinc helps set, and low zinc gives shot berries. Best 2-3 weeks before bloom. Test first.", ["WSU EM111E T23", "Christensen NG6-94", "UC raisin ch.14", "AWRI trace elements"], "Small pale leaves, a wide leaf notch, short zigzag shoots, extra side shoots."),
    /* Christensen NG6-94 Foliar Fertilization of Grapevines; UC raisin ch.14 Christensen and Peacock, UC ANR 3393 */
    Bloom: cell("Open", "Still in the set window. Test first.", ["Christensen NG6-94", "UC raisin ch.14"], "Set starting to suffer."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T24; UC raisin ch.14 Christensen and Peacock, UC ANR 3393 */
    Set: cell("Open", "WSU's second pass, 2 weeks after bloom. Helps the leaves more than this year's set.", ["WSU EM111E T24", "UC raisin ch.14"], "Shot berries, and some small berries stay green."),
    /* UC raisin ch.14 Christensen and Peacock, UC ANR 3393; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Lag: cell("Caution", "Past the set window. Spray only to fix leaf symptoms. Heat can burn leaves.", ["UC raisin ch.14", "WSU EM111E"], "Shot berries are already set, and leaves stay small, pale and misshapen."),
    /* UC raisin ch.14 Christensen and Peacock, UC ANR 3393; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Veraison: cell("Caution", "Past the set window. Spray only to fix leaf symptoms. Heat can burn leaves.", ["UC raisin ch.14", "WSU EM111E"], "Shot berries are already set, and leaves stay small, pale and misshapen."),
    /* UC raisin ch.14 Christensen and Peacock, UC ANR 3393; WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Harvest: cell("Caution", "Past the set window. Spray only to fix leaf symptoms. Heat can burn leaves.", ["UC raisin ch.14", "WSU EM111E"], "Shot berries are already set, and leaves stay small, pale and misshapen."),
  },
  Mn: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29 */
    Budbreak: cell("Caution", "Not the window yet.", ["WSU EM111E T29"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T28; AWRI trace elements viti-note */
    Shoot: cell("Open", "In WSU's Mn window. Test first.", ["WSU EM111E T28", "AWRI trace elements"], "Blotchy yellow between the veins on older leaves, with green along the veins, worse in sun. Iron starts on the newest leaves instead."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Bloom: cell("Open", "WSU: spray around bloom.", ["WSU EM111E"], "The same older-leaf blotching."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Set: cell("Caution", "Past the bloom window. Heat can burn leaves.", ["WSU EM111E"], "Dead patches between the veins on older leaves if it's severe."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Lag: cell("Caution", "Past the bloom window. Heat can burn leaves.", ["WSU EM111E"], "Dead patches between the veins on older leaves if it's severe."),
  },
  Fe: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T25; AWRI trace elements viti-note */
    Budbreak: cell("Caution", "The first spray is 2 weeks before bloom.", ["WSU EM111E T25", "AWRI trace elements"], "The newest leaves yellow between green veins, and can go almost white."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Shoot: cell("Open", "First pass, about 2 weeks before bloom. It greens the leaves for a while but often doesn't fix the cause.", ["WSU EM111E"], "The same on shoot tips and the newest leaves."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29 */
    Bloom: cell("Caution", "Not the marked pass. WSU marks before and after bloom.", ["WSU EM111E T29"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Set: cell("Open", "Second pass, about 2 weeks after bloom.", ["WSU EM111E"], "New growth fades again after the first spray."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Lag: cell("Caution", "Greening is only temporary. Heat can burn leaves.", ["WSU EM111E"], "The newest leaves stay the most yellow."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Veraison: cell("Caution", "Greening is only temporary. Heat can burn leaves.", ["WSU EM111E"], "The newest leaves stay the most yellow."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Harvest: cell("Caution", "Greening is only temporary. Heat can burn leaves.", ["WSU EM111E"], "The newest leaves stay the most yellow."),
  },
  Cu: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table) */
    Dormant: cell("Avoid", "No leaves to take it up.", ["WSU EM111E"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T27; AWRI trace elements viti-note */
    Bloom: cell("Open", "One nutrient spray at late bloom. Rarely needed in sprayed blocks.", ["WSU EM111E T27", "AWRI trace elements"], "Small leaves, stunted shoots, short gaps at the tip."),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T29 */
    Set: cell("Open", "In WSU's copper window.", ["WSU EM111E T29"]),
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table); Kocide 3000 EPA label (Reg. 91411-2, 2016) */
    Lag: cell("Caution", "Past the nutrient window. A spray pH under 6.5 can burn leaves.", ["WSU EM111E", "Kocide 3000 label"]),
    /* AWRI Dog book 2026/27 */
    Veraison: cell("Caution", "Copper near harvest can carry into the juice. For export wine, AWRI says stop 30 days before harvest.", ["AWRI Dog book 2026/27"]),
    /* AWRI copper FAQ; Kocide 3000 EPA label (Reg. 91411-2, 2016) */
    Harvest: cell("Avoid", "Copper left in the juice can slow the ferment. A 0-day label wait isn't a winemaking all-clear.", ["AWRI copper FAQ", "Kocide 3000 label"], "Low copper is unlikely in a copper-sprayed block."),
  },
};

/** No state word. The deficiency line still shows when the row is already visible. */
export const FOLIAR_GAPS: Partial<Record<Nutrient, Partial<Record<DisplayStage, FoliarGap>>>> = {
  Cu: {
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T27; AWRI trace elements viti-note */
    Budbreak: { low: "Small leaves, stunted shoots, short gaps at the tip. Rare if you've sprayed copper.", src: ["WSU EM111E T27", "AWRI trace elements"] },
    /* WSU EM111E Vineyard Nutrient Management in Washington State (T = table), T27; AWRI trace elements viti-note */
    Shoot: { low: "Small leaves, stunted shoots, short gaps at the tip. Rare if you've sprayed copper.", src: ["WSU EM111E T27", "AWRI trace elements"] },
  },
};

export function fullSource(token: string): string {
  const tables = /^WSU EM111E(?:\s+(.+))?$/.exec(token);
  if (tables) return tables[1] ? `${WSU}, ${tables[1]}` : WSU;
  return FULL[token] ?? token;
}

const SHORT_OF: [RegExp, string][] = [
  [/^UC |^Christensen/, "UC"],
  [/^WSU/, "WSU"],
  [/^TAMU/, "TAMU"],
  [/^Cornell/, "Cornell"],
  [/^OSU/, "OSU"],
  [/^Hannam/, "Hannam"],
  [/^AWRI/, "AWRI"],
  [/^Virginia/, "Virginia Tech"],
  [/^NC State/, "NC State"],
  [/^UGA/, "UGA"],
  [/^Kocide/, "Kocide"],
];

export function sourceButton(src: readonly string[]): string {
  const shorts: string[] = [];
  for (const token of src) {
    const short = SHORT_OF.find(([pattern]) => pattern.test(token))?.[1] ?? token;
    if (!shorts.includes(short)) shorts.push(short);
  }
  return shorts.length ? `${shorts.join(" - ")} >` : "";
}

/**
 * Stored cold-winter or frost-risk only. A default frost warning toggle is not a site flag.
 * No new field is added for this.
 */
export function coldSite(doc: {
  weatherBook?: { frostNotes?: readonly unknown[]; winklerContext?: string } | null;
  scouts?: readonly { kind: string }[] | null;
}): boolean {
  if ((doc.weatherBook?.frostNotes?.length ?? 0) > 0) return true;
  if (doc.scouts?.some((row) => row.kind === "frost")) return true;
  const note = doc.weatherBook?.winklerContext ?? "";
  return /cold-winter|frost-risk|cold winter|frost risk|nights run colder|high site/i.test(note);
}

/** Null when the stage has no cell and no deficiency line. State is null when no source set a window. */
export function foliarWindow(nutrient: Nutrient, stage: DisplayStage, cold = false): FoliarWindow | null {
  const found = FOLIAR_WINDOWS[nutrient][stage];
  const gap = FOLIAR_GAPS[nutrient]?.[stage];
  if (!found && !gap) return null;
  const reason = found?.reason ?? "";
  let state: WindowState | null = found?.state ?? null;
  let shown = reason;
  if (nutrient === "N" && stage === "Post" && cold && state === "Open") state = "Caution";
  else if (stage === "Post" && state === "Open") shown = `${reason} ${STOP}`;
  return {
    state,
    reason,
    shown,
    low: found?.low ?? gap?.low ?? "",
    src: found?.src ?? gap?.src ?? [],
  };
}

export function collapsedCue(base: string, state: WindowState | null): string {
  if (!state) return base;
  return base ? `${base} - ${state}` : state;
}

/** A rate or a Low tissue test is a kept row. A window with neither is one line. Anything else stays hidden. */
export function foliarRowVisible(input: { rate: boolean; lowTest: boolean; state: WindowState | null }): "kept" | "window" | "hidden" {
  if (input.rate || input.lowTest) return "kept";
  if (input.state) return "window";
  return "hidden";
}

export function petioleSays(reports: readonly LabReport[], season: number, lat: number | null, nutrient: Nutrient): string {
  const band = classesFromReports(reports, season, lat).find((row) => row.nutrient === nutrient && row.from === "tissue");
  if (!band) return "Not recommended without a petiole.";
  return `Petiole says ${band.level}`;
}

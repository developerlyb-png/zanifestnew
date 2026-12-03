// ============ src/lib/zuno4w.ts ============
// RC → Zuno catalog chain for 4W: make → model → variant → RTO → IDV → quote input

// Zuno catalog makes to try, in order, for a VAHAN manufacturer name.
// Some VAHAN makers cover several catalog makes:
//   "SKODA AUTO VOLKSWAGEN INDIA PVT LTD" registers BOTH Skoda and VW cars
//   "NISSAN MOTOR INDIA" also registers Datsun (GO, REDI-GO)
//   "FCA INDIA AUTOMOBILES" = Jeep / Fiat
// so the model decides which one it really is (see buildCarQuoteInput).
export function candidateCarMakes(raw: string): string[] {
  const b = (raw || "").toUpperCase().replace(/\s+/g, " ").trim();
  if (b.includes("SKODA") && b.includes("VOLKSWAGEN")) return ["SKODA", "VOLKSWAGEN"];
  if (b.includes("SKODA")) return ["SKODA", "VOLKSWAGEN"];
  if (b.includes("VOLKSWAGEN")) return ["VOLKSWAGEN", "SKODA"];
  if (b.includes("DATSUN")) return ["DATSUN", "NISSAN"];
  if (b.includes("NISSAN") && !b.includes("RENAULT")) return ["NISSAN", "DATSUN"];
  if (b.includes("FCA") || b.includes("JEEP") || b.includes("FIAT")) return ["JEEP", "FIAT"];
  if (b.includes("MERCEDES") || b.includes("DAIMLER")) return ["MERCEDES BENZ"];
  if (b.includes("LAND ROVER") || b.includes("JAGUAR")) return ["LAND ROVER"];
  if (b.includes("CITROEN") || b.includes("PCA AUTOMOBILES")) return ["CITROEN"];
  if (/\bBMW\b/.test(b)) return ["BMW"];
  if (/\bAUDI\b/.test(b)) return ["AUDI"];
  if (/\bBYD\b/.test(b)) return ["BYD"];
  if (b.includes("VOLVO")) return ["VOLVO"];
  return [normalizeCarMake(b)];
}

export function normalizeCarMake(raw: string) {
  const b = (raw || "").toUpperCase().replace(/\s+/g, " ").trim();
  if (b.includes("MARUTI")) return "MARUTI SUZUKI";
  if (b.includes("HYUNDAI")) return "HYUNDAI";
  if (b.includes("TATA")) return "TATA";
  if (b.includes("MAHINDRA")) return "MAHINDRA";
  if (b.includes("HONDA")) return "HONDA";
  if (b.includes("TOYOTA")) return "TOYOTA";
  if (b.includes("KIA")) return "KIA";
  if (b.includes("VOLKSWAGEN")) return "VOLKSWAGEN";
  if (b.includes("SKODA")) return "SKODA";
  if (b.includes("RENAULT")) return "RENAULT";
  if (b.includes("NISSAN")) return "NISSAN";
  if (/\bMG\b|MORRIS GARAGES|SAIC/.test(b)) return "MG";
  if (b.includes("CHEVROLET")) return "CHEVROLET";
  if (b.includes("FORD")) return "FORD";
  return b;
}

// squash: uppercase, remove all non-alphanumerics
const squash = (s: string) =>
  String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// Levenshtein distance, capped (returns cap+1 when over it) — strings are short.
function editDistance(a: string, b: string, cap: number) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}

// VAHAN model strings sometimes start with the brand ("HYUNDAI CRETA SX",
// "MARUTI SWIFT VXI") — drop it so it can't distort the match.
const BRAND_PREFIX =
  /^(MARUTI ?SUZUKI|MARUTI|SUZUKI|HYUNDAI|TATA|MAHINDRA ?(AND|&)? ?MAHINDRA|MAHINDRA|HONDA|TOYOTA|KIA|VOLKSWAGEN|VW|SKODA|RENAULT|NISSAN|DATSUN|MG|FORD|CHEVROLET|JEEP|FIAT|CITROEN)/;

// Match RC model against Zuno's catalog
export function matchModel(rcModel: string, catalog: { model: string }[]) {
  const full = squash(rcModel);
  if (!full) return null; // empty RC model would "match" everything below
  const rcSq = full.replace(BRAND_PREFIX, "") || full;
  const entries = catalog
    .map((m) => ({ model: m.model, sq: squash(m.model) }))
    .filter((m) => m.sq);

  // 1) exact
  let hit = entries.find((m) => m.sq === rcSq || m.sq === full);
  if (hit) return hit.model;

  // 2) catalog model contained in the RC string — prefer one at the START
  //    ("SWIFTDZIREVXI" -> "SWIFT DZIRE", not "DZIRE"), then the longest.
  const contained = entries
    .filter((m) => rcSq.includes(m.sq))
    .sort(
      (a, b) =>
        Number(rcSq.startsWith(b.sq)) - Number(rcSq.startsWith(a.sq)) ||
        b.sq.length - a.sq.length
    );
  if (contained.length) return contained[0].model;

  // 3) RC string contained in a catalog model ("NIOS" -> "GRAND I10 NIOS")
  if (rcSq.length >= 4) {
    hit = entries
      .filter((m) => m.sq.includes(rcSq))
      .sort((a, b) => a.sq.length - b.sq.length)[0];
    if (hit) return hit.model;
  }

  // 4) one-letter typos / spelling variants at the start of the RC string
  //    ("BREZA" ~ "BREZZA", "WAGANR" ~ "WAGONR", "SCORPEO" ~ "SCORPIO").
  //    Only for catalog names of 5+ chars, so short codes (I10, X1) can't fuzz.
  const fuzzy = entries
    .filter((m) => m.sq.length >= 5)
    .map((m) => {
      let best = 99;
      const digits = m.sq.replace(/\D/g, "");
      for (const len of [m.sq.length - 1, m.sq.length, m.sq.length + 1]) {
        if (len > 0 && len <= rcSq.length) {
          const slice = rcSq.slice(0, len);
          // A typo may only touch letters — XUV700 must never become XUV300.
          if (slice.replace(/\D/g, "") !== digits) continue;
          best = Math.min(best, editDistance(slice, m.sq, 1));
        }
      }
      return { ...m, d: best };
    })
    .filter((m) => m.d <= 1)
    .sort((a, b) => a.d - b.d || b.sq.length - a.sq.length);
  return fuzzy.length ? fuzzy[0].model : null;
}

// Word-level features of a model/variant string. Zuno variants are spelt
// many ways: "2.2 CRDI 4X2 DSL MANUAL TRANSMISSION", "CRDI 2WD AT", "2WD MT".
const DIESEL_RE = /CRDI|DIESEL|DSL|U2|TDI|DDIS|MHAWK|D4D|DICOR|CRDE|MULTIJET|DCI/;
const FEATURE_WORDS = new Set([
  "4X4", "4WD", "AWD", "4X2", "2WD", "FWD", "RWD",
  "AMT", "AGS", "AT", "AUTOMATIC", "CVT", "DCT", "DCA", "IVT", "DSG", "TC",
  "MT", "MANUAL", "TRANSMISSION",
]);
function variantFeatures(raw: string) {
  const tokens = String(raw || "").toUpperCase().split(/[^A-Z0-9.]+/).filter(Boolean);
  const has = (...t: string[]) => tokens.some((x) => t.includes(x));
  const drive = has("4X4", "4WD", "AWD") ? "4WD" : has("4X2", "2WD", "FWD", "RWD") ? "2WD" : "";
  const trans = has("AMT", "AGS")
    ? "AMT"
    : has("AT", "AUTOMATIC", "CVT", "DCT", "DCA", "IVT", "DSG", "TC")
    ? "AT"
    : has("MT", "MANUAL")
    ? "MT"
    : "";
  return { tokens, drive, trans };
}

// Match variant: MT/AMT-aware, fuel-aware, displacement-aware, 2WD/4WD-aware
export function matchVariant(
  rcModelOrVariant: string,
  variants: { variant: string }[],
  fuel?: string,
  cubicCapacity?: string | number
) {
  const rcSq = squash(rcModelOrVariant);
  const rcF = variantFeatures(rcModelOrVariant);
  const isAMT = /AMT/.test(rcSq);
  const fuelUp = String(fuel || "").toUpperCase();
  const rcIsCNG = fuelUp.includes("CNG") || /CNG/.test(rcSq);
  const rcIsDiesel = fuelUp.includes("DIESEL") || /CRDI|DIESEL/.test(rcSq);
  const listLabelsCng = variants.some((v) => /CNG/.test(squash(v.variant)));
  const listLabelsDiesel = variants.some((v) => DIESEL_RE.test(squash(v.variant)));

  // Engine displacement: 1197cc -> "12", 998cc -> "10"
  const cc = Number(cubicCapacity || 0);
  const litreDigits =
    cc > 0 ? (Math.round(cc / 100) / 10).toFixed(1).replace(".", "") : null;

  const scored = variants
    .map((v) => {
      const vSq = squash(v.variant);
      let score = 0;
      if (rcSq.includes(vSq) || vSq.includes(rcSq)) {
        score = Math.min(vSq.length, rcSq.length);
      } else {
        const tokens = [
          "SPORTZ", "MAGNA", "ASTA", "ERA", "CORPORATE",
          "KAPPA", "CRDI", "VTVT", "TURBO",
        ];
        score =
          tokens.filter((t) => rcSq.includes(t) && vSq.includes(t)).length * 5;
      }

      const vF = variantFeatures(v.variant);

      // shared words (trim names etc.) when the RC string has real spacing
      score +=
        rcF.tokens.filter(
          (t) =>
            t.length >= 2 &&
            !/^\d+$/.test(t) &&
            !FEATURE_WORDS.has(t) && // scored separately below
            vF.tokens.includes(t)
        ).length * 4; // > a loose substring hit ("2.4 V" inside "2.4 VX")

      // drive: 2WD == 4X2, 4WD == 4X4
      if (rcF.drive && vF.drive) score += rcF.drive === vF.drive ? 8 : -15;

      // transmission
      if (rcF.trans && vF.trans) {
        score += rcF.trans === vF.trans ? 4 : -10;
      } else if (/AMT/.test(vSq) !== isAMT) {
        score -= 10;
      }

      // fuel penalty — only when this model's variant list actually labels
      // that fuel somewhere (Innova Crysta's "2.4 VX 7 STR" is diesel but
      // no Crysta variant says so; penalising them all blocked every quote)
      const vIsCNG = /CNG/.test(vSq);
      const vIsDiesel = DIESEL_RE.test(vSq);
      const cngMismatch = listLabelsCng && vIsCNG !== rcIsCNG;
      const dieselMismatch = listLabelsDiesel && vIsDiesel !== rcIsDiesel;
      const fuelOk = !cngMismatch && !dieselMismatch;
      if (cngMismatch) score -= 25;
      if (dieselMismatch) score -= 25;
      const driveOk = !(rcF.drive && vF.drive && rcF.drive !== vF.drive);

      // displacement: reward matching litre digits, penalize mismatched
      if (litreDigits) {
        if (vSq.includes(litreDigits)) {
          score += 10;
        } else if (/(?:^|[^0-9])(\d{2})(?:MT|AMT|KAPPA|TURBO|CRDI)/.test(vSq)) {
          score -= 25; // has a different engine-size marker
        }
      }

      return { v: v.variant, score, compatible: fuelOk && driveOk };
    })
    .sort((a, b) => b.score - a.score);

  if (!scored.length) return null;
  if (scored[0].score > 0) return scored[0].v;

  // VAHAN often gives only the model ("SANTA FE 2wd") with no trim words, so
  // nothing scores positive. Rather than block the quote, take the best
  // variant whose fuel and drive don't contradict the RC.
  const fallback = scored.find((s) => s.compatible);
  if (fallback) {
    console.log("ZUNO 4W VARIANT FALLBACK", { rc: rcModelOrVariant, fuel, picked: fallback.v });
    return fallback.v;
  }
  return null;
}

// Pick IDV band from registration date
export function pickIdv(idvAmount: any, registrationDateIso: string) {
  const years =
    (Date.now() - new Date(registrationDateIso).getTime()) /
    (365.25 * 24 * 3600 * 1000);
  if (years <= 0.5) return idvAmount.upto6Months;
  if (years <= 1) return idvAmount.upto1Year;
  if (years <= 2) return idvAmount.upto2Year;
  if (years <= 3) return idvAmount.upto3Year;
  if (years <= 4) return idvAmount.upto4Year;
  if (years <= 5) return idvAmount.upto5Year;
  if (years <= 6) return idvAmount.upto6Year;
  if (years <= 7) return idvAmount.upto7Year;
  if (years <= 8) return idvAmount.upto8Year;
  if (years <= 9) return idvAmount.upto9Year;
  return idvAmount.upto10Year;
}

// Candidate idvCity per registration state prefix
const STATE_IDVCITY_CANDIDATES: Record<string, string[]> = {
  MH: ["MUMBAI"],
  DL: ["DELHI NCR"],
  HR: ["DELHI NCR"],
  UP: ["DELHI NCR"],
  GJ: ["AHMEDABAD"],
  KA: ["BANGALORE"],
  TN: ["CHENNAI"],
  TS: ["HYDERABAD"],
  AP: ["HYDERABAD"],
  WB: ["KOLKATA"],
  RJ: ["JAIPUR"],
  PB: ["CHANDIGARH"],
  MP: ["INDORE"],
};

// dd-mm-yyyy → yyyy-mm-dd
export function rcDateToIso(d: string) {
  const m = String(d || "").match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

// Break-in-insurance status from the previous OD policy's expiry date:
// NBK = No Break (expiring today/future), SBK = Short Break (<=90 days lapsed),
// LBK = Long Break (>90 days lapsed, or expiry unknown)
export function computeBreakinStatus(previousPolicyExpiryDate: string | null) {
  if (!previousPolicyExpiryDate) return "LBK";
  const diffDays = Math.round(
    (Date.now() - new Date(previousPolicyExpiryDate).getTime()) / 86400000
  );
  if (diffDays <= 0) return "NBK";
  if (diffDays <= 90) return "SBK";
  return "LBK";
}

// ============ THE FULL CHAIN ============
export async function buildCarQuoteInput(rc: any) {
  // 1) MAKE + MODEL — a VAHAN maker can map to several catalog makes
  //    (Skoda/VW, Nissan/Datsun, Jeep/Fiat), so the model match decides.
  const makes = candidateCarMakes(rc.vehicle_manufacturer_name);
  let make = makes[0];
  let model: string | null = null;
  let modelList: any[] = [];
  for (const candidate of makes) {
    const modelRes = await fetch(
      `/api/zuno/4w/model?make=${encodeURIComponent(candidate)}`
    );
    const list = await modelRes.json().catch(() => null);
    if (!Array.isArray(list) || !list.length) continue;
    const hit = matchModel(rc.model, list);
    if (hit) {
      make = candidate;
      model = hit;
      modelList = list;
      break;
    }
    if (!modelList.length) modelList = list;
  }
  if (!modelList.length) return { error: "NO_MODELS", make, rcMake: rc.vehicle_manufacturer_name };
  if (!model) {
    console.log("ZUNO 4W NO_MODEL_MATCH", { rcMake: rc.vehicle_manufacturer_name, rcModel: rc.model, triedMakes: makes });
    return { error: "NO_MODEL_MATCH", make, rcModel: rc.model, modelList };
  }

  // 2) VARIANT (fuel + displacement aware)
  const varRes = await fetch(
    `/api/zuno/4w/variant?make=${encodeURIComponent(
      make
    )}&model=${encodeURIComponent(model)}`
  );
  const variantList = await varRes.json();
  if (!Array.isArray(variantList) || !variantList.length)
    return { error: "NO_VARIANTS", make, model };

  const variant = matchVariant(
    rc.model,
    variantList,
    rc.type,
    rc.vehicle_cubic_capacity
  );
  if (!variant) return { error: "NO_VARIANT_MATCH", make, model, variantList };

  // 3) RTO
  const regNo = String(rc.reg_no || "").toUpperCase();
  const rtoCode = (rc.rto_code || regNo.slice(0, 4)).toUpperCase();
  // New cars have no number yet — take the state from the picked RTO
  const statePrefix = (regNo || rtoCode).slice(0, 2);
  const rtoLocationFormatted = `${rtoCode.slice(0, 2)}-${rtoCode.slice(2)}`;

  const candidates = STATE_IDVCITY_CANDIDATES[statePrefix] || ["MUMBAI"];
  let rto: any = null;
  let idvcity = candidates[0];

  for (const city of candidates) {
    const rtoRes = await fetch(
      `/api/sbi/2w/master/rto?idvCity=${encodeURIComponent(city)}`
    );
    const rtoList = await rtoRes.json();
    if (Array.isArray(rtoList)) {
      const found = rtoList.find(
        (r: any) => r.rtolocation === rtoLocationFormatted
      );
      if (found) {
        rto = found;
        idvcity = city;
        break;
      }
      if (!rto && rtoList[0]) {
        rto = rtoList[0];
        idvcity = city;
      }
    }
  }
  if (!rto) return { error: "NO_RTO", rtoLocationFormatted };

  // 4) IDV (lowercase idvcity param)
  const idvRes = await fetch(
    `/api/zuno/4w/idv?make=${encodeURIComponent(
      make
    )}&model=${encodeURIComponent(model)}&variant=${encodeURIComponent(
      variant
    )}&idvcity=${encodeURIComponent(idvcity)}`
  );
  const idvData = await idvRes.json();
  if (!idvData?.idvAmount)
    return { error: "NO_IDV", make, model, variant, idvcity };

  const registrationDate = rcDateToIso(rc.reg_date);
  const idv = pickIdv(idvData.idvAmount, registrationDate);

  // 5) Assembled quote input
  return {
    make,
    model,
    variant,
    idv: String(idv),
    idvcity,
    rtoStateCode: rto.statecode,
    rtoLocationName: rto.rtolocation,
    rtoCityOrDistrict: rto.rtocityordistrict,
    rtoZone: rto.statecode,
    carZone: rto.carzone,
    clusterZone: rto.clusterzone,
    registrationDate,
    fuelType: rc.type || idvData.fuelType || "Petrol",
    bodystyleDescription: (rc.body_type || "HATCHBACK").replace(/\s+/g, ""),
    // Manual "Brand new car" flow sets rc.isNew; RC lookups are always rollover
    isNew: rc.isNew === true,
    policyTenure: "1",
    masterCode: idvData.masterCode,
    exShowroomPrice: idvData.exShowroomPrice,
    engineNumber: rc.engine,
    chassisNumber: rc.chassis,
    registrationNumber: rc.reg_no || "",   // for fullQuote
    rcRaw: rc,                              // full RC carried forward
  };
}

// Parse the quick-quote response for the plans page
export function parseQuoteResponse(resp: any) {
  const d = resp?.data || resp;
  const p = d?.premiumDetails || {};
  // contractDetails comes back as a single object when only "Own Damage Contract"
  // is sent, but as an array (one entry per contract) once an Addon Contract is
  // added — normalize both shapes before reading insuredObject off it.
  const rawContracts = d?.contractDetails;
  const contractList = Array.isArray(rawContracts)
    ? rawContracts
    : rawContracts
    ? [rawContracts]
    : [];
  const io = contractList.find((c: any) => c?.insuredObject)?.insuredObject || {};
  return {
    netPremium: p.netTotalPremium,
    gst: p.gst,
    grossPremium: p.grossTotalPremium,
    odPremium: p.totalODPremium,
    addonPremium: p.totalAddOnPremium,
    idv: io.systemIdv,
    makeModelMasterCode: io.makeModelMasterCode,
    raw: d,
  };
}

// Re-quote with a user-overridden IDV (e.g. from the Edit IDV slider),
// carrying forward whichever addons are currently applied so they aren't dropped
export async function requoteWithIdv(
  quoteInput: any,
  idv: number,
  addons: string[] = []
) {
  const res = await fetch("/api/zuno/4w/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...quoteInput, idv: String(idv), addons }),
  });

  const data = await res.json();
  if (!data.success) {
    throw new Error(data.message || "Failed to re-quote with the new IDV");
  }

  return parseQuoteResponse(data);
}

// Re-quote with a user-selected addon set (subCoverage names), keeping the current IDV
export async function requoteWithAddons(
  quoteInput: any,
  idv: number,
  addons: string[]
) {
  return requoteWithIdv(quoteInput, idv, addons);
}
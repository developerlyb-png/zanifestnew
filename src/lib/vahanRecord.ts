// src/lib/vahanRecord.ts
//
// One RC record shape for all VAHAN providers — RechargeKit's old nested
// cardData.data.result shape (vehicle_details / registration_details /
// owner_details / insurance_details), which rc.raw consumers already read.
//
// RechargeKit has answered in TWO shapes:
//   old: cardData.data.result.{vehicle_details, registration_details, ...}
//   new (seen live 2026-11-27): cardData is flat —
//        { regNo, ownerName, fatherName, regDate "2024-02-23", rtoCode "UP-14",
//          maker, makerModal, fuelType, chassisNo, engineNo, insCompany,
//          insUpto, policyNo, financerDetails, ... }
//        It has NO cubic capacity, NO pincode and often empty addresses.
// It can also say status 1 "successfull" with
//   cardData: { recordFound: false, message: "Source down" }  -> no record.
//
// lookupVahan() = RechargeKit record (either shape) first; if RechargeKit
// failed -> Fastlane; if RechargeKit lacks cc/pincode -> fill those blanks
// from Fastlane (RechargeKit's own values always win).

import { fetchFastlaneVehicle, toRechargeKitRecord, fastlaneDateToIso } from "@/lib/fastlaneVahan";

const blank = (v: any) => v == null || v === "" || v === "NA";
const str = (v: any) => (blank(v) ? "" : String(v).replace(/\s+/g, " ").trim());

/** Pull an RC record out of a RechargeKit response (old or new shape), or null. */
export function rechargeKitToRecord(data: any): any | null {
  if (!data || data.status !== 1) return null;
  const card = data.cardData;
  if (!card || card.error === true || card.recordFound === false) return null;

  // Old nested shape
  if (card.data?.result?.vehicle_details || card.data?.result?.registration_details) {
    return { source: "rechargekit", ...card.data.result };
  }

  // New flat shape
  if (card.regNo || card.chassisNo || card.maker) {
    const [mm, yyyy] = str(card.manufacturedMonthYear).split(/[\/-]/);
    return {
      source: "rechargekit",
      registration_details: {
        rc_number: str(card.regNo).toUpperCase().replace(/[^A-Z0-9]/g, ""),
        registered_at: "",
        rto_code: str(card.rtoCode).toUpperCase().replace(/[^A-Z0-9]/g, ""),
        status: str(card.status),
        blacklist_status: "",
        fitness_upto: fastlaneDateToIso(card.fitnessUpto),
      },
      vehicle_details: {
        maker: str(card.maker),
        model: str(card.makerModal ?? card.makerModel),
        fuel_type: str(card.fuelType),
        cubic_capacity: null,
        body_type: "",
        engine_number: str(card.engineNo),
        chassis_number: str(card.chassisNo),
        registration_date: fastlaneDateToIso(card.regDate),
        manufactured_date: yyyy ? { month: mm, year: yyyy } : null,
        vehicle_class: "",
        vehicle_category: str(card.vehicleCategory),
        color: str(card.vehicleColor),
        seating_capacity: str(card.noOfSeats),
        gross_vehicle_weight: "",
        unladen_weight: "",
      },
      owner_details: {
        name: str(card.ownerName),
        father_name: str(card.fatherName),
        present_address: str(card.presentAddress),
        permanent_address: str(card.permanentAddress),
        state: str(card.state),
        mobile: str(card.mobileNo),
      },
      insurance_details: {
        insurer: str(card.insCompany),
        policy_number: str(card.policyNo),
        policy_expiry_date: fastlaneDateToIso(card.insUpto),
      },
      financer_details: { financer: str(card.financerDetails) },
      permit_details: { permit_type: "", permit_number: "", commercial: card.isCommercial ?? "" },
    };
  }
  return null;
}

/** Copy secondary's values into primary wherever primary is blank (deep). */
export function fillBlanks(primary: any, secondary: any): any {
  if (!secondary || typeof secondary !== "object") return primary;
  const out: any = Array.isArray(primary) ? [...primary] : { ...primary };
  for (const [k, sv] of Object.entries(secondary)) {
    const pv = out[k];
    if (sv && typeof sv === "object" && !Array.isArray(sv)) {
      out[k] = pv && typeof pv === "object" ? fillBlanks(pv, sv) : sv;
    } else if (blank(pv) && !blank(sv)) {
      out[k] = sv;
    }
  }
  return out;
}

const hasPincode = (r: any) =>
  !!r?.owner_details?.pincode ||
  /\b\d{6}\b/.test(`${r?.owner_details?.present_address || ""} ${r?.owner_details?.permanent_address || ""}`);

export function recordNeedsEnrichment(r: any): boolean {
  return !r?.vehicle_details?.cubic_capacity || !hasPincode(r);
}

export type VahanResult =
  | { ok: true; record: any; source: "rechargekit" | "fastlane" | "rechargekit+fastlane" }
  | { ok: false; message: string; fastlaneRaw?: any };

/**
 * Given the final RechargeKit response (after the caller's own retries),
 * return the best record: RechargeKit, enriched or replaced by Fastlane.
 */
export async function resolveVahanRecord(regNo: string, rechargeKitData: any): Promise<VahanResult> {
  const rk = rechargeKitToRecord(rechargeKitData);

  if (rk && !recordNeedsEnrichment(rk)) return { ok: true, record: rk, source: "rechargekit" };

  const fl = await fetchFastlaneVehicle(regNo);

  if (rk) {
    if (!fl.ok) return { ok: true, record: rk, source: "rechargekit" }; // partial beats nothing
    const merged = fillBlanks(rk, toRechargeKitRecord(fl.result));
    merged.source = "rechargekit+fastlane";
    return { ok: true, record: merged, source: "rechargekit+fastlane" };
  }

  if (fl.ok) return { ok: true, record: toRechargeKitRecord(fl.result), source: "fastlane" };
  return { ok: false, message: fl.message, fastlaneRaw: fl.raw ?? fl.message };
}

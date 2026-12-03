// src/lib/fastlaneVahan.ts
//
// Fastlane VAHAN lookup — the FALLBACK used when RechargeKit's
// rcAdvanceVerify is down or can't find the vehicle.
//
//   GET {FASTLANE_BASE_URL}/vehicle?regn_no=DL3CCG1234
//   Basic auth (FASTLANE_USERNAME / FASTLANE_PASSWORD), Accept: application/json
//
// Confirmed live on UAT (2026-11-27):
//   status 100 "Record found"     -> results[0].{vehicle, hypth, insurance}
//   status 101 "Record not found" -> results: null   (both HTTP 200)
//   Without the Accept header the API answers in XML.
//   UAT returns owner_name / insurance fields as null; production should fill them.
//   Dates are d/m/yyyy ("28/2/2006"), manu_month_yr is "mm/yyyy".
//
// toRechargeKitRecord() maps a Fastlane result into the SAME shape as
// RechargeKit's cardData.data.result (vehicle_details / registration_details /
// owner_details / insurance_details), because that record is stored as rc.raw
// and read downstream (shriramRcPrefill, bajaj4wRequestBuilder, carinsurancecart).

const DEFAULT_BASE_URL = "https://web.fastlaneindia.com/uat/api/v1.3";
const TIMEOUT_MS = 20000;

export type FastlaneResult = {
  vehicle: any;
  hypth: any;
  insurance: any;
};

export type FastlaneLookup =
  | { ok: true; result: FastlaneResult; raw: any }
  | { ok: false; message: string; raw?: any };

export async function fetchFastlaneVehicle(regNo: string): Promise<FastlaneLookup> {
  const user = process.env.FASTLANE_USERNAME;
  const pass = process.env.FASTLANE_PASSWORD;
  if (!user || !pass) {
    return { ok: false, message: "Fastlane credentials are not configured (FASTLANE_USERNAME / FASTLANE_PASSWORD)" };
  }
  const base = (process.env.FASTLANE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const clean = String(regNo || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!clean) return { ok: false, message: "Registration number is required" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${base}/vehicle?regn_no=${encodeURIComponent(clean)}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64"),
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, message: `Fastlane returned a non-JSON response (HTTP ${res.status})`, raw: text.slice(0, 500) };
    }
    console.log(`FASTLANE ${clean} http=${res.status} status=${data?.status} desc=${data?.description}`);

    const result = data?.results?.[0];
    if (Number(data?.status) !== 100 || !result?.vehicle) {
      return { ok: false, message: data?.description || "Vehicle not found", raw: data };
    }
    return { ok: true, result, raw: data };
  } catch (err: any) {
    const message = err?.name === "AbortError" ? "Fastlane timed out" : `Fastlane request failed: ${err?.message || err}`;
    console.log("FASTLANE ERROR", message);
    return { ok: false, message };
  } finally {
    clearTimeout(timer);
  }
}

const blank = (v: any) => v == null || v === "" || v === "NA" || v === "NaN";
const str = (v: any) => (blank(v) ? "" : String(v).trim());

const MONTHS: Record<string, string> = {
  JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
  JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12",
};

/** "28/2/2006", "28-02-2006", "28-Feb-2006" or "2006-02-28" -> "2006-02-28" ("" if unparseable). */
export function fastlaneDateToIso(v: any): string {
  const s = str(v);
  if (!s) return "";
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[\/\-\s]([A-Za-z]{3})[A-Za-z]*[\/\-\s](\d{4})/);
  if (m && MONTHS[m[2].toUpperCase()]) return `${m[3]}-${MONTHS[m[2].toUpperCase()]}-${m[1].padStart(2, "0")}`;
  return "";
}

/** Fastlane addresses end in ",0" when it has no pincode; the pincode comes separately. */
function addressWithPincode(addr: any, pincode: string): string {
  const a = str(addr).replace(/,\s*0\s*$/, "").trim();
  if (!a) return "";
  if (!pincode || /\b\d{6}\s*$/.test(a)) return a;
  return `${a}, ${pincode}`;
}

/** Fastlane result -> RechargeKit cardData.data.result shape. */
export function toRechargeKitRecord(r: FastlaneResult) {
  const v = r.vehicle || {};
  const ins = r.insurance || {};
  const hyp = r.hypth || {};
  const pincode = str(v.pincode);
  const [manuMonth, manuYear] = str(v.manu_month_yr).split("/");
  const rcNumber = str(v.regn_no).toUpperCase();
  const cc = parseFloat(str(v.cubic_cap));

  return {
    source: "fastlane",
    registration_details: {
      rc_number: rcNumber,
      registered_at: str(v.rto_name),
      rto_code: str(v.fla_rto_geo) || rcNumber.slice(0, 4),
      status: str(v.status),
      blacklist_status: str(v.blacklist_status),
    },
    vehicle_details: {
      maker: str(v.maker_desc),
      model: str(v.maker_model),
      fuel_type: str(v.fuel_type_desc),
      cubic_capacity: Number.isFinite(cc) ? Math.round(cc) : null,
      body_type: str(v.body_type_desc),
      engine_number: str(v.eng_no),
      chassis_number: str(v.chasi_no),
      registration_date: fastlaneDateToIso(v.regn_dt),
      manufactured_date: manuYear
        ? { month: manuMonth, year: manuYear }
        : v.manu_yr
        ? { month: "", year: String(v.manu_yr) }
        : null,
      vehicle_class: str(v.vh_class_desc),
      vehicle_category: str(v.vch_catg),
      color: str(v.color),
      seating_capacity: str(v.seat_cap),
      gross_vehicle_weight: str(v.gvw),
      unladen_weight: str(v.unld_wt),
      norms: str(v.norms_desc),
    },
    owner_details: {
      name: str(v.owner_name),
      father_name: str(v.father_name),
      present_address: addressWithPincode(v.cAddress ?? v.C_address, pincode),
      permanent_address: addressWithPincode(v.pAddress ?? v.p_address, pincode),
      owner_serial: str(v.owner_sr),
      city: str(v.city),
      state: str(v.state),
      pincode,
    },
    insurance_details: {
      insurer: str(ins.insurance_comp) || str(ins.fla_insurance_comp),
      policy_number: str(ins.insurance_policy_no),
      policy_expiry_date: fastlaneDateToIso(ins.insurance_upto), // yyyy-mm-dd like RechargeKit
    },
    financer_details: {
      financer: str(hyp.fncr_name),
    },
    permit_details: {
      permit_type: str(v.permit_type),
      permit_number: str(v.permit_no),
      commercial: v.commercial_flag ?? "",
    },
  };
}

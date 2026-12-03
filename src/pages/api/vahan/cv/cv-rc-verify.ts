// src/pages/api/vahan/cv/cv-rc-verify.ts
//
// RechargeKit RC Advance verify with PENDING (status: 2) handling.
//
// IMPORTANT FINDING from your logs: RechargeKit REJECTS re-use of the same
// partner_request_id ("Duplicate order, Order ID must be unique"). So each
// retry must use a FRESH partner_request_id. Once RechargeKit finishes
// fetching the RC from VAHAN (the cause of "pending"), a fresh request for
// the same rc_no returns the completed result.
//
// PROPER LONG-TERM FIX (ask RechargeKit support / check developer portal):
//   Option A: a status-enquiry endpoint that accepts the `orderid` they
//             return on pending — poll that instead of re-submitting.
//   Option B: register a callback URL in your RechargeKit portal; they
//             POST the completed result to it. Store by orderid and let
//             the frontend poll your own status route.
// Either avoids extra verification hits. Confirm with RechargeKit whether
// pending/duplicate attempts are billed on your plan.

import type { NextApiRequest, NextApiResponse } from "next";
import { friendlyMessage } from "@/utils/friendlyError";
import { resolveVahanRecord } from "@/lib/vahanRecord";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let reqCounter = 0;
const freshRequestId = () =>
  `RC${Date.now()}${++reqCounter}${Math.floor(Math.random() * 1000)}`;

async function callRechargeKit(rcNo: string) {
  const response = await fetch(
    "https://verify.rechargkit.biz/validation/rcAdvanceVerify",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.RECHARGEKIT_TOKEN}`,
      },
      body: JSON.stringify({
        rc_no: rcNo,
        partner_request_id: freshRequestId(), // MUST be unique per attempt
      }),
      // Don't hang when RechargeKit is down — Fastlane fallback takes over.
      signal: AbortSignal.timeout(15000),
    }
  );
  return response.json();
}

// split_present_address can be an object of strings/arrays or nested arrays
// depending on the provider's parser — dig out a plain string safely.
function extractAddressPart(split: any, key: string): string {
  try {
    const v = split?.[key];
    if (!v) return "";
    if (typeof v === "string") return v;
    if (Array.isArray(v)) {
      const flat = v.flat(Infinity).filter((x: any) => typeof x === "string");
      return flat[0] || "";
    }
    return "";
  } catch {
    return "";
  }
}

// Normalize RechargeKit's response into one clean shape.
// Keys confirmed from a real successful response (RECHARGEKIT RESULT KEYS log).
function normalizeRc(result: any) {
  return {
    regNo: result.reg_no || "",
    ownerName: result.owner_name || "",
    makerDescription: result.vehicle_manufacturer_name || "",
    makerModel: result.model || "",
    vehicleClass: result.class || result.vehicle_category || "",
    vehicleCategory: result.vehicle_category || "",
    fuelType: result.type || "",
    registrationDate: result.reg_date || "",
    registeredAt: result.reg_authority || "",
    rtoCode: result.rto_code || "", // e.g. "DL01" — match against rtolocation
    // Address parts — used as city candidates for the Zuno RTO lookup.
    // split_present_address shapes vary; extract defensively.
    addressDistrict: extractAddressPart(result.split_present_address, "district"),
    addressCity: extractAddressPart(result.split_present_address, "city"),
    addressState: extractAddressPart(result.split_present_address, "state"),
    seatingCapacity: result.vehicle_seat_capacity || "",
    grossWeight: result.gross_vehicle_weight || "",
    unladenWeight: result.unladen_weight || "",
    cubicCapacity: result.vehicle_cubic_capacity || "",
    bodyType: result.body_type || "",
    insuranceUpto: result.vehicle_insurance_upto || "",
    previousInsurer: result.vehicle_insurance_company_name || "",
    previousPolicyNumber: result.vehicle_insurance_policy_number || "",
    permitType: result.permit_type || "",
    isCommercial: result.is_commercial ?? "",
    chassisNumber: result.chassis || "",
    engineNumber: result.engine || "",
    rcStatus: result.status || "",
    blacklistStatus: result.blacklist_status || "",
    financed: result.financed ?? "",
    rcFinancer: result.rc_financer || "",
  };
}

// Unified VAHAN record (RechargeKit / Fastlane, see vahanRecord.ts) -> the
// same normalized shape as normalizeRc().
// Dates are ISO yyyy-mm-dd (zuno/cv full-quote parses registrationDate as ISO).
function normalizeRecord(r: any) {
  const v = r.vehicle_details || {};
  const ins = r.insurance_details || {};
  const permit = r.permit_details || {};
  const fin = r.financer_details || {};
  const reg = r.registration_details || {};
  const own = r.owner_details || {};
  return {
    regNo: reg.rc_number,
    ownerName: own.name,
    makerDescription: v.maker,
    makerModel: v.model,
    vehicleClass: v.vehicle_class || v.vehicle_category,
    vehicleCategory: v.vehicle_category,
    fuelType: v.fuel_type,
    registrationDate: v.registration_date,
    registeredAt: reg.registered_at,
    rtoCode: reg.rto_code,
    addressDistrict: own.city,
    addressCity: own.city,
    addressState: own.state,
    seatingCapacity: v.seating_capacity,
    grossWeight: v.gross_vehicle_weight === "0" ? "" : v.gross_vehicle_weight,
    unladenWeight: v.unladen_weight,
    cubicCapacity: v.cubic_capacity != null ? String(v.cubic_capacity) : "",
    bodyType: v.body_type,
    insuranceUpto: ins.policy_expiry_date,
    previousInsurer: ins.insurer,
    previousPolicyNumber: ins.policy_number,
    permitType: permit.permit_type,
    isCommercial: permit.commercial,
    chassisNumber: v.chassis_number,
    engineNumber: v.engine_number,
    rcStatus: reg.status,
    blacklistStatus: reg.blacklist_status,
    financed: fin.financer ? true : "",
    rcFinancer: fin.financer,
  };
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  try {
    if (req.method !== "POST") {
      return res.status(405).end();
    }

    const { registrationNumber } = req.body;
    if (!registrationNumber) {
      return res
        .status(400)
        .json({ success: false, message: "registrationNumber is required" });
    }

    const rcNo = String(registrationNumber)
      .toUpperCase()
      .replace(/[-\s]/g, "");

    // Keep attempts LOW: each submission is a NEW order on RechargeKit's side
    // (fresh partner_request_id), potentially billed. When VAHAN is slow,
    // extra submissions just queue — they don't fetch the pending result.
    // The proper fix is the orderid status-check endpoint (ask RechargeKit).
    const MAX_ATTEMPTS = 2;
    let data: any = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        data = await callRechargeKit(rcNo); // fresh partner_request_id each time
      } catch (err: any) {
        // Network error / timeout / non-JSON — RechargeKit is down.
        console.log(`RECHARGEKIT ATTEMPT ${attempt} FAILED`, err?.message || err);
        data = { status: 0, msg: `RechargeKit unavailable: ${err?.message || err}` };
        break;
      }
      console.log(
        `RECHARGEKIT ATTEMPT ${attempt} status=${data.status} msg=${data.msg}`
      );

      if (data.status !== 2) break; // 1 = success, others = final failure
      if (attempt < MAX_ATTEMPTS) await sleep(4000);
    }

    const card = data?.cardData;

    // Legacy snake_case flat RechargeKit shape (reg_no, vehicle_manufacturer_name…)
    // — keep reading it directly if RechargeKit ever answers that way again.
    const legacy = card?.result?.reg_no ? card.result : card?.reg_no ? card : null;
    if (data?.status === 1 && legacy) {
      return res.status(200).json({
        success: true,
        source: "rechargekit",
        data: normalizeRc(legacy),
      });
    }

    // Current RechargeKit shapes (nested or new flat camelCase) first;
    // Fastlane fills missing cc/pincode/GVW blanks, or replaces RechargeKit
    // entirely when it failed / is pending / says "Source down".
    const resolved = await resolveVahanRecord(rcNo, data);
    if (resolved.ok) {
      console.log(`VAHAN CV ${rcNo} source=${resolved.source}`);
      return res.status(200).json({
        success: true,
        source: resolved.source,
        data: normalizeRecord(resolved.record),
      });
    }
    console.log("VAHAN CV: RechargeKit and Fastlane both failed", resolved.message);

    // Still pending after server-side retries — frontend can poll again
    if (data?.status === 2) {
      return res.status(200).json({
        success: false,
        pending: true,
        orderid: data.orderid,
        message: data.msg,
      });
    }

    // Genuine failure on both providers (invalid RC, not found, source down)
    return res.status(200).json({
      success: false,
      pending: false,
      message: card?.message || data?.msg || resolved.message || "RC verification failed",
    });
  } catch (error: any) {
    console.log("RC VERIFY ERROR", error.message);
    return res
      .status(500)
      .json({ success: false, pending: false, message: friendlyMessage(error) });
  }
}
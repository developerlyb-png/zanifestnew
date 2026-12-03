import type { NextApiRequest, NextApiResponse } from "next";
import { friendlyMessage, errorStatus } from "@/utils/friendlyError";
import { resolveVahanRecord } from "@/lib/vahanRecord";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callRechargeKit(rcNo: string) {
  const partnerReqId = "BIKE" + Date.now() + Math.floor(Math.random() * 1000);
  const submitRes = await fetch(
    "https://verify.rechargkit.biz/validation/rcAdvanceVerify",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.RECHARGEKIT_TOKEN}`,
      },
      body: JSON.stringify({ rc_no: rcNo, partner_request_id: partnerReqId }),
      // Don't hang when RechargeKit is down — Fastlane fallback takes over.
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await submitRes.json();
  return { data, partnerReqId };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    if (req.method !== "POST") return res.status(405).end();

    const { registrationNumber } = req.body;
    const cleanNumber = String(registrationNumber || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

    console.log("BIKE NUMBER SEND =>", cleanNumber);

    // RechargeKit's upstream VAHAN lookup is flaky — the same rc_no can fail
    // on one attempt (status 3, "RC Advance validation failed") and succeed
    // immediately on a fresh retry (confirmed live). Each attempt needs its
    // own partner_request_id (RechargeKit rejects reuse), and each is a new
    // order on their side, so keep retries low (matches cv-rc-verify.ts).
    const MAX_ATTEMPTS = 2;
    let data: any = null;
    let partnerReqId = "";

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const result = await callRechargeKit(cleanNumber);
        data = result.data;
        partnerReqId = result.partnerReqId;
      } catch (err: any) {
        // Network error / timeout / non-JSON — RechargeKit is down, not just
        // flaky. Skip the retry and go straight to Fastlane.
        console.log(`BIKE VAHAN ATTEMPT ${attempt} FAILED`, err?.message || err);
        data = { status: 0, msg: `RechargeKit unavailable: ${err?.message || err}` };
        break;
      }
      console.log(`BIKE VAHAN ATTEMPT ${attempt} status=${data.status} msg=${data.msg}`, data);

      if (data.status === 1 || data.status === 2) break; // success or genuinely pending
      if (attempt < MAX_ATTEMPTS) await sleep(1500); // transient failure — retry fresh
    }

    // RechargeKit record (old nested cardData.data.result or new flat
    // cardData shape) first; Fastlane fills missing cc/pincode, or replaces
    // it entirely when RechargeKit failed. See src/lib/vahanRecord.ts.
    const resolved = await resolveVahanRecord(cleanNumber, data);
    let record: any = null;
    let source = "";
    if (resolved.ok) {
      record = resolved.record;
      source = resolved.source;
      console.log(`VAHAN 2W ${cleanNumber} source=${source}`);
    } else {
      if (data?.status === 2) {
        // Pending on RechargeKit and Fastlane had nothing — return the orderid
        return res.status(202).json({
          success: false,
          pending: true,
          message: "RC verification is processing. Please try again in a moment.",
          orderid: data.orderid,
          partnerReqId,
        });
      } else {
        return res.status(400).json({
          success: false,
          message: data?.cardData?.message || data?.msg || data?.message || resolved.message || "RC not found",
          raw: { rechargekit: data, fastlane: resolved.fastlaneRaw },
        });
      }
    }

    const vehicle = record.vehicle_details || {};
    const registration = record.registration_details || {};
    const owner = record.owner_details || {};

    return res.status(200).json({
      success: true,
      source,
      vehicle: {
        number: registration.rc_number || cleanNumber,
        brand: vehicle.maker,
        model: vehicle.model,
        fuel: vehicle.fuel_type,
        engine: vehicle.engine_number,
        chassis: vehicle.chassis_number,
        // Frontend reads this as "<month>/<year>" and splits on "/" for the year.
        year: vehicle.manufactured_date?.year
          ? `${vehicle.manufactured_date.month}/${vehicle.manufactured_date.year}`
          : vehicle.registration_date
          ? `/${String(vehicle.registration_date).slice(0, 4)}`
          : "",
        rto: registration.registered_at,
        cc: vehicle.cubic_capacity,
        rtoCode: cleanNumber.slice(0, 4),
        regDate: vehicle.registration_date,
        ownerName: owner.name,
        // Current policy (Bajaj's renewal quote needs its expiry, insurer and
        // number) and the owner's address, to pre-fill the checkout
        insurance: {
          insurer: record.insurance_details?.insurer || "",
          policyNumber: record.insurance_details?.policy_number || "",
          expiryDate: record.insurance_details?.policy_expiry_date || "", // yyyy-mm-dd
        },
        address: String(owner.present_address || owner.permanent_address || "")
          .replace(/,?\s*\d{6}\s*$/, "")
          .trim(),
        pincode:
          (String(owner.present_address || "").match(/\b(\d{6})\b/) ||
            String(owner.permanent_address || "").match(/\b(\d{6})\b/) ||
            [])[1] || owner.pincode || "",
      },
    });
  } catch (error: any) {
    return res.status(errorStatus(error, 500)).json({ success: false, message: friendlyMessage(error) });
  }
}
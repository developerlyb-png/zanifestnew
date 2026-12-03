import type { NextApiRequest, NextApiResponse } from "next";
import { verifyToken } from "@/utils/verifyToken";
import dbConnect from "@/lib/dbConnect";
import IssuedPolicy from "@/models/IssuedPolicy";
import PayInPayOutRule from "@/models/PayInPayOutRule";
import { computeCommission, policyDate } from "@/utils/payInPayOutMatch";
import { friendlyMessage, errorStatus } from "@/utils/friendlyError";

/**
 * Month-wise premium + commission for the admin dashboard, grouped three ways:
 * by Sales (reporting) Manager, by Branch, and by POSP partner. One Indian
 * financial year (Apr–Mar) per request.
 *
 * - Month  = policyDate() (startDate → paymentReceivedDate → createdAt), the
 *            same date the Commission page buckets by.
 * - Premium = gross premium (incl. GST), same figure as the dashboard KPIs.
 * - Commission = pay-in from the matching Pay-In/Pay-Out rule (exactly what
 *            the Commission page shows); if no rule matches, the commission
 *            amount typed on the policy itself, else 0.
 */

async function requireAdmin(req: NextApiRequest) {
  const token = req.cookies["adminToken"];
  const data = token ? await verifyToken(token) : null;
  if (
    !data ||
    typeof data !== "object" ||
    !("role" in data) ||
    !["superadmin", "admin"].includes((data as any).role)
  ) {
    return null;
  }
  return data;
}

const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

const clean = (v: unknown) => String(v ?? "").trim();

const managerOf = (p: any) => clean(p.assignment?.reportingManager?.name) || "Unassigned";
const branchOf = (p: any) => clean(p.assignment?.branchName) || "Unassigned";
const pospOf = (p: any) =>
  clean(p.assignment?.pospAgent?.name) ||
  clean(p.soldByAgent?.name) ||
  clean(p.assignment?.pospPartner) ||
  clean(p.pospPartner) ||
  "Direct Business";

interface Row {
  name: string;
  premium: number[];
  commission: number[];
  policies: number[];
  totalPremium: number;
  totalCommission: number;
  totalPolicies: number;
  children?: Row[];
}

const newRow = (name: string): Row => ({
  name,
  premium: Array(12).fill(0),
  commission: Array(12).fill(0),
  policies: Array(12).fill(0),
  totalPremium: 0,
  totalCommission: 0,
  totalPolicies: 0,
});

function add(row: Row, m: number, premium: number, commission: number) {
  row.premium[m] += premium;
  row.commission[m] += commission;
  row.policies[m] += 1;
  row.totalPremium += premium;
  row.totalCommission += commission;
  row.totalPolicies += 1;
}

const round = (r: Row): Row => ({
  ...r,
  premium: r.premium.map((n) => Math.round(n)),
  commission: r.commission.map((n) => Math.round(n)),
  totalPremium: Math.round(r.totalPremium),
  totalCommission: Math.round(r.totalCommission),
  children: r.children?.map(round),
});

const sortRows = (rows: Row[]) =>
  rows.sort((a, b) => b.totalPremium - a.totalPremium || a.name.localeCompare(b.name));

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }
  const admin = await requireAdmin(req);
  if (!admin) return res.status(401).json({ success: false, message: "Not authorized" });

  try {
    const now = new Date();
    const currentFy = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
    const fyParam = parseInt(String(req.query.fy ?? ""), 10);
    const fy = fyParam >= 2000 && fyParam <= currentFy + 1 ? fyParam : currentFy;

    const from = new Date(fy, 3, 1);
    const to = new Date(fy + 1, 3, 1);

    await dbConnect();

    // Pre-filter on any of the three dates policyDate() can fall back to,
    // then bucket precisely in JS with the same rule.
    const [policies, rules] = await Promise.all([
      IssuedPolicy.find(
        {
          $or: [
            { startDate: { $gte: from, $lt: to } },
            { startDate: null, paymentReceivedDate: { $gte: from, $lt: to } },
            { startDate: null, paymentReceivedDate: null, createdAt: { $gte: from, $lt: to } },
          ],
        },
        {
          insurer: 1,
          businessSegment: 1,
          lineOfBusiness: 1,
          product: 1,
          policyTypeStructure: 1,
          transactionType: 1,
          mediumOfIssuance: 1,
          premium: 1,
          grossPremium: 1,
          commissionAmount: 1,
          startDate: 1,
          paymentReceivedDate: 1,
          createdAt: 1,
          vehicle: 1,
          createdByAgentId: 1,
          assignment: 1,
          soldByAgent: 1,
          pospPartner: 1,
        }
      ).lean(),
      PayInPayOutRule.find({}).lean(),
    ]);

    const managers = new Map<string, Row & { childMap: Map<string, Row> }>();
    const branches = new Map<string, Row>();
    const posps = new Map<string, Row>();
    const total = newRow("Total");
    let matched = 0;

    for (const p of policies as any[]) {
      const d = policyDate(p);
      if (d < from || d >= to) continue;
      const m = (d.getMonth() + 9) % 12; // Apr → 0 … Mar → 11

      const premium = Number(p.grossPremium ?? p.premium ?? 0) || 0;
      const result = computeCommission(p, rules as any);
      if (result.rule) matched += 1;
      const commission = result.rule ? result.payInAmount : Number(p.commissionAmount) || 0;

      const smName = managerOf(p);
      const pospName = pospOf(p);

      let sm = managers.get(smName);
      if (!sm) {
        sm = Object.assign(newRow(smName), { childMap: new Map<string, Row>() });
        managers.set(smName, sm);
      }
      add(sm, m, premium, commission);
      let child = sm.childMap.get(pospName);
      if (!child) {
        child = newRow(pospName);
        sm.childMap.set(pospName, child);
      }
      add(child, m, premium, commission);

      const bName = branchOf(p);
      if (!branches.has(bName)) branches.set(bName, newRow(bName));
      add(branches.get(bName)!, m, premium, commission);

      if (!posps.has(pospName)) posps.set(pospName, newRow(pospName));
      add(posps.get(pospName)!, m, premium, commission);

      add(total, m, premium, commission);
    }

    const salesManagers = sortRows(
      Array.from(managers.values()).map(({ childMap, ...r }) => ({
        ...r,
        children: sortRows(Array.from(childMap.values())),
      }))
    ).map(round);

    return res.status(200).json({
      success: true,
      fy,
      fyLabel: `FY ${fy}-${String((fy + 1) % 100).padStart(2, "0")}`,
      months: MONTHS,
      salesManagers,
      branches: sortRows(Array.from(branches.values())).map(round),
      posps: sortRows(Array.from(posps.values())).map(round),
      total: round(total),
      rulesMatched: matched,
      policyCount: total.totalPolicies,
    });
  } catch (err: any) {
    console.log("ADMIN DASHBOARD BREAKDOWN ERROR", err);
    return res.status(errorStatus(err, 500)).json({ success: false, message: friendlyMessage(err) });
  }
}

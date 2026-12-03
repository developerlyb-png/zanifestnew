"use client";

import React, { Fragment, useEffect, useMemo, useState } from "react";
import {
  FiChevronRight,
  FiDownload,
  FiUser,
  FiMapPin,
  FiUsers,
  FiAlertCircle,
} from "react-icons/fi";
import s from "@/styles/components/dashboard/BusinessBreakdown.module.css";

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

interface Payload {
  fy: number;
  fyLabel: string;
  months: string[];
  salesManagers: Row[];
  branches: Row[];
  posps: Row[];
  total: Row;
  rulesMatched: number;
  policyCount: number;
}

type Dim = "salesManagers" | "branches" | "posps";
type Metric = "premium" | "commission" | "both";

const DIMS: { key: Dim; label: string; col: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { key: "salesManagers", label: "Sales Manager", col: "Sales Manager", icon: FiUser },
  { key: "branches", label: "Branch", col: "Branch", icon: FiMapPin },
  { key: "posps", label: "POSP Partner", col: "POSP Partner", icon: FiUsers },
];

const METRICS: { key: Metric; label: string }[] = [
  { key: "premium", label: "Premium" },
  { key: "commission", label: "Commission" },
  { key: "both", label: "Both" },
];

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const inrCompact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
  if (a >= 1e3) return `₹${(n / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`;
  return `₹${Math.round(n)}`;
};

const currentFy = () => {
  const d = new Date();
  return d.getMonth() < 3 ? d.getFullYear() - 1 : d.getFullYear();
};
const fyLabel = (y: number) => `FY ${y}-${String((y + 1) % 100).padStart(2, "0")}`;

function csvCell(v: string | number) {
  const t = String(v);
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export default function BusinessBreakdown() {
  const [fy, setFy] = useState(currentFy());
  const [dim, setDim] = useState<Dim>("salesManagers");
  const [metric, setMetric] = useState<Metric>("both");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    fetch(`/api/admin/dashboard-breakdown?fy=${fy}`, { credentials: "include" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) throw new Error(j.message || "Couldn't load the breakdown.");
        return j as Payload;
      })
      .then((j) => alive && setData(j))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [fy]);

  useEffect(() => setOpen(new Set()), [dim, fy]);

  const fyOptions = useMemo(() => {
    const cur = currentFy();
    return Array.from({ length: 5 }, (_, i) => cur - i);
  }, []);

  const rows = data ? data[dim] : [];
  const months = data?.months ?? [];
  const dimCfg = DIMS.find((d) => d.key === dim)!;

  // Shade by the metric being read (premium when "both").
  const heatKey: "premium" | "commission" = metric === "commission" ? "commission" : "premium";
  const maxCell = useMemo(
    () => rows.reduce((m, r) => Math.max(m, ...r[heatKey]), 0),
    [rows, heatKey]
  );
  const heat = (v: number) => {
    if (!v || !maxCell) return undefined;
    const a = 0.05 + 0.25 * (v / maxCell);
    return { background: `rgba(42, 120, 214, ${a.toFixed(3)})` };
  };

  const toggle = (name: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });

  const exportCsv = () => {
    if (!data) return;
    const metricsOut: ("premium" | "commission")[] =
      metric === "both" ? ["premium", "commission"] : [metric];
    const header = [dimCfg.col];
    if (dim === "salesManagers") header.push("POSP Partner");
    header.push("Metric", ...months, "Total");
    const lines = [header.map(csvCell).join(",")];
    const push = (r: Row, sub?: string) => {
      for (const k of metricsOut) {
        const cells: (string | number)[] = [r.name];
        if (dim === "salesManagers") cells.push(sub ?? "All");
        cells.push(
          k === "premium" ? "Premium" : "Commission",
          ...r[k],
          k === "premium" ? r.totalPremium : r.totalCommission
        );
        lines.push(cells.map(csvCell).join(","));
      }
    };
    for (const r of rows) {
      push(r);
      if (dim === "salesManagers") r.children?.forEach((c) => push({ ...c, name: r.name }, c.name));
    }
    push({ ...data.total, name: "Total" });
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${dimCfg.label.replace(/\s+/g, "_").toLowerCase()}_${metric}_${fyLabel(fy).replace(/\s+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const Cell = ({ r, i, isTotal }: { r: Row; i: number; isTotal?: boolean }) => {
    const p = r.premium[i];
    const c = r.commission[i];
    const empty = !p && !c;
    return (
      <td
        className={`${s.num} ${empty ? s.zero : ""}`}
        style={isTotal ? undefined : heat(r[heatKey][i])}
        title={empty ? undefined : `${months[i]}: ${inr(p)} premium · ${inr(c)} commission · ${r.policies[i]} policies`}
      >
        {empty ? (
          "–"
        ) : metric === "both" ? (
          <div className={s.stack}>
            <span className={s.stackMain}>{inrCompact(p)}</span>
            <span className={s.stackSub}>{c ? inrCompact(c) : "–"}</span>
          </div>
        ) : (
          inrCompact(metric === "premium" ? p : c)
        )}
      </td>
    );
  };

  const TotalCell = ({ r }: { r: Row }) => (
    <td className={`${s.num} ${s.totalCol}`} title={`${r.totalPolicies} policies`}>
      {metric === "both" ? (
        <div className={s.stack}>
          <span className={s.stackMain}>{inrCompact(r.totalPremium)}</span>
          <span className={s.stackSub}>{r.totalCommission ? inrCompact(r.totalCommission) : "–"}</span>
        </div>
      ) : (
        inrCompact(metric === "premium" ? r.totalPremium : r.totalCommission)
      )}
    </td>
  );

  const total = data?.total;
  const rate = total && total.totalPremium ? (total.totalCommission / total.totalPremium) * 100 : 0;

  return (
    <section className={s.panel}>
      {/* ---------- header ---------- */}
      <div className={s.head}>
        <div>
          <h3 className={s.title}>Business Breakdown</h3>
          <p className={s.sub}>
            Month-wise premium and commission · {fyLabel(fy)} (Apr – Mar)
          </p>
        </div>
        <div className={s.headActions}>
          <select
            className={s.select}
            value={fy}
            onChange={(e) => setFy(Number(e.target.value))}
            aria-label="Financial year"
          >
            {fyOptions.map((y) => (
              <option key={y} value={y}>
                {fyLabel(y)}
              </option>
            ))}
          </select>
          <button type="button" className={s.exportBtn} onClick={exportCsv} disabled={!data || !rows.length}>
            <FiDownload size={14} /> Export
          </button>
        </div>
      </div>

      {/* ---------- summary ---------- */}
      {total && (
        <div className={s.summary}>
          <div className={s.sumItem}>
            <span className={s.sumLabel}>Total Premium</span>
            <span className={s.sumValue}>{inr(total.totalPremium)}</span>
          </div>
          <div className={s.sumItem}>
            <span className={s.sumLabel}>Total Commission</span>
            <span className={s.sumValue}>{inr(total.totalCommission)}</span>
          </div>
          <div className={s.sumItem}>
            <span className={s.sumLabel}>Effective Rate</span>
            <span className={s.sumValue}>{rate.toFixed(1)}%</span>
          </div>
          <div className={s.sumItem}>
            <span className={s.sumLabel}>Policies</span>
            <span className={s.sumValue}>{total.totalPolicies.toLocaleString("en-IN")}</span>
          </div>
        </div>
      )}

      {/* ---------- controls ---------- */}
      <div className={s.controls}>
        <div className={s.tabs} role="tablist" aria-label="Group by">
          {DIMS.map((d) => (
            <button
              key={d.key}
              type="button"
              role="tab"
              aria-selected={dim === d.key}
              className={dim === d.key ? s.tabActive : s.tab}
              onClick={() => setDim(d.key)}
            >
              <d.icon size={14} /> {d.label}
              {data && <span className={s.tabCount}>{data[d.key].length}</span>}
            </button>
          ))}
        </div>
        <div className={s.segmented} role="tablist" aria-label="Metric">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={metric === m.key}
              className={metric === m.key ? s.segActive : s.seg}
              onClick={() => setMetric(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {metric === "both" && (
        <div className={s.legend}>
          <span><i className={s.legendMain} /> Premium (top)</span>
          <span><i className={s.legendSub} /> Commission (below)</span>
        </div>
      )}

      {/* ---------- table ---------- */}
      {loading ? (
        <div className={s.skeleton}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className={s.skelRow} />
          ))}
        </div>
      ) : error ? (
        <p className={s.error}>
          <FiAlertCircle size={15} /> {error}
        </p>
      ) : !rows.length ? (
        <p className={s.empty}>No policies in {fyLabel(fy)}.</p>
      ) : (
        <div className={s.scroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th className={s.nameCol}>{dimCfg.col}</th>
                {months.map((m) => (
                  <th key={m} className={s.num}>
                    {m}
                  </th>
                ))}
                <th className={`${s.num} ${s.totalCol}`}>Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const expandable = dim === "salesManagers" && !!r.children?.length;
                const isOpen = open.has(r.name);
                return (
                  <Fragment key={r.name}>
                    <tr className={isOpen ? s.rowOpen : undefined}>
                      <td className={s.nameCol}>
                        {expandable ? (
                          <button
                            type="button"
                            className={s.expand}
                            onClick={() => toggle(r.name)}
                            aria-expanded={isOpen}
                          >
                            <FiChevronRight size={14} className={isOpen ? s.chevOpen : s.chev} />
                            <span className={s.name}>{r.name}</span>
                            <span className={s.badge}>{r.children!.length}</span>
                          </button>
                        ) : (
                          <span className={`${s.name} ${s.namePad}`}>{r.name}</span>
                        )}
                      </td>
                      {months.map((_, i) => (
                        <Cell key={i} r={r} i={i} />
                      ))}
                      <TotalCell r={r} />
                    </tr>
                    {expandable &&
                      isOpen &&
                      r.children!.map((c) => (
                        <tr key={`${r.name}::${c.name}`} className={s.childRow}>
                          <td className={s.nameCol}>
                            <span className={s.childName}>{c.name}</span>
                          </td>
                          {months.map((_, i) => (
                            <Cell key={i} r={c} i={i} />
                          ))}
                          <TotalCell r={c} />
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
            {total && (
              <tfoot>
                <tr>
                  <td className={s.nameCol}>
                    <span className={`${s.name} ${s.namePad}`}>Total</span>
                  </td>
                  {months.map((_, i) => (
                    <Cell key={i} r={total} i={i} isTotal />
                  ))}
                  <TotalCell r={total} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {data && data.policyCount > data.rulesMatched && (
        <p className={s.note}>
          Commission is the pay-in from your Pay-In / Pay-Out rules.{" "}
          {data.policyCount - data.rulesMatched} of {data.policyCount} policies have no matching rule, so they use
          the commission entered on the policy (or ₹0).
        </p>
      )}
    </section>
  );
}

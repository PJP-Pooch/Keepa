"use client";

import { useState, useRef } from "react";

interface PriceResult {
  headers: string[];
  rows: (string | number | null)[][];
  tokensLeft: number;
  warnings?: string[];
}

const DOMAIN_LABELS: Record<number, string> = {
  1: "Amazon.com (US)",
  2: "Amazon.co.uk (UK)",
  3: "Amazon.de (DE)",
  4: "Amazon.fr (FR)",
  5: "Amazon.co.jp (JP)",
  6: "Amazon.ca (CA)",
  8: "Amazon.it (IT)",
  9: "Amazon.es (ES)",
  10: "Amazon.in (IN)",
  11: "Amazon.com.mx (MX)",
  13: "Amazon.com.au (AU)",
};

const CURRENCY: Record<number, string> = {
  1: "$", 2: "£", 3: "€", 4: "€", 5: "¥",
  6: "C$", 8: "€", 9: "€", 10: "₹", 11: "MX$", 13: "A$",
};

function formatPrice(val: number | string | null, domain: number): string {
  if (val === null) return "—";
  const sym = CURRENCY[domain] ?? "$";
  return `${sym}${Number(val).toFixed(2)}`;
}

function toCSV(headers: string[], rows: (string | number | null)[][]): string {
  const escape = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...rows].map((row) => row.map(escape).join(",")).join("\n");
}

export default function Home() {
  const [asins, setAsins] = useState("B071JM699P\nB074DZ6NJB\nB073Q9PSWD");
  const [priceType, setPriceType] = useState(0);
  const [domain, setDomain] = useState(1);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PriceResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = (ev.target?.result as string) ?? "";
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
      setAsins(lines.join("\n"));
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  async function handleFetch() {
    setLoading(true);
    setError(null);
    setResult(null);

    const asinList = asins
      .split(/[\n,\s]+/)
      .map((a) => a.trim().toUpperCase())
      .filter((a) => /^[A-Z0-9]{10}$/.test(a));

    if (!asinList.length) {
      setError("No valid ASINs found. ASINs are 10-character alphanumeric codes (e.g. B071JM699P).");
      setLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          asins: asinList,
          priceType,
          domain,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to fetch data");
      } else {
        setResult(data as PriceResult);
      }
    } catch {
      setError("Network error — please try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleExport() {
    if (!result) return;
    const csv = toCSV(result.headers, result.rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `keepa_prices_${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const preview = result?.rows.slice(0, 12) ?? [];

  return (
    <main className="min-h-screen bg-gray-50 py-10 px-4">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Keepa Price History</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Fetch daily Amazon price history for any list of ASINs and export to CSV.
          </p>
        </div>

        {/* Input card */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-4">
          {/* ASIN textarea */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-gray-700">
                ASINs <span className="text-gray-400 font-normal">(one per line)</span>
              </label>
              <button
                onClick={() => fileRef.current?.click()}
                className="text-xs text-blue-600 hover:text-blue-800 font-medium"
              >
                Upload .txt file
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.csv"
                className="hidden"
                onChange={handleFile}
              />
            </div>
            <textarea
              value={asins}
              onChange={(e) => setAsins(e.target.value)}
              rows={5}
              spellCheck={false}
              placeholder={"B071JM699P\nB074DZ6NJB\nB073Q9PSWD"}
              className="w-full font-mono text-sm border border-gray-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
            />
          </div>

          {/* Settings row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="text-xs text-gray-500 mb-1 block">Price Type</label>
              <select
                value={priceType}
                onChange={(e) => setPriceType(Number(e.target.value))}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value={0}>Amazon</option>
                <option value={1}>New (3rd party)</option>
                <option value={2}>Used</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1 block">Marketplace</label>
              <select
                value={domain}
                onChange={(e) => setDomain(Number(e.target.value))}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {Object.entries(DOMAIN_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1 block">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1 block">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <button
            onClick={handleFetch}
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors"
          >
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                Fetching...
              </span>
            ) : (
              "Fetch Price History"
            )}
          </button>
        </div>

        {/* Error */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Results */}
        {result && (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-4">
            {/* Stats + export */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="font-semibold text-gray-900">
                  {result.rows.length.toLocaleString()} days &times;{" "}
                  {result.headers.length - 1} ASIN
                  {result.headers.length - 1 !== 1 ? "s" : ""}
                </p>
                <p className="text-xs text-gray-400">
                  {result.rows[0]?.[0]} &rarr; {result.rows[result.rows.length - 1]?.[0]}
                  {" · "}
                  {result.tokensLeft.toLocaleString()} Keepa tokens remaining
                </p>
                {result.warnings && result.warnings.length > 0 && (
                  <p className="text-xs text-amber-600">
                    {result.warnings.length} warning
                    {result.warnings.length !== 1 ? "s" : ""}:{" "}
                    {result.warnings.slice(0, 3).join("; ")}
                    {result.warnings.length > 3 ? "…" : ""}
                  </p>
                )}
              </div>
              <button
                onClick={handleExport}
                className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold px-4 py-2 rounded-xl transition-colors"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Export CSV
              </button>
            </div>

            {/* Preview table */}
            <div className="overflow-x-auto rounded-xl border border-gray-100">
              <table className="text-xs w-full">
                <thead>
                  <tr className="bg-gray-50">
                    {result.headers.map((h) => (
                      <th
                        key={h}
                        className="px-3 py-2.5 text-left font-semibold text-gray-600 whitespace-nowrap border-b border-gray-100"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((row, i) => (
                    <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-gray-50/40"}>
                      {row.map((cell, j) => (
                        <td key={j} className="px-3 py-1.5 text-gray-700 whitespace-nowrap">
                          {j === 0 ? (
                            <span className="font-mono text-gray-500">{cell}</span>
                          ) : cell === null ? (
                            <span className="text-gray-300">—</span>
                          ) : (
                            formatPrice(cell, domain)
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {result.rows.length > 12 && (
              <p className="text-xs text-center text-gray-400">
                Showing 12 of {result.rows.length.toLocaleString()} rows — export CSV for full data
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

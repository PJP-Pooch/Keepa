import { NextRequest, NextResponse } from "next/server";

const KEEPA_KEY = process.env.KEEPA_API_KEY!;
const BATCH_SIZE = 20; // conservative for serverless timeout

function keepaMinutesToDate(km: number): Date {
  return new Date((21564000 + km) * 60000);
}

function buildDailyPrices(
  priceData: number[] | null,
  startDate?: string,
  endDate?: string
): Record<string, number> {
  if (!priceData || priceData.length < 2) return {};

  // Parse sparse change-log into (dateStr, price) events
  const events: Array<[string, number]> = [];
  for (let i = 0; i < priceData.length - 1; i += 2) {
    const val = priceData[i + 1];
    if (val > 0) {
      const d = keepaMinutesToDate(priceData[i]);
      events.push([d.toISOString().split("T")[0], val / 100]);
    }
  }
  if (events.length === 0) return {};
  events.sort((a, b) => a[0].localeCompare(b[0]));

  const rangeStart = startDate ?? events[0][0];
  const rangeEnd = endDate ?? new Date().toISOString().split("T")[0];

  const result: Record<string, number> = {};
  const cur = new Date(rangeStart + "T00:00:00Z");
  const end = new Date(rangeEnd + "T00:00:00Z");

  let idx = 0;
  let lastPrice: number | null = null;

  // Carry the last known price before the range start
  while (idx < events.length && events[idx][0] < rangeStart) {
    lastPrice = events[idx][1];
    idx++;
  }

  while (cur <= end) {
    const dateStr = cur.toISOString().split("T")[0];
    while (idx < events.length && events[idx][0] <= dateStr) {
      lastPrice = events[idx][1];
      idx++;
    }
    if (lastPrice !== null) result[dateStr] = lastPrice;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  return result;
}

export async function POST(req: NextRequest) {
  try {
    const { asins, priceType = 0, startDate, endDate, domain = 1 } =
      (await req.json()) as {
        asins: string[];
        priceType?: number;
        startDate?: string;
        endDate?: string;
        domain?: number;
      };

    if (!asins?.length)
      return NextResponse.json({ error: "No ASINs provided" }, { status: 400 });

    const allPrices: Record<string, Record<string, number>> = {};
    const warnings: string[] = [];
    let tokensLeft = 0;

    for (let i = 0; i < asins.length; i += BATCH_SIZE) {
      const batch = asins.slice(i, i + BATCH_SIZE);
      const url =
        `https://api.keepa.com/product?key=${KEEPA_KEY}` +
        `&domain=${domain}&asin=${batch.join(",")}`;

      const res = await fetch(url, { next: { revalidate: 0 } });
      if (!res.ok) {
        warnings.push(`Batch ${Math.floor(i / BATCH_SIZE) + 1}: HTTP ${res.status}`);
        continue;
      }

      const data = (await res.json()) as {
        tokensLeft: number;
        products: Array<{ asin: string; csv: (number[] | null)[] }>;
      };
      tokensLeft = data.tokensLeft ?? 0;

      for (const product of data.products ?? []) {
        const asin = product.asin;
        const raw = product.csv?.[priceType] ?? null;
        const daily = buildDailyPrices(raw, startDate, endDate);

        if (Object.keys(daily).length > 0) {
          allPrices[asin] = daily;
        } else {
          warnings.push(`${asin}: no price history`);
        }
      }
    }

    if (!Object.keys(allPrices).length)
      return NextResponse.json(
        { error: "No price data found", warnings },
        { status: 404 }
      );

    // Union of all dates across all ASINs
    const allDates = new Set<string>();
    for (const prices of Object.values(allPrices))
      for (const d of Object.keys(prices)) allDates.add(d);

    const sortedDates = [...allDates].sort();
    const sortedAsins = Object.keys(allPrices).sort();

    const headers = ["Date", ...sortedAsins];
    const rows = sortedDates.map((date) => [
      date,
      ...sortedAsins.map((asin) => allPrices[asin]?.[date] ?? null),
    ]);

    return NextResponse.json({ headers, rows, tokensLeft, warnings });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

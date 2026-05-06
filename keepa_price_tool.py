#!/usr/bin/env python3
"""
Keepa Amazon Daily Price History Tool
Fetches daily Amazon price history for a list of ASINs and exports to CSV.

Usage:
  python keepa_price_tool.py                          # reads asins.txt
  python keepa_price_tool.py --file my_asins.txt
  python keepa_price_tool.py --asins B071JM699P B074DZ6NJB
  python keepa_price_tool.py --file asins.txt --start-date 2024-01-01 --end-date 2024-12-31
"""

import argparse
import sys
from datetime import datetime, timezone

import pandas as pd
import keepa

# ── Configuration ──────────────────────────────────────────────────────────────
KEEPA_API_KEY = "4lth0t35h143co66kj1fmtptaqlnbrsvs9cj2m3r7o5i2r03rii0rbptppnuhqre"

PRICE_TYPE_LABELS = {
    0: "Amazon",
    1: "New (Marketplace)",
    2: "Used (Marketplace)",
}

BATCH_SIZE = 100  # Keepa allows up to 100 ASINs per request
# ──────────────────────────────────────────────────────────────────────────────


def keepa_minutes_to_dt(keepa_minutes: int) -> datetime:
    """Convert Keepa internal minute value to a UTC datetime."""
    unix_ms = (21564000 + keepa_minutes) * 60000
    return datetime.fromtimestamp(unix_ms / 1000, tz=timezone.utc).replace(tzinfo=None)


def extract_daily_prices(csv_data: list, price_index: int = 0) -> pd.Series:
    """
    Parse raw Keepa csv data into a daily-resampled price Series.

    Keepa stores events as flat arrays: [time, price, time, price, ...]
    Prices are in cents; -1 means "no listing". Forward-fill fills gaps
    between price-change events so every calendar day has a value.
    """
    raw = csv_data[price_index] if csv_data and len(csv_data) > price_index else None
    if raw is None or len(raw) == 0:
        return pd.Series(dtype=float, name="price")

    dates, prices = [], []
    for km, val in zip(raw[::2], raw[1::2]):
        dates.append(keepa_minutes_to_dt(km))
        prices.append(val / 100.0 if val > 0 else None)  # -1 → None (out of stock / no data)

    series = pd.Series(prices, index=pd.DatetimeIndex(dates))
    series = series[~series.index.duplicated(keep="last")].sort_index()

    if series.empty:
        return series

    # Expand sparse change-log into a daily series
    daily = series.resample("D").last().ffill()
    return daily


def load_asins_from_file(path: str) -> list[str]:
    with open(path, "r") as f:
        return [line.strip().upper() for line in f if line.strip() and not line.startswith("#")]


def main():
    parser = argparse.ArgumentParser(
        description="Fetch daily Amazon price history from Keepa and export to CSV.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    parser.add_argument("--file", "-f", help="Text file with ASINs, one per line")
    parser.add_argument("--asins", "-a", nargs="+", metavar="ASIN", help="ASINs passed directly")
    parser.add_argument("--output", "-o", default="price_history.csv", help="Output CSV path (default: price_history.csv)")
    parser.add_argument(
        "--price-type",
        "-p",
        type=int,
        default=0,
        choices=[0, 1, 2],
        help="0=Amazon price (default), 1=New marketplace, 2=Used marketplace",
    )
    parser.add_argument("--start-date", help="Only include dates >= YYYY-MM-DD")
    parser.add_argument("--end-date", help="Only include dates <= YYYY-MM-DD")
    parser.add_argument(
        "--long",
        action="store_true",
        help="Output long format (Date, ASIN, Price) instead of wide format",
    )
    args = parser.parse_args()

    # ── Collect ASINs ──────────────────────────────────────────────────────────
    asins: list[str] = []
    if args.file:
        asins += load_asins_from_file(args.file)
    if args.asins:
        asins += [a.upper() for a in args.asins]

    if not asins:
        try:
            asins = load_asins_from_file("asins.txt")
            print(f"Loaded {len(asins)} ASINs from asins.txt")
        except FileNotFoundError:
            print("Error: No ASINs provided. Use --file, --asins, or create asins.txt")
            sys.exit(1)

    asins = list(dict.fromkeys(asins))  # deduplicate, preserve order
    print(f"Querying {len(asins)} ASIN(s) for '{PRICE_TYPE_LABELS[args.price_type]}' price...")

    # ── Connect & query Keepa ──────────────────────────────────────────────────
    api = keepa.Keepa(KEEPA_API_KEY)
    print(f"Keepa tokens available: {api.tokens_left}")

    all_series: dict[str, pd.Series] = {}

    for i in range(0, len(asins), BATCH_SIZE):
        batch = asins[i : i + BATCH_SIZE]
        print(f"  Fetching batch {i // BATCH_SIZE + 1}/{-(-len(asins) // BATCH_SIZE)} ({len(batch)} ASINs)...")
        try:
            products = api.query(batch, progress_bar=False)
        except Exception as exc:
            print(f"  Batch error: {exc}")
            continue

        for product in products:
            asin = product["asin"]
            try:
                daily = extract_daily_prices(product["csv"], args.price_type)
                if not daily.empty:
                    all_series[asin] = daily
                    print(f"    {asin}: {len(daily)} days of data")
                else:
                    print(f"    {asin}: no price data found")
            except Exception as exc:
                print(f"    {asin}: error — {exc}")

    if not all_series:
        print("\nNo price data retrieved. Check your ASINs or API key.")
        sys.exit(1)

    # ── Build DataFrame ────────────────────────────────────────────────────────
    df = pd.DataFrame(all_series)
    df.index = pd.to_datetime(df.index)
    df.sort_index(inplace=True)

    if args.start_date:
        df = df[df.index >= args.start_date]
    if args.end_date:
        df = df[df.index <= args.end_date]

    df.index = df.index.strftime("%Y-%m-%d")
    df.index.name = "Date"

    # ── Export ─────────────────────────────────────────────────────────────────
    if args.long:
        out = df.stack().reset_index()
        out.columns = ["Date", "ASIN", "Price (USD)"]
        out["Price (USD)"] = out["Price (USD)"].round(2)
        out.to_csv(args.output, index=False)
    else:
        df = df.round(2)
        df.to_csv(args.output)

    print(f"\nDone. Exported to: {args.output}")
    print(f"  Rows : {len(df)}")
    print(f"  ASINs: {len(df.columns) if not args.long else len(all_series)}")
    if len(df):
        print(f"  Range: {df.index[0]} → {df.index[-1]}")
    print(f"  Keepa tokens remaining: {api.tokens_left}")


if __name__ == "__main__":
    main()

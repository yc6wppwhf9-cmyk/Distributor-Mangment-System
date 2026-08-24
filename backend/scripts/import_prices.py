"""
Price import script for the "LAPTOP TREKKING" style price-list Excel file.

The sheet has its real header on the *second* row and two rate columns per item
(an old rate/basic pair and a new rate/basic pair), e.g.:

    CHANNEL | FG_ITEM_CODE | FG_ITEM_NAME | ITEM_NAME | Rate INC GST | Baasic | ADD 7% | Rate INC GST | Baasic | Remark
                                (old rate)   (old basic)              (new rate) (new basic)

FG_ITEM_NAME is the full descriptive name including the colour code, e.g.
"Priority DRIFT 001 School bag BLK-ARBL". Products in the DB are stored without
colour in `name` (colour is a separate field), so this script matches each row
to the product whose `name` is the longest matching prefix of FG_ITEM_NAME —
this is deliberately more precise than the app's built-in bulk-price endpoint,
which matches on design-group substrings only and would incorrectly set one
price for e.g. every "DRIFT" product regardless of bag type.

Sets:
    product.mrp   = new "Rate INC GST" (consumer price)
    product.price = new "Baasic"       (distributor/net price)

Usage:
    py backend/scripts/import_prices.py "C:\\path\\to\\pricelist.xlsx"           # dry run (default, no DB writes)
    py backend/scripts/import_prices.py "C:\\path\\to\\pricelist.xlsx" --commit   # actually writes to DB

Reads MONGO_URL / DB_NAME from backend/.env (same as the running app).
"""
import argparse
import asyncio
import logging
import os
import re
import sys
from pathlib import Path

import pandas as pd
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

logging.basicConfig(level=logging.INFO, format="%(message)s")
log = logging.getLogger("import_prices")

ROOT_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT_DIR / ".env"


def norm(s):
    return re.sub(r"\s+", " ", str(s or "").strip().upper())


def load_dataframe(path: Path) -> pd.DataFrame:
    df = pd.read_excel(path, header=0)
    unnamed_ratio = sum(1 for c in df.columns if str(c).startswith("Unnamed")) / max(len(df.columns), 1)
    if unnamed_ratio > 0.3:
        df = pd.read_excel(path, header=1)
    return df


def find_col(df, exact_name):
    for c in df.columns:
        if norm(c) == norm(exact_name):
            return c
    return None


def resolve_rate_columns(df):
    """Positionally locate the old/new Rate-INC-GST and Baasic columns.

    Layout is: ..., FG_ITEM_NAME, ITEM_NAME, <old rate>, <old basic>, ADD 7%, <new rate>, <new basic>, Remark
    """
    add7_idx = None
    for i, c in enumerate(df.columns):
        if norm(c).replace(" ", "") in ("ADD7", "ADD7%"):
            add7_idx = i
            break
    if add7_idx is None or add7_idx < 2 or add7_idx + 2 >= len(df.columns):
        return None
    old_rate_col = df.columns[add7_idx - 2]
    old_basic_col = df.columns[add7_idx - 1]
    new_rate_col = df.columns[add7_idx + 1]
    new_basic_col = df.columns[add7_idx + 2]
    return old_rate_col, old_basic_col, new_rate_col, new_basic_col


def to_number(v):
    try:
        cleaned = re.sub(r"[^0-9.]", "", str(v or ""))
        return round(float(cleaned), 2) if cleaned else None
    except Exception:
        return None


def best_product_match(full_name_tokens, products):
    """Return the product whose name is the longest token-prefix match of full_name_tokens."""
    stripped_tokens = full_name_tokens
    if stripped_tokens and stripped_tokens[0] == "PRIORITY":
        stripped_tokens = stripped_tokens[1:]

    best = None
    best_len = 0
    for p in products:
        p_tokens = p["_tokens"]
        if not p_tokens:
            continue
        for candidate_tokens in (full_name_tokens, stripped_tokens):
            if len(candidate_tokens) >= len(p_tokens) and candidate_tokens[: len(p_tokens)] == p_tokens:
                if len(p_tokens) > best_len:
                    best_len = len(p_tokens)
                    best = p
    return best


async def main():
    parser = argparse.ArgumentParser(description="Import prices from the LAPTOP TREKKING style Excel price list.")
    parser.add_argument("excel_path", help="Path to the price-list .xlsx file")
    parser.add_argument("--commit", action="store_true", help="Actually write changes to the DB (default is dry-run)")
    args = parser.parse_args()

    excel_path = Path(args.excel_path)
    if not excel_path.exists():
        log.error(f"File not found: {excel_path}")
        sys.exit(1)

    if not ENV_PATH.exists():
        log.error(f"No .env found at {ENV_PATH}. Set MONGO_URL / DB_NAME there before running this script.")
        sys.exit(1)
    load_dotenv(dotenv_path=ENV_PATH)

    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    db_name = os.environ.get("DB_NAME", "priority_bags")
    client = AsyncIOMotorClient(mongo_url, tls=True, serverSelectionTimeoutMS=5000)
    db = client[db_name]

    df = load_dataframe(excel_path)

    name_col = find_col(df, "FG_ITEM_NAME") or find_col(df, "ITEM_NAME")
    code_col = find_col(df, "FG_ITEM_CODE")
    rate_cols = resolve_rate_columns(df)

    if not name_col or not rate_cols:
        log.error("Could not find expected columns (FG_ITEM_NAME, ADD 7%%, rate/basic pairs).")
        log.error(f"Columns found: {list(df.columns)}")
        sys.exit(1)

    _, _, new_rate_col, new_basic_col = rate_cols
    log.info(f"Name column: '{name_col}' | New MRP column: '{new_rate_col}' | New price column: '{new_basic_col}'")
    if not args.commit:
        log.info("*** DRY RUN — no changes will be written. Pass --commit to apply. ***")

    products = await db.products.find({}, {"_id": 0, "id": 1, "name": 1, "mrp": 1, "price": 1}).to_list(10000)
    for p in products:
        p["_tokens"] = norm(p.get("name", "")).split(" ") if p.get("name") else []
    log.info(f"Loaded {len(products)} products from DB for matching.")

    records = df.to_dict("records")
    log.info(f"Processing {len(records)} rows...")

    matched_count = 0
    unmatched_rows = []

    for row in records:
        full_name = str(row.get(name_col) or "").strip()
        if not full_name or full_name.upper() == "NAN":
            continue

        new_mrp = to_number(row.get(new_rate_col))
        new_price = to_number(row.get(new_basic_col))
        if new_mrp is None and new_price is None:
            continue

        full_tokens = norm(full_name).split(" ")
        product = best_product_match(full_tokens, products)

        code = str(row.get(code_col) or "").strip() if code_col else ""
        if not product:
            unmatched_rows.append((code, full_name))
            log.warning(f"  NO MATCH  [{code}] '{full_name}'")
            continue

        matched_count += 1
        set_fields = {}
        if new_mrp is not None:
            set_fields["mrp"] = new_mrp
        if new_price is not None:
            set_fields["price"] = new_price

        if args.commit:
            await db.products.update_one({"id": product["id"]}, {"$set": set_fields})
            log.info(f"  UPDATED   [{code}] '{full_name}' -> product '{product['name']}' set {set_fields}")
        else:
            old = {"mrp": product.get("mrp"), "price": product.get("price")}
            log.info(f"  WOULD UPDATE [{code}] '{full_name}' -> product '{product['name']}'  {old} -> {set_fields}")

    log.info("")
    log.info(f"Rows matched: {matched_count}/{len(records)}")
    if unmatched_rows:
        log.info(f"Unmatched rows ({len(unmatched_rows)}):")
        for code, name in unmatched_rows:
            log.info(f"    [{code}] {name}")

    client.close()


if __name__ == "__main__":
    asyncio.run(main())

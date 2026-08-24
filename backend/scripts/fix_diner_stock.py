"""
One-off fix for the "Priority Diner Large/Medium/Small" products, which were
being zeroed out on every ERP stock sync because their numbered/coloured ERP
rows (e.g. "Priority Diner 001 Tiffin Bag Extra Large DM BLK") never matched
the catalog product names in the DB (see admin.py process_stock_dataframe's
"unmatched products get set to 0" behavior).

Sets `stock` (and `availability`) directly for the 3 catalog products, summed
from the ERP stock sheet:
    Large  (Diner 001 + 002, "Extra Large" rows) = 1957
    Medium (Diner 007-012, "Medium" rows)        = 5426
    Small  (Diner 007-012, "Small" rows)         = 11693

This is a one-time manual correction. Going forward, admin.py's stock sync has
a new "Size-Family Rollup" matcher (section 3.6) that should keep these in
sync automatically on future uploads.

Usage:
    py backend/scripts/fix_diner_stock.py            # dry run (default)
    py backend/scripts/fix_diner_stock.py --commit    # actually writes to DB
"""
import argparse
import asyncio
import logging
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

logging.basicConfig(level=logging.INFO, format="%(message)s")
log = logging.getLogger("fix_diner_stock")

ROOT_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT_DIR / ".env"

TARGETS = {
    "LARGE": 1957,
    "MEDIUM": 5426,
    "SMALL": 11693,
}


async def main():
    parser = argparse.ArgumentParser(description="Set stock for the Priority Diner Large/Medium/Small products.")
    parser.add_argument("--commit", action="store_true", help="Actually write changes to the DB (default is dry-run)")
    args = parser.parse_args()

    if not ENV_PATH.exists():
        log.error(f"No .env found at {ENV_PATH}. Set MONGO_URL / DB_NAME there before running this script.")
        sys.exit(1)
    load_dotenv(dotenv_path=ENV_PATH)

    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    db_name = os.environ.get("DB_NAME", "priority_bags")
    client = AsyncIOMotorClient(mongo_url, tls=True, serverSelectionTimeoutMS=5000)
    db = client[db_name]

    if not args.commit:
        log.info("*** DRY RUN — no changes will be written. Pass --commit to apply. ***")

    products = await db.products.find(
        {"name": {"$regex": r"\bDiner\b", "$options": "i"}},
        {"_id": 0, "id": 1, "name": 1, "stock": 1, "colors": 1},
    ).to_list(100)

    for size, qty in TARGETS.items():
        matches = [p for p in products if size in p.get("name", "").upper()]
        if len(matches) != 1:
            log.warning(f"Expected exactly 1 product matching '{size}', found {len(matches)}: {[p['name'] for p in matches]}")
            continue

        product = matches[0]
        log.info(f"'{product['name']}' (id={product['id']}): current stock={product.get('stock')} -> new stock={qty}")

        if args.commit:
            # Also zero-fill any existing color entries' stock so totals stay consistent
            reset_colors = []
            for c in product.get("colors", []):
                c2 = c.copy()
                c2["stock"] = 0
                reset_colors.append(c2)

            await db.products.update_one(
                {"id": product["id"]},
                {"$set": {
                    "stock": qty,
                    "colors": reset_colors,
                    "availability": "In Stock" if qty > 0 else "Out of Stock",
                }},
            )

    if not args.commit:
        log.info("Dry run complete. Re-run with --commit to apply.")

    client.close()


if __name__ == "__main__":
    asyncio.run(main())

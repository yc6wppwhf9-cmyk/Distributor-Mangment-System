import os
import logging
from motor.motor_asyncio import AsyncIOMotorClient
from .config import ENV_PATH
from dotenv import load_dotenv

load_dotenv(dotenv_path=ENV_PATH)

mongo_url = os.environ.get('MONGO_URL', 'mongodb://localhost:27017')
db_name = os.environ.get('DB_NAME', 'priority_bags')
client = AsyncIOMotorClient(
    mongo_url,
    tls=True,
    serverSelectionTimeoutMS=5000
)
db = client[db_name]


async def create_indexes():
    await db.users.create_index("role")
    await db.orders.create_index("user_id")
    await db.orders.create_index("created_at")
    await _ensure_unique_order_numbers()
    await db.orders.create_index("id")
    # One order per checkout submission (see create_order); only orders that carry a request_id.
    await db.orders.create_index(
        [("placed_by_id", 1), ("request_id", 1)], unique=True, name="order_request_once",
        partialFilterExpression={"request_id": {"$type": "string"}},
    )
    await db.orders.create_index("user_email")
    await db.orders.create_index("status")
    await db.products.create_index("id")
    await db.products.create_index("category")
    await db.users.create_index("last_active")
    await db.audit_logs.create_index([("action", 1), ("timestamp", 1)])
    await db.product_views.create_index("timestamp")
    await db.product_views.create_index([("user_id", 1), ("product_id", 1), ("timestamp", -1)])
    logging.info("Database indexes created.")
    await scrub_recoverable_passwords()


async def _ensure_unique_order_numbers():
    """Make the database refuse two orders with the same number. Older data may already
    contain duplicates; then the plain index is kept and the duplicates are logged, since
    new numbers come from an atomic counter anyway."""
    info = await db.orders.index_information()
    if info.get("order_number_1", {}).get("unique"):
        return
    try:
        if "order_number_1" in info:
            await db.orders.drop_index("order_number_1")
        await db.orders.create_index("order_number", unique=True, sparse=True)
    except Exception as e:
        logging.warning(f"Order numbers are not unique yet ({e}); keeping a plain index.")
        try:
            await db.orders.create_index("order_number")
        except Exception:
            pass


async def scrub_recoverable_passwords():
    """Passwords used to be kept in a decryptable form next to their hash. Only the one-way
    hash is needed to sign in, so the recoverable copies are removed."""
    result = await db.users.update_many(
        {"$or": [{"encrypted_password": {"$exists": True}}, {"password_text": {"$exists": True}}]},
        {"$unset": {"encrypted_password": "", "password_text": ""}},
    )
    if result.modified_count:
        logging.info(f"Removed recoverable passwords from {result.modified_count} accounts.")

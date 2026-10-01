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
    await db.orders.create_index("order_number")
    await db.orders.create_index("user_email")
    await db.orders.create_index("status")
    await db.products.create_index("id")
    await db.products.create_index("category")
    await db.users.create_index("last_active")
    await db.audit_logs.create_index([("action", 1), ("timestamp", 1)])
    await db.product_views.create_index("timestamp")
    await db.product_views.create_index([("user_id", 1), ("product_id", 1), ("timestamp", -1)])
    logging.info("Database indexes created.")

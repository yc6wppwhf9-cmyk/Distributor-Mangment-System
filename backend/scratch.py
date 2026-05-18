import asyncio
from motor.motor_asyncio import AsyncIOMotorClient

async def run():
    client = AsyncIOMotorClient('mongodb://localhost:27017')
    db = client['priority_bags']
    docs = await db.products.find({'name': {'$regex': 'drift', '$options': 'i'}}).to_list(100)
    print("Found DRIFT products:")
    for d in docs:
        print(f" - {d['name']}")

asyncio.run(run())

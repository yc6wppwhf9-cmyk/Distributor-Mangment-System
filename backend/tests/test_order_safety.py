"""Regression checks for order, stock, permission and password safety.

Needs a throwaway local MongoDB (never point this at production):
    mongod --dbpath /tmp/mdb --port 27017
    TEST_MONGO_URL=mongodb://127.0.0.1:27017 python backend/tests/test_order_safety.py
"""
import os, sys, asyncio, uuid
os.environ.setdefault("SECRET_KEY", "test-secret-key-123456789012345678901234")
from cryptography.fernet import Fernet
os.environ.setdefault("FERNET_KEY", Fernet.generate_key().decode())
os.environ.pop("RESEND_API_KEY", None)
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

import motor.motor_asyncio
_Real = motor.motor_asyncio.AsyncIOMotorClient
class C(_Real):
    def __init__(self, *a, **k):
        k.pop("tls", None); super().__init__(os.environ.get("TEST_MONGO_URL", "mongodb://127.0.0.1:27017"), **k)
motor.motor_asyncio.AsyncIOMotorClient = C
os.environ["DB_NAME"] = "audit_test_" + uuid.uuid4().hex[:6]  # throwaway database, dropped at the end

from backend.main import app
from backend.database import db, create_indexes
from backend.routers import orders as orders_mod
from backend.dependencies import get_password_hash
from backend.routers.auth import create_access_token
import httpx

async def noop(*a, **k): return None
orders_mod.send_order_email = noop
orders_mod.send_order_whatsapp_with_pdf = noop
orders_mod.interakt_service.send_warehouse_alert = lambda **k: None

results = []
def check(name, cond, extra=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))

async def mkuser(role, **kw):
    u = {"id": str(uuid.uuid4()), "email": f"{role}{uuid.uuid4().hex[:6]}@x.com", "name": f"{role}-{uuid.uuid4().hex[:4]}",
         "role": role, "hashed_password": get_password_hash("Passw0rd!x"), "is_first_login": False,
         "created_at": "2026-01-01T00:00:00+00:00", **kw}
    await db.users.insert_one(dict(u))
    return u

def hdr(u): return {"Authorization": f"Bearer {create_access_token({'sub': u['id'], 'email': u['email']})}"}

async def mkproduct(price=100, colors=None, stock=None):
    pid = str(uuid.uuid4())
    colors = colors or []
    st = stock if stock is not None else sum(c["stock"] for c in colors)
    await db.products.insert_one({"id": pid, "name": f"Bag {pid[:4]}", "price": price, "mrp": 300, "stock": st,
        "colors": colors, "category": "Luggage", "moq": 1, "images": [], "created_at": "2026-01-01T00:00:00+00:00"})
    return pid

async def prod(pid): return await db.products.find_one({"id": pid})

def body(items, req=None, total=1):
    b = {"items": items, "total_amount": total, "shipping_address": {"phone": "9999999999"}}
    if req: b["request_id"] = req
    return b

async def main():
    await create_indexes()
    t = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=t, base_url="http://t") as c:
        sa = await mkuser("super_admin"); ad = await mkuser("admin")
        sp = await mkuser("sales"); sp2 = await mkuser("sales")
        d1 = await mkuser("distributor", salesperson_id=sp["id"]); d2 = await mkuser("distributor")

        # ---- #3 server-side price
        pid = await mkproduct(price=425, colors=[{"name": "BLACK", "sku": "INV1", "stock": 50}])
        r = await c.post("/orders", json=body([{"product_id": pid, "quantity": 10, "color": "BLACK", "price": 1}], total=10), headers=hdr(d1))
        check("order placed", r.status_code == 200, r.text)
        o1 = r.json()
        check("#3 total uses current price (4250, not 10)", o1.get("total_amount") == 4250, o1.get("total_amount"))
        check("#3 line price is server price", all(i["price"] == 425 for i in o1["items"]))

        # ---- #5 colour allocation 59 black / 1 blue, order 60
        pid2 = await mkproduct(colors=[{"name": "BLACK", "sku": "B", "stock": 59}, {"name": "BLUE", "sku": "U", "stock": 1}])
        r = await c.post("/orders", json=body([{"product_id": pid2, "quantity": 60}]), headers=hdr(d1))
        check("#5 order of 60 accepted", r.status_code == 200, r.text)
        p = await prod(pid2)
        cs = {x["name"]: x["stock"] for x in p["colors"]}
        check("#5 no negative colour", min(cs.values()) >= 0 and p["stock"] == 0, cs)
        # even split still used when stock allows
        pid3 = await mkproduct(colors=[{"name": "A", "sku": "A", "stock": 10}, {"name": "B", "sku": "Bb", "stock": 10}, {"name": "C", "sku": "Cc", "stock": 10}])
        r = await c.post("/orders", json=body([{"product_id": pid3, "quantity": 7}]), headers=hdr(d1))
        cs = {x["name"]: x["stock"] for x in (await prod(pid3))["colors"]}
        check("#5 balanced split 3/2/2 kept", cs == {"A": 7, "B": 8, "C": 8}, cs)
        # colours short even though product stock says enough -> rejected, nothing taken
        pid4 = await mkproduct(colors=[{"name": "A", "sku": "A4", "stock": 5}], stock=50)
        r = await c.post("/orders", json=body([{"product_id": pid4, "quantity": 20}]), headers=hdr(d1))
        check("#5 rejected when colours lack stock", r.status_code == 400, r.status_code)

        # ---- #6 failure after first deduction rolls back
        pa = await mkproduct(colors=[{"name": "RED", "sku": "R", "stock": 30}])
        pb = await mkproduct(colors=[{"name": "RED", "sku": "R2", "stock": 30}])
        orig = orders_mod.next_order_number
        async def boom(): raise RuntimeError("db down")
        orders_mod.next_order_number = boom
        n_before = await db.orders.count_documents({})
        r = await c.post("/orders", json=body([{"product_id": pa, "quantity": 10}, {"product_id": pb, "quantity": 10}]), headers=hdr(d1))
        orders_mod.next_order_number = orig
        a, b2 = await prod(pa), await prod(pb)
        check("#6 failed order returns 500", r.status_code == 500, r.status_code)
        check("#6 no order created", await db.orders.count_documents({}) == n_before)
        check("#6 stock fully restored", a["stock"] == 30 and a["colors"][0]["stock"] == 30 and b2["stock"] == 30 and b2["colors"][0]["stock"] == 30,
              (a["stock"], b2["stock"]))

        # ---- #7 unique order numbers under concurrency + idempotent resubmit
        pc = await mkproduct(colors=[{"name": "X", "sku": "X", "stock": 1000}])
        rs = await asyncio.gather(*[c.post("/orders", json=body([{"product_id": pc, "quantity": 1}]), headers=hdr(d1)) for _ in range(8)])
        nums = [x.json()["order_number"] for x in rs if x.status_code == 200]
        check("#7 8 concurrent orders, 8 distinct numbers", len(nums) == 8 and len(set(nums)) == 8, nums)
        rq = str(uuid.uuid4())
        r1 = await c.post("/orders", json=body([{"product_id": pc, "quantity": 2}], req=rq), headers=hdr(d1))
        r2 = await c.post("/orders", json=body([{"product_id": pc, "quantity": 2}], req=rq), headers=hdr(d1))
        check("#7 resubmitted checkout returns same order", r1.json()["id"] == r2.json()["id"])
        check("#7 stock taken once for resubmission", (await prod(pc))["stock"] == 1000 - 8 - 2, (await prod(pc))["stock"])

        # ---- #1 cancellation ownership
        pd_ = await mkproduct(colors=[{"name": "G", "sku": "G", "stock": 100}])
        r = await c.post("/orders", json=body([{"product_id": pd_, "quantity": 10}]), headers=hdr(d1)); oid = r.json()["id"]
        r = await c.put(f"/orders/{oid}/cancel", headers=hdr(d2))
        check("#1 other distributor cannot cancel (403)", r.status_code == 403, r.status_code)
        o = await db.orders.find_one({"id": oid})
        check("#1 denied cancel leaves order & stock", o["status"] == "processing" and (await prod(pd_))["stock"] == 90)
        r = await c.put(f"/orders/{oid}/cancel", headers=hdr(sp2))
        check("#1 unassigned salesperson cannot cancel", r.status_code == 403, r.status_code)

        # ---- #8 concurrent cancels restore once
        rs = await asyncio.gather(*[c.put(f"/orders/{oid}/cancel", headers=hdr(d1)) for _ in range(5)])
        check("#8 owner cancel ok", all(x.status_code == 200 for x in rs), [x.status_code for x in rs])
        p = await prod(pd_)
        check("#8 stock restored exactly once", p["stock"] == 100 and p["colors"][0]["stock"] == 100, p["stock"])
        # admin status-route cancel twice
        r = await c.post("/orders", json=body([{"product_id": pd_, "quantity": 10}]), headers=hdr(d1)); oid2 = r.json()["id"]
        rs = await asyncio.gather(*[c.put(f"/orders/{oid2}/status", params={"status": "cancelled"}, headers=hdr(ad)) for _ in range(3)])
        check("#8 admin double cancel restores once", (await prod(pd_))["stock"] == 100, (await prod(pd_))["stock"])
        # assigned salesperson can cancel
        r = await c.post("/orders", json=body([{"product_id": pd_, "quantity": 5}]), headers=hdr(d1)); oid3 = r.json()["id"]
        r = await c.put(f"/orders/{oid3}/cancel", headers=hdr(sp))
        check("#1 assigned salesperson can cancel", r.status_code == 200, r.text)

        # ---- #2 role assignment
        def reg(role): return {"email": f"n{uuid.uuid4().hex[:6]}@x.com", "name": f"n{uuid.uuid4().hex[:6]}", "password": "Strong@Pass123", "role": role}
        for role, who, exp in [("super_admin", ad, 403), ("super_admin", sa, 403), ("admin", ad, 403), ("sales", ad, 403),
                               ("hacker", ad, 403), ("hacker", sa, 403), ("distributor", ad, 200), ("admin", sa, 200), ("sales", sa, 200)]:
            r = await c.post("/auth/register", json=reg(role), headers=hdr(who))
            check(f"#2 {who['role']} creating {role} -> {exp}", r.status_code == exp, f"{r.status_code} {r.text[:120]}")

        # ---- admin cannot edit super admin's password
        r = await c.put(f"/distributor-update/{sa['id']}", json={"password": "Hijack@12345"}, headers=hdr(ad))
        check("admin cannot change super admin password", r.status_code == 403, r.status_code)
        r = await c.put(f"/distributor-update/{d1['id']}", json={"city": "Patna"}, headers=hdr(ad))
        check("admin can still edit distributor", r.status_code == 200, r.text)

        # ---- #4 passwords
        await db.users.update_one({"id": d2["id"]}, {"$set": {"encrypted_password": "abc", "password_text": "Passw0rd!x"}})
        from backend.database import scrub_recoverable_passwords
        await scrub_recoverable_passwords()
        u = await db.users.find_one({"id": d2["id"]})
        check("#4 old recoverable password removed", "encrypted_password" not in u and "password_text" not in u)
        r = await c.post("/auth/login", json={"name": d2["name"], "password": "Passw0rd!x"})
        check("#4 existing account still logs in", r.status_code == 200, r.text[:150])
        r = await c.get("/admin/users", params={"role": "distributor"}, headers=hdr(ad))
        check("#4 admin list has no passwords", r.status_code == 200 and all(not x.get("password_text") for x in r.json()))
        newu = await db.users.find_one({"role": "admin", "id": {"$nin": [ad["id"]]}})
        check("#4 new accounts store hash only", newu and "encrypted_password" not in newu and newu.get("hashed_password"))

        # ---- cart shows current price
        await db.carts.delete_many({})
        await db.carts.insert_one({"id": "c1", "user_id": d1["id"], "items": [{"product_id": pid, "quantity": 10, "color": "BLACK", "price": 1}],
                                   "updated_at": "2026-01-01T00:00:00+00:00"})
        r = await c.get("/cart", headers=hdr(d1))
        check("cart returns current price", r.json()["items"][0]["price"] == 425, r.text[:200])

    # ---- #9 stock import guard
    from backend.routers.admin import process_stock_dataframe
    import pandas as pd
    await db.products.delete_many({})
    ids = []
    for i in range(30):
        ids.append(await mkproduct(colors=[{"name": "BLACK", "sku": f"INV9{i:03d}", "stock": 10}]))
    names = [ (await prod(x))["name"] for x in ids ]
    partial = pd.DataFrame({"Item Code": [f"INV9{i:03d}" for i in range(5)], "Item Name": names[:5], "Qty": [7]*5})
    r = await process_stock_dataframe(partial)
    in_stock = await db.products.count_documents({"stock": {"$gt": 0}})
    check("#9 partial sheet: nothing zeroed, flagged", r.get("needs_confirmation") and in_stock == 30, (r.get("message"), in_stock))
    r = await process_stock_dataframe(partial, allow_mass_zero=True)
    in_stock = await db.products.count_documents({"stock": {"$gt": 0}})
    check("#9 confirmed: missing products zeroed", in_stock == 5, in_stock)
    # normal day: full file where 2 products sold out -> zeroed without asking
    await db.products.delete_many({})
    ids = [await mkproduct(colors=[{"name": "BLACK", "sku": f"INV9{i:03d}", "stock": 10}]) for i in range(30)]
    names = [(await prod(x))["name"] for x in ids]
    full = pd.DataFrame({"Item Code": [f"INV9{i:03d}" for i in range(28)], "Item Name": names[:28], "Qty": [9]*28})
    r = await process_stock_dataframe(full)
    in_stock = await db.products.count_documents({"stock": {"$gt": 0}})
    check("#9 full daily file: 2 sold-out zeroed normally", not r.get("needs_confirmation") and in_stock == 28, (r.get("message"), in_stock))

    await db.client.drop_database(db.name)
    print(f"\n{sum(ok for _, ok in results)}/{len(results)} passed")
    if not all(ok for _, ok in results):
        sys.exit(1)

asyncio.run(main())

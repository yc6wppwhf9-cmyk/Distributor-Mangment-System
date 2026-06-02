from collections import defaultdict
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends

from ..database import db
from ..models import User
from ..dependencies import get_management_user

router = APIRouter()


@router.get("/management/dashboard")
async def management_dashboard(current_user: User = Depends(get_management_user)):
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    orders = await db.orders.find({}, {"_id": 0, "total_amount": 1, "status": 1, "created_at": 1, "user_id": 1}).to_list(5000)

    month_orders = [o for o in orders if o.get("created_at") and (
        datetime.fromisoformat(o["created_at"].replace("Z", "+00:00")) if isinstance(o["created_at"], str)
        else o["created_at"].replace(tzinfo=timezone.utc)
    ) >= month_start]

    active_distributor_ids = {o["user_id"] for o in month_orders}
    total_gmv = sum(o["total_amount"] for o in month_orders if o["status"] in ["confirmed", "shipped"])
    avg_order_value = total_gmv / len(month_orders) if month_orders else 0

    processing_approvals = await db.price_approvals.count_documents({"status": "processing"})

    status_counts = {}
    for o in orders:
        status_counts[o["status"]] = status_counts.get(o["status"], 0) + 1

    return {
        "total_gmv_month": round(total_gmv, 2),
        "active_distributors_month": len(active_distributor_ids),
        "avg_order_value": round(avg_order_value, 2),
        "processing_approvals": processing_approvals,
        "order_status_counts": status_counts,
    }


@router.get("/management/salesperson-performance")
async def salesperson_performance(current_user: User = Depends(get_management_user)):
    orders = await db.orders.find(
        {"status": {"$in": ["confirmed", "shipped"]}},
        {"_id": 0, "confirmed_by": 1, "total_amount": 1, "created_at": 1}
    ).to_list(5000)

    sales_users = await db.users.find({"role": "sales"}, {"_id": 0, "id": 1, "name": 1, "zone": 1}).to_list(100)
    name_map = {u["id"]: u["name"] for u in sales_users}
    zone_map = {u["id"]: u.get("zone", "") for u in sales_users}

    perf = {}
    for o in orders:
        sp = o.get("confirmed_by") or "Unassigned"
        display = name_map.get(sp, sp)
        if display not in perf:
            perf[display] = {"name": display, "zone": zone_map.get(sp, ""), "orders": 0, "gmv": 0}
        perf[display]["orders"] += 1
        perf[display]["gmv"] += o["total_amount"]

    result = sorted(perf.values(), key=lambda x: x["gmv"], reverse=True)
    for r in result:
        r["gmv"] = round(r["gmv"], 2)
    return result


@router.get("/management/order-trend")
async def order_trend(current_user: User = Depends(get_management_user)):
    now = datetime.now(timezone.utc)
    thirty_days_ago = now - timedelta(days=30)
    orders = await db.orders.find(
        {},
        {"_id": 0, "created_at": 1, "total_amount": 1}
    ).to_list(5000)

    # Filter in Python to handle both datetime and ISO-string stored values
    def _ts(v):
        if isinstance(v, str):
            return datetime.fromisoformat(v.replace("Z", "+00:00"))
        return v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v

    orders = [o for o in orders if o.get("created_at") and _ts(o["created_at"]) >= thirty_days_ago]

    daily = defaultdict(lambda: {"orders": 0, "gmv": 0})
    for o in orders:
        try:
            dt = datetime.fromisoformat(o["created_at"].replace("Z", "+00:00")) if isinstance(o["created_at"], str) else o["created_at"]
            day = dt.strftime("%d %b")
            daily[day]["orders"] += 1
            daily[day]["gmv"] += o["total_amount"]
        except Exception:
            continue

    sorted_days = sorted(daily.items(), key=lambda x: datetime.strptime(x[0], "%d %b"))
    return [{"date": k, "orders": v["orders"], "gmv": round(v["gmv"], 2)} for k, v in sorted_days]


@router.get("/management/top-products")
async def top_products(current_user: User = Depends(get_management_user)):
    orders = await db.orders.find(
        {"status": {"$in": ["confirmed", "shipped"]}},
        {"_id": 0, "items": 1}
    ).to_list(5000)

    product_sales = defaultdict(lambda: {"units": 0, "revenue": 0})
    for order in orders:
        for item in (order.get("items") or []):
            name = item.get("product_name") or "Unknown"
            product_sales[name]["units"] += item.get("quantity", 0)
            product_sales[name]["revenue"] += item.get("price", 0) * item.get("quantity", 0)

    top = sorted(product_sales.items(), key=lambda x: x[1]["units"], reverse=True)[:10]
    return [{"name": k, "units": v["units"], "revenue": round(v["revenue"], 2)} for k, v in top]


@router.get("/management/top-distributors")
async def top_distributors(current_user: User = Depends(get_management_user)):
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    all_orders = await db.orders.find(
        {"status": {"$in": ["confirmed", "shipped"]}},
        {"_id": 0, "user_name": 1, "total_amount": 1, "created_at": 1}
    ).to_list(5000)

    def _ts(v):
        if isinstance(v, str):
            return datetime.fromisoformat(v.replace("Z", "+00:00"))
        return v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v

    orders = [o for o in all_orders if o.get("created_at") and _ts(o["created_at"]) >= month_start]

    dist_map = defaultdict(lambda: {"orders": 0, "gmv": 0})
    for o in orders:
        name = o.get("user_name", "Unknown")
        dist_map[name]["orders"] += 1
        dist_map[name]["gmv"] += o["total_amount"]

    top = sorted(dist_map.items(), key=lambda x: x[1]["gmv"], reverse=True)[:10]
    return [{"name": k, "orders": v["orders"], "gmv": round(v["gmv"], 2)} for k, v in top]

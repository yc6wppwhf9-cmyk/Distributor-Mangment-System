import io
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional

import pandas as pd

from fastapi import APIRouter, Depends, Body
from fastapi.responses import StreamingResponse

from ..database import db
from ..models import User
from ..dependencies import get_current_user, get_admin_user

router = APIRouter()

# A user counts as "online" if the portal heard from them within this window.
# The frontend sends a heartbeat every minute while the tab is open.
ONLINE_WINDOW_MINUTES = 3
# Repeat views of the same product by the same user inside this window count once.
VIEW_DEDUPE_MINUTES = 15

def _to_utc(value):
    """Order timestamps are usually ISO strings, occasionally BSON dates."""
    if not value:
        return None
    try:
        dt = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _resolve_range(days: int, start: Optional[str], end: Optional[str]):
    now = datetime.now(timezone.utc)
    if start:
        range_start = datetime.fromisoformat(start).replace(tzinfo=timezone.utc)
    else:
        range_start = (now - timedelta(days=max(days, 1) - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    if end:
        range_end = datetime.fromisoformat(end).replace(tzinfo=timezone.utc) + timedelta(days=1) - timedelta(microseconds=1)
    else:
        range_end = now
    return range_start, min(range_end, now)


# ---------------------------------------------------------------------------
# Tracking (any logged-in user)
# ---------------------------------------------------------------------------

@router.post("/activity/heartbeat")
async def heartbeat(payload: dict = Body(default={}), current_user: User = Depends(get_current_user)):
    """get_current_user already stamps last_active; also remember which page the user is on."""
    page = str(payload.get("path") or "")[:200]
    await db.users.update_one({"id": current_user.id}, {"$set": {"current_page": page}})
    return {"ok": True}


@router.post("/activity/product-view")
async def record_product_view(payload: dict = Body(...), current_user: User = Depends(get_current_user)):
    product_id = str(payload.get("product_id") or "")[:100]
    if not product_id:
        return {"recorded": False}

    now = datetime.now(timezone.utc)
    recent = await db.product_views.find_one({
        "user_id": current_user.id,
        "product_id": product_id,
        "timestamp": {"$gte": now - timedelta(minutes=VIEW_DEDUPE_MINUTES)},
    })
    if recent:
        return {"recorded": False}

    product = await db.products.find_one({"id": product_id}, {"_id": 0, "name": 1, "category": 1})
    if not product:
        return {"recorded": False}

    await db.product_views.insert_one({
        "id": str(uuid.uuid4()),
        "product_id": product_id,
        "product_name": product.get("name"),
        "category": product.get("category"),
        "user_id": current_user.id,
        "user_name": current_user.name,
        "user_role": current_user.role,
        "timestamp": now,
    })
    return {"recorded": True}


# ---------------------------------------------------------------------------
# Admin report
# ---------------------------------------------------------------------------

PAGE_LABELS = {
    "/": "Home", "/cart": "Cart", "/checkout": "Checkout", "/dashboard": "My orders",
    "/admin": "Admin dashboard", "/admin/reports": "Reports", "/admin/analytics": "Stock & sales",
    "/warehouse": "Warehouse", "/sales": "Sales dashboard", "/management": "Management",
}


def _page_label(path: str) -> str:
    if path.startswith("/category/"):
        return f"Browsing: {path.split('/category/')[1].replace('-', ' ').title()}"
    if path.startswith("/order-confirmation/"):
        return "Placed an order"
    return PAGE_LABELS.get(path, path)


async def _online_users(now: datetime):
    cutoff = (now - timedelta(minutes=ONLINE_WINDOW_MINUTES)).isoformat()
    online = await db.users.find(
        {"last_active": {"$gte": cutoff}},
        {"_id": 0, "id": 1, "name": 1, "email": 1, "role": 1, "city": 1, "last_active": 1, "current_page": 1},
    ).sort("last_active", -1).to_list(500)

    def product_id(path):
        return path.split("/product/")[1].split("?")[0] if path.startswith("/product/") else None

    ids = [pid for u in online if (pid := product_id(u.get("current_page") or ""))]
    names = {}
    if ids:
        async for p in db.products.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "name": 1}):
            names[p["id"]] = p.get("name")
    for u in online:
        pid = product_id(u.get("current_page") or "")
        if pid:
            u["current_page"] = f"Viewing: {names.get(pid, 'a product')}"
        else:
            u["current_page"] = _page_label(u.get("current_page") or "")
    return online


async def _build_report(days: int, start: Optional[str], end: Optional[str]):
    now = datetime.now(timezone.utc)
    range_start, range_end = _resolve_range(days, start, end)
    period = range_end - range_start
    prev_start = range_start - period
    rs_iso, re_iso = range_start.isoformat(), range_end.isoformat()

    users = await db.users.find({}, {
        "_id": 0, "id": 1, "name": 1, "email": 1, "role": 1, "city": 1, "zone": 1,
        "salesperson_name": 1, "last_active": 1, "last_login": 1, "current_page": 1, "created_at": 1,
    }).to_list(20000)
    user_map = {u["id"]: u for u in users if u.get("id")}

    def iso(v):
        return v.isoformat() if isinstance(v, datetime) else (v or "")

    # --- Online now / active user counts (last_active is an ISO string) ---
    online_users = await _online_users(now)

    def active_since(delta):
        cutoff = (now - delta).isoformat()
        return sum(1 for u in users if iso(u.get("last_active")) >= cutoff)

    role_counts = {}
    for u in users:
        role_counts[u.get("role") or "unknown"] = role_counts.get(u.get("role") or "unknown", 0) + 1

    # --- Logins in period (audit_logs.timestamp is an ISO string) ---
    logins = await db.audit_logs.find(
        {"action": "user_login", "timestamp": {"$gte": rs_iso, "$lte": re_iso}},
        {"_id": 0, "target_id": 1, "timestamp": 1},
    ).to_list(200000)

    # --- Product views in period ---
    views = await db.product_views.find(
        {"timestamp": {"$gte": range_start, "$lte": range_end}},
        {"_id": 0, "product_id": 1, "product_name": 1, "category": 1, "user_id": 1, "timestamp": 1},
    ).to_list(500000)

    # --- Orders in current and previous period ---
    # Match created_at stored either as an ISO string or as a date, then parse precisely.
    order_docs = await db.orders.find(
        {"$or": [{"created_at": {"$gte": prev_start.date().isoformat()}},
                 {"created_at": {"$gte": prev_start - timedelta(days=1)}}]},
        {"_id": 0, "user_id": 1, "user_name": 1, "status": 1, "total_amount": 1,
         "items": 1, "created_at": 1, "shipped_at": 1},
    ).to_list(100000)
    orders = []
    for o in order_docs:
        o["_d"] = _to_utc(o.get("created_at"))
        if o["_d"] and prev_start <= o["_d"] <= range_end:
            orders.append(o)
    cur_orders = [o for o in orders if o["_d"] >= range_start]
    prev_orders = [o for o in orders if o["_d"] < range_start]

    def is_live(o):
        return o.get("status") not in ("cancelled", "rejected")

    # --- Daily trend ---
    trend = {}
    d = range_start.date()
    while d <= range_end.date():
        trend[d.isoformat()] = {"date": d.isoformat(), "logins": 0, "active_users": set(), "views": 0, "orders": 0, "revenue": 0.0}
        d += timedelta(days=1)
    for l in logins:
        day = trend.get(l["timestamp"][:10])
        if day:
            day["logins"] += 1
            day["active_users"].add(l.get("target_id"))
    for v in views:
        day = trend.get(v["timestamp"].date().isoformat())
        if day:
            day["views"] += 1
            day["active_users"].add(v.get("user_id"))
    for o in cur_orders:
        day = trend.get(o["_d"].date().isoformat())
        if day:
            day["orders"] += 1
            day["active_users"].add(o.get("user_id"))
            if is_live(o):
                day["revenue"] += o.get("total_amount") or 0
    daily = [{**t, "active_users": len(t["active_users"]), "revenue": round(t["revenue"])} for t in trend.values()]

    # --- Most active users ---
    per_user = {}

    def bucket(uid):
        if uid not in per_user:
            u = user_map.get(uid, {})
            per_user[uid] = {"id": uid, "name": u.get("name", "Unknown"), "role": u.get("role"),
                             "city": u.get("city"), "logins": 0, "product_views": 0,
                             "orders": 0, "revenue": 0.0, "last_active": iso(u.get("last_active"))}
        return per_user[uid]

    for l in logins:
        if l.get("target_id"):
            bucket(l["target_id"])["logins"] += 1
    for v in views:
        if v.get("user_id"):
            bucket(v["user_id"])["product_views"] += 1
    for o in cur_orders:
        if o.get("user_id"):
            b = bucket(o["user_id"])
            b["orders"] += 1
            if is_live(o):
                b["revenue"] += o.get("total_amount") or 0
    for b in per_user.values():
        b["revenue"] = round(b["revenue"])
        b["activity_score"] = b["logins"] * 2 + b["product_views"] + b["orders"] * 10
    most_active = sorted(per_user.values(), key=lambda b: b["activity_score"], reverse=True)[:25]

    # --- Most viewed products, with how often they were then ordered ---
    per_product = {}
    for v in views:
        p = per_product.setdefault(v["product_id"], {
            "product_id": v["product_id"], "name": v.get("product_name") or "Unknown",
            "category": v.get("category"), "views": 0, "viewers": set(),
            "units_ordered": 0, "order_count": 0, "buyers": set(),
        })
        p["views"] += 1
        p["viewers"].add(v.get("user_id"))
    ordered_units = {}
    for o in cur_orders:
        if not is_live(o):
            continue
        for it in o.get("items") or []:
            pid = it.get("product_id")
            stat = ordered_units.setdefault(pid, {"units": 0, "orders": 0, "buyers": set(), "revenue": 0.0, "name": it.get("product_name")})
            stat["units"] += it.get("quantity") or 0
            stat["orders"] += 1
            stat["buyers"].add(o.get("user_id"))
            stat["revenue"] += (it.get("quantity") or 0) * (it.get("price") or 0)
    for pid, p in per_product.items():
        s = ordered_units.get(pid)
        if s:
            p["units_ordered"], p["order_count"] = s["units"], s["orders"]
            p["buyers"] = s["buyers"]
    most_viewed = []
    for p in sorted(per_product.values(), key=lambda p: p["views"], reverse=True)[:25]:
        viewers = len(p["viewers"])
        buyers = len(p["buyers"] & p["viewers"])
        most_viewed.append({
            "product_id": p["product_id"], "name": p["name"], "category": p["category"],
            "views": p["views"], "unique_viewers": viewers, "units_ordered": p["units_ordered"],
            "order_count": p["order_count"],
            "conversion_rate": round(buyers / viewers * 100, 1) if viewers else 0,
        })

    # Best sellers by units (product names come from the order lines, falling back to the catalogue)
    top_sold = sorted(ordered_units.items(), key=lambda kv: kv[1]["units"], reverse=True)[:15]
    missing = [pid for pid, s in top_sold if not s.get("name")]
    names = {}
    if missing:
        async for p in db.products.find({"id": {"$in": missing}}, {"_id": 0, "id": 1, "name": 1}):
            names[p["id"]] = p.get("name")
    best_sellers = [{
        "product_id": pid, "name": s.get("name") or names.get(pid, "Unknown"),
        "units": s["units"], "orders": s["orders"], "revenue": round(s["revenue"]),
        "views": per_product.get(pid, {}).get("views", 0),
    } for pid, s in top_sold]

    # --- Sales performance ---
    def summarise(lst):
        live = [o for o in lst if is_live(o)]
        revenue = sum(o.get("total_amount") or 0 for o in live)
        return {"orders": len(lst), "revenue": round(revenue),
                "aov": round(revenue / len(live)) if live else 0,
                "buyers": len({o.get("user_id") for o in live}),
                "cancelled": len(lst) - len(live)}

    cur, prev = summarise(cur_orders), summarise(prev_orders)

    def growth(a, b):
        return round((a - b) / b * 100, 1) if b else None

    status_breakdown = {}
    for o in cur_orders:
        status_breakdown[o.get("status") or "unknown"] = status_breakdown.get(o.get("status") or "unknown", 0) + 1

    ship_hours = []
    for o in cur_orders:
        sd = _to_utc(o.get("shipped_at"))
        if sd and sd >= o["_d"]:
            ship_hours.append((sd - o["_d"]).total_seconds() / 3600)

    distributors = [u for u in users if u.get("role") == "distributor"]
    unique_viewers = {v.get("user_id") for v in views}
    unique_loggers = {l.get("target_id") for l in logins}
    active_ids = unique_viewers | unique_loggers | {o.get("user_id") for o in cur_orders}
    dist_ids = {u["id"] for u in distributors}
    active_dist = len(active_ids & dist_ids)

    # --- Sales-team performance (orders of the distributors each salesperson manages) ---
    team = {}
    for o in cur_orders:
        if not is_live(o):
            continue
        sp = (user_map.get(o.get("user_id"), {}).get("salesperson_name")) or "Unassigned"
        t = team.setdefault(sp, {"salesperson": sp, "orders": 0, "revenue": 0.0, "distributors": set()})
        t["orders"] += 1
        t["revenue"] += o.get("total_amount") or 0
        t["distributors"].add(o.get("user_id"))
    sales_team = sorted(
        [{**t, "revenue": round(t["revenue"]), "distributors": len(t["distributors"])} for t in team.values()],
        key=lambda t: t["revenue"], reverse=True,
    )

    # --- Inactive distributors (no activity in 30 days, or never logged in) ---
    inactive_cutoff = (now - timedelta(days=30)).isoformat()
    inactive = sorted(
        [u for u in distributors if iso(u.get("last_active")) < inactive_cutoff],
        key=lambda u: iso(u.get("last_active")),
    )
    inactive_distributors = [{
        "id": u["id"], "name": u.get("name"), "email": u.get("email"), "city": u.get("city"),
        "salesperson": u.get("salesperson_name"),
        "last_active": iso(u.get("last_active")) or None, "last_login": iso(u.get("last_login")) or None,
    } for u in inactive]

    return {
        "generated_at": now.isoformat(),
        "range": {"start": rs_iso, "end": re_iso},
        "online_window_minutes": ONLINE_WINDOW_MINUTES,
        "online_users": online_users,
        "user_summary": {
            "total_users": len(users),
            "by_role": role_counts,
            "online_now": len(online_users),
            "active_24h": active_since(timedelta(hours=24)),
            "active_7d": active_since(timedelta(days=7)),
            "active_30d": active_since(timedelta(days=30)),
            "logins_in_period": len(logins),
            "unique_logins_in_period": len(unique_loggers),
            "product_views_in_period": len(views),
            "total_distributors": len(distributors),
            "active_distributors_in_period": active_dist,
            "distributor_engagement_rate": round(active_dist / len(distributors) * 100, 1) if distributors else 0,
            "never_logged_in": sum(1 for u in distributors if not u.get("last_login") and not u.get("last_active")),
        },
        "performance": {
            **cur,
            "previous": prev,
            "revenue_growth": growth(cur["revenue"], prev["revenue"]),
            "orders_growth": growth(cur["orders"], prev["orders"]),
            "cancellation_rate": round(cur["cancelled"] / cur["orders"] * 100, 1) if cur["orders"] else 0,
            "avg_hours_to_ship": round(sum(ship_hours) / len(ship_hours), 1) if ship_hours else None,
            "view_to_order_rate": round(len(unique_viewers & {o.get("user_id") for o in cur_orders if is_live(o)}) / len(unique_viewers) * 100, 1) if unique_viewers else 0,
            "status_breakdown": status_breakdown,
        },
        "daily": daily,
        "most_active_users": most_active,
        "most_viewed_products": most_viewed,
        "best_sellers": best_sellers,
        "sales_team": sales_team,
        "inactive_distributors": inactive_distributors,
    }


@router.get("/admin/reports/activity")
async def activity_report(
    days: int = 30,
    start: Optional[str] = None,
    end: Optional[str] = None,
    current_user: User = Depends(get_admin_user),
):
    return await _build_report(days, start, end)


@router.get("/admin/reports/online")
async def online_users(current_user: User = Depends(get_admin_user)):
    """Lightweight endpoint the reports page polls to keep the 'online now' list live."""
    return await _online_users(datetime.now(timezone.utc))


@router.get("/admin/reports/activity/excel")
async def activity_report_excel(
    days: int = 30,
    start: Optional[str] = None,
    end: Optional[str] = None,
    current_user: User = Depends(get_admin_user),
):
    r = await _build_report(days, start, end)
    s, p = r["user_summary"], r["performance"]
    summary = [
        ("Period", f"{r['range']['start'][:10]} to {r['range']['end'][:10]}"),
        ("Total users", s["total_users"]),
        ("Online now", s["online_now"]),
        ("Active last 24h", s["active_24h"]),
        ("Active last 7 days", s["active_7d"]),
        ("Active last 30 days", s["active_30d"]),
        ("Logins in period", s["logins_in_period"]),
        ("Product views in period", s["product_views_in_period"]),
        ("Distributor engagement %", s["distributor_engagement_rate"]),
        ("Distributors never logged in", s["never_logged_in"]),
        ("Orders", p["orders"]),
        ("Revenue", p["revenue"]),
        ("Average order value", p["aov"]),
        ("Revenue growth % vs previous period", p["revenue_growth"]),
        ("Cancellation rate %", p["cancellation_rate"]),
        ("Average hours to ship", p["avg_hours_to_ship"]),
        ("Viewer-to-buyer rate %", p["view_to_order_rate"]),
    ]
    sheets = {
        "Summary": pd.DataFrame(summary, columns=["Metric", "Value"]),
        "Daily Trend": pd.DataFrame(r["daily"]),
        "Most Active Users": pd.DataFrame(r["most_active_users"]).drop(columns=["id"], errors="ignore"),
        "Most Viewed Products": pd.DataFrame(r["most_viewed_products"]).drop(columns=["product_id"], errors="ignore"),
        "Best Sellers": pd.DataFrame(r["best_sellers"]).drop(columns=["product_id"], errors="ignore"),
        "Sales Team": pd.DataFrame(r["sales_team"]),
        "Inactive Distributors": pd.DataFrame(r["inactive_distributors"]).drop(columns=["id"], errors="ignore"),
        "Online Now": pd.DataFrame(r["online_users"]).drop(columns=["id"], errors="ignore"),
    }
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        for name, df in sheets.items():
            (df if not df.empty else pd.DataFrame({"Info": ["No data for this period"]})).to_excel(writer, index=False, sheet_name=name)
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=priority_bags_activity_report.xlsx"},
    )

import os
import io
import uuid
import logging
import math
import re
from datetime import datetime, timezone, timedelta
from typing import List, Optional

import pandas as pd
import pymongo

from fastapi import APIRouter, HTTPException, Depends, Body, File, UploadFile

from ..database import db
from ..models import User
from ..dependencies import get_current_user, get_admin_user, get_super_admin_user
from ..config import COLOR_CODE_MAP, COLOR_MAP, COMMON_COLORS, get_color_hex
from ..dependencies import pwd_context

router = APIRouter()


@router.get("/stats")
async def get_stats(current_user: User = Depends(get_current_user)):
    if current_user.role in ["admin", "super_admin", "warehouse"]:
        total_orders = await db.orders.count_documents({})
        total_products = await db.products.count_documents({})
        total_distributors = await db.users.count_documents({"role": "distributor"})
        processing_orders = await db.orders.count_documents({"status": "processing"})
        confirmed_orders = await db.orders.count_documents({"status": "confirmed"})
        shipped_orders = await db.orders.count_documents({"status": "shipped"})
        cancelled_orders = await db.orders.count_documents({"status": "cancelled"})

        # Calculate total revenue (Confirmed, Shipped) using Aggregation
        pipeline = [
            {"$match": {"status": {"$in": ["confirmed", "shipped"]}}},
            {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}}
        ]
        revenue_result = await db.orders.aggregate(pipeline).to_list(1)
        total_revenue = revenue_result[0]['total'] if revenue_result else 0

        return {
            "total_orders": total_orders,
            "total_products": total_products,
            "total_distributors": total_distributors,
            "processing_orders": processing_orders,
            "confirmed_orders": confirmed_orders,
            "shipped_orders": shipped_orders,
            "cancelled_orders": cancelled_orders,
            "total_revenue": total_revenue
        }
    else:
        total_orders = await db.orders.count_documents({"user_id": current_user.id})
        processing_orders = await db.orders.count_documents({"user_id": current_user.id, "status": "processing"})
        confirmed_orders = await db.orders.count_documents({"user_id": current_user.id, "status": "confirmed"})
        shipped_orders = await db.orders.count_documents({"user_id": current_user.id, "status": "shipped"})
        cancelled_orders = await db.orders.count_documents({"user_id": current_user.id, "status": "cancelled"})

        orders = await db.orders.find({"user_id": current_user.id, "status": {"$ne": "cancelled"}}, {"_id": 0, "total_amount": 1}).to_list(10000)
        total_spent = sum(order.get('total_amount', 0) for order in orders)

        return {
            "total_orders": total_orders,
            "processing_orders": processing_orders,
            "confirmed_orders": confirmed_orders,
            "shipped_orders": shipped_orders,
            "cancelled_orders": cancelled_orders,
            "total_spent": total_spent
        }


@router.get("/admin/users", response_model=List[User])
async def get_users_by_role(role: str = "distributor", current_user: User = Depends(get_admin_user)):
    users = await db.users.find({"role": role}, {"_id": 0, "hashed_password": 0, "encrypted_password": 0, "password_text": 0}).to_list(None)
    processed = []
    for u in users:
        if isinstance(u.get('created_at'), str):
            try:
                u['created_at'] = datetime.fromisoformat(u['created_at'].replace('Z', '+00:00'))
            except Exception:
                u['created_at'] = None

        # Passwords are stored only as one-way hashes; they are never sent back.
        u.pop('encrypted_password', None)
        u.pop('password_text', None)

        processed.append(User(**u))
    return processed



@router.get("/distributors", response_model=List[User])
async def get_distributors(current_user: User = Depends(get_admin_user)):
    # Keep this for backward compatibility or refactor to use get_users_by_role
    return await get_users_by_role(role="distributor", current_user=current_user)


@router.delete("/admin/users/{user_id}")
async def delete_user(user_id: str, current_user: User = Depends(get_admin_user)):
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    await db.users.delete_one({"id": user_id})
    return {"message": "User deleted successfully"}


@router.put("/admin/users/{user_id}/role")
async def change_user_role(user_id: str, payload: dict = Body(...), current_user: User = Depends(get_super_admin_user)):
    new_role = payload.get("role")
    if new_role not in {"admin", "distributor"}:
        raise HTTPException(status_code=400, detail="Role can only be changed to admin or distributor")
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot change your own role")

    user = await db.users.find_one({"id": user_id}, {"_id": 0, "role": 1, "name": 1})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.get("role") not in {"admin", "distributor"}:
        raise HTTPException(status_code=400, detail="Only admin and distributor accounts can be switched")

    await db.users.update_one({"id": user_id}, {"$set": {"role": new_role}})
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "user_role_changed",
        "target_id": user_id,
        "target_name": user.get("name"),
        "old_role": user.get("role"),
        "new_role": new_role,
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {"message": f"Role changed to {new_role}"}


@router.delete("/distributors/{user_id}")
async def delete_distributor(user_id: str, current_user: User = Depends(get_admin_user)):
    # Backward compatibility
    return await delete_user(user_id, current_user)


@router.put("/admin/distributors/assign-salesperson")
async def bulk_assign_salesperson(payload: dict = Body(...), current_user: User = Depends(get_admin_user)):
    ids = [str(i) for i in (payload.get("distributor_ids") or []) if i]
    sp_id = payload.get("salesperson_id") or None
    if not ids:
        raise HTTPException(status_code=400, detail="Select at least one distributor")

    sp_name = None
    if sp_id:
        sp = await db.users.find_one({"id": sp_id, "role": "sales"}, {"_id": 0, "name": 1})
        if not sp:
            raise HTTPException(status_code=404, detail="Salesperson not found")
        sp_name = sp.get("name")

    res = await db.users.update_many(
        {"id": {"$in": ids}, "role": "distributor"},
        {"$set": {"salesperson_id": sp_id, "salesperson_name": sp_name}}
    )
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "bulk_assign_salesperson",
        "target_ids": ids,
        "salesperson_id": sp_id,
        "salesperson_name": sp_name,
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    who = sp_name or "no salesperson"
    return {"message": f"Assigned {res.matched_count} distributors to {who}", "count": res.matched_count}


@router.put("/distributor-update/{user_id}")
async def update_distributor(user_id: str, user_data: dict = Body(...), current_user: User = Depends(get_admin_user)):
    try:
        existing = await db.users.find_one({"id": user_id})
        if not existing:
            raise HTTPException(status_code=404, detail="Distributor not found")
        # A normal admin may only edit distributor accounts, so they cannot change the email
        # or password of an admin, salesperson or the super admin and take that account over.
        if current_user.role != "super_admin" and existing.get("role") != "distributor":
            raise HTTPException(status_code=403, detail="Only Super Admin can edit this account")

        # Extract data from the dict more carefully
        update_fields = {
            "name": user_data.get("name"),
            "email": user_data.get("email"),
            "phone": user_data.get("phone"),
            "address": user_data.get("address"),
            "city": user_data.get("city"),
            "state": user_data.get("state"),
            "pincode": user_data.get("pincode"),
            "zone": user_data.get("zone"),
            "gst_number": user_data.get("gst_number"),
            "salesperson_id": user_data.get("salesperson_id"),
            "salesperson_name": user_data.get("salesperson_name"),
        }

        # Remove None values so we don't overwrite with null
        update_fields = {k: v for k, v in update_fields.items() if v is not None}

        # Handle password separately
        password = user_data.get('password')
        if password:
            update_fields['hashed_password'] = pwd_context.hash(password)
            update_fields['is_first_login'] = True

        await db.users.update_one({"id": user_id}, {"$set": update_fields,
                                                    "$unset": {"encrypted_password": "", "password_text": ""}})
        return {"message": "Distributor updated successfully"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Update failed for user {user_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Update failed: {str(e)}")


@router.delete("/admin/users/reset")
async def reset_users_by_role(role: str = "distributor", current_user: User = Depends(get_admin_user)):
    try:
        await db.users.delete_many({"role": role})
        return {"message": f"All users with role '{role}' deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Reset failed: {str(e)}")


@router.post("/distributors/import")
async def import_distributors_excel(file: UploadFile = File(...), current_user: User = Depends(get_admin_user)):
    try:
        content = await file.read()
        df = pd.read_excel(io.BytesIO(content))

        # Flexibly find column names — strips spaces before comparing
        cols = {str(c).strip().upper().replace(' ', ''): c for c in df.columns}
        def get_col(options, default=None):
            for opt in options:
                key = opt.upper().replace(' ', '')
                if key in cols:
                    return cols[key]
            return default

        name_col = get_col(['PARTY', 'PARTYNAME', 'NAME', 'FULLNAME', 'DISTRIBUTORNAME'])
        email_col = get_col(['EMAIL', 'EMAILADDRESS', 'CONTACTEMAIL'])
        pass_col  = get_col(['PASSWORD', 'INITIALPASSWORD', 'LOGINPASSWORD'])
        addr_col  = get_col(['ADDRESS', 'SHIPPINGADDRESS', 'STREET'])
        city_col  = get_col(['LOCATION', 'CITY'])
        state_col = get_col(['STATE'])
        pin_col   = get_col(['PINCODE', 'ZIP', 'POSTALCODE', 'PIN'])
        phone_col = get_col(['WHATSAPPNUMBER', 'WHATSAPP', 'PHONE', 'MOBILE', 'CONTACT'])
        zone_col  = get_col(['ZONE', 'REGION'])
        gst_col   = get_col(['GST', 'GSTNUMBER', 'GSTIN'])
        sp_col    = get_col(['SALESREPRESENTATIVE', 'SALESREPRESENTATIVE', 'SALESPERSON', 'SALESREP', 'REPRESENTATIVE'])

        if not name_col or not email_col:
            raise HTTPException(status_code=400, detail="Excel must have 'Party' and 'Email' columns.")

        # Load all salespersons once for fuzzy matching
        all_sales = await db.users.find({"role": "sales"}, {"_id": 0, "id": 1, "name": 1}).to_list(200)

        def fuzzy_match_sp(query: str):
            """Match a salesperson by partial name, first-word, any-word, initials, or first+last initial."""
            q = query.strip().lower()
            if not q:
                return None
            for strategy in ['exact', 'starts_with', 'first_word', 'any_word', 'initials', 'first_last']:
                for sp in all_sales:
                    n = sp.get('name', '').lower()
                    words = n.split()
                    if not words:
                        continue
                    if strategy == 'exact' and n == q:
                        return sp
                    elif strategy == 'starts_with' and n.startswith(q):
                        return sp
                    elif strategy == 'first_word' and words[0].startswith(q):
                        return sp
                    elif strategy == 'any_word' and any(w.startswith(q) for w in words):
                        return sp
                    elif strategy == 'initials':
                        initials = ''.join(w[0] for w in words)
                        if initials == q:
                            return sp
                    elif strategy == 'first_last' and len(q) >= 2 and len(words) >= 2:
                        if q[0] == words[0][0] and q[-1] == words[-1][0]:
                            return sp
            return None

        success_count = 0
        errors = []

        from passlib.context import CryptContext
        _pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

        for _, row in df.iterrows():
            email = str(row.get(email_col, '')).strip().lower()
            if not email or '@' not in email:
                continue

            existing = await db.users.find_one({"email": email})
            if existing:
                errors.append(f"Email {email} already exists")
                continue

            name = str(row.get(name_col, 'Distributor')).strip()
            password = str(row.get(pass_col, 'Priority@123')).strip()
            address  = str(row.get(addr_col,  '')).strip() if addr_col  else ''
            city     = str(row.get(city_col,  '')).strip() if city_col  else ''
            state    = str(row.get(state_col, '')).strip() if state_col else ''
            pincode  = str(row.get(pin_col,   '')).strip() if pin_col   else ''
            phone    = str(row.get(phone_col, '')).strip() if phone_col else ''
            zone     = str(row.get(zone_col,  '')).strip() if zone_col  else ''
            gst_number = str(row.get(gst_col, '')).strip() if gst_col  else ''

            # Fuzzy-resolve salesperson
            sp_raw  = str(row.get(sp_col, '')).strip() if sp_col else ''
            sp_match = fuzzy_match_sp(sp_raw)
            sp_id   = sp_match.get('id', '')   if sp_match else ''
            sp_name = sp_match.get('name', sp_raw) if sp_match else sp_raw

            new_user = {
                "id": str(uuid.uuid4()),
                "name": name,
                "email": email,
                "hashed_password": _pwd_context.hash(password),
                "role": "distributor",
                "address": address,
                "city": city,
                "state": state,
                "pincode": pincode,
                "phone": phone,
                "zone": zone,
                "gst_number": gst_number,
                "salesperson_id": sp_id,
                "salesperson_name": sp_name,
                "is_active": True,
                "is_first_login": True,
                "created_at": datetime.now(timezone.utc).isoformat()
            }

            await db.users.insert_one(new_user)
            success_count += 1

        return {"message": f"Successfully imported {success_count} distributors", "errors": errors}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Import failed: {str(e)}")


# Advanced Analytics Engine
@router.get("/admin/advanced-analytics")
async def get_advanced_analytics(
    current_user: User = Depends(get_admin_user),
    start: Optional[str] = None,
    end: Optional[str] = None
):
    now = datetime.now(timezone.utc)

    # Range handling
    if start:
        range_start = datetime.fromisoformat(start.replace('Z', '+00:00'))
    else:
        range_start = now - timedelta(days=30)

    if end:
        range_end = datetime.fromisoformat(end.replace('Z', '+00:00'))
        if range_end.hour == 0 and range_end.minute == 0:
            range_end = range_end + timedelta(hours=23, minutes=59, seconds=59)
    else:
        range_end = now

    days_diff = (range_end - range_start).days
    if days_diff < 1: days_diff = 1

    # 1. Sales Velocity
    pipeline_daily = [
        {"$addFields": {
            "created_at_date": {"$dateFromString": {"dateString": "$created_at"}}
        }},
        {"$match": {
            "status": {"$in": ["confirmed", "shipped"]},
            "created_at_date": {"$gte": range_start, "$lte": range_end}
        }},
        {"$group": {
            "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at_date"}},
            "sales": {"$sum": "$total_amount"},
            "count": {"$sum": 1}
        }},
        {"$sort": {"_id": 1}}
    ]
    daily_sales_raw = await db.orders.aggregate(pipeline_daily).to_list(100)

    # Fill gaps
    daily_sales = []
    for i in range(days_diff + 1):
        d_obj = range_start + timedelta(days=i)
        d = d_obj.strftime("%Y-%m-%d")
        if d_obj > range_end: continue
        match = next((item for item in daily_sales_raw if item["_id"] == d), None)
        daily_sales.append({
            "date": d,
            "sales": math.ceil(match["sales"]) if match else 0,
            "count": match["count"] if match else 0
        })

    # 2. Growth Indicators (Comparing current range vs previous period of same length)
    prev_range_start = range_start - (range_end - range_start)

    current_range_pipeline = [
        {"$addFields": {
            "created_at_date": {"$dateFromString": {"dateString": "$created_at"}}
        }},
        {"$match": {
            "status": {"$in": ["confirmed", "shipped"]},
            "created_at_date": {"$gte": range_start, "$lte": range_end}
        }},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}}
    ]
    prev_range_pipeline = [
        {"$addFields": {
            "created_at_date": {"$dateFromString": {"dateString": "$created_at"}}
        }},
        {"$match": {
            "status": {"$in": ["confirmed", "shipped"]},
            "created_at_date": {"$gte": prev_range_start, "$lt": range_start}
        }},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}}
    ]

    curr_res = await db.orders.aggregate(current_range_pipeline).to_list(1)
    prev_res = await db.orders.aggregate(prev_range_pipeline).to_list(1)

    curr_total = curr_res[0]['total'] if curr_res else 0
    prev_total = prev_res[0]['total'] if prev_res else 0

    growth_rate = round(((curr_total - prev_total) / prev_total * 100), 1) if prev_total > 0 else 0

    # 3. Demand Forecasting Heuristic
    pipeline_top_products = [
        {"$addFields": {
            "created_at_date": {"$dateFromString": {"dateString": "$created_at"}}
        }},
        {"$match": {
            "status": {"$in": ["confirmed", "shipped"]},
            "created_at_date": {"$gte": range_start, "$lte": range_end}
        }},
        {"$unwind": "$items"},
        {"$group": {
            "_id": "$items.product_id",
            "units_sold": {"$sum": "$items.quantity"},
            "revenue": {"$sum": {"$multiply": ["$items.quantity", "$items.price"]}}
        }},
        {"$sort": {"units_sold": -1}},
        {"$limit": 10}
    ]
    top_products_stat = await db.orders.aggregate(pipeline_top_products).to_list(10)

    forecasts = []
    for p in top_products_stat:
        prod = await db.products.find_one({"id": p["_id"]})
        if prod:
            # Velocity over selected period
            daily_velocity = p["units_sold"] / days_diff
            stock = prod.get("stock", 0)
            days_of_stock_left = stock / daily_velocity if daily_velocity > 0 else 999
            forecasts.append({
                "product_id": p["_id"],
                "name": prod.get("name", "Unknown"),
                "sku": prod.get("sku", "N/A"),
                "current_stock": stock,
                "velocity": round(daily_velocity, 2),
                "forecasted_30d": round(daily_velocity * 30),
                "stock_out_days": round(days_of_stock_left)
            })

    # 4. Distributor Health Scores
    distributors = await db.users.find({"role": "distributor"}).to_list(100)
    health_scores = []

    for dist in distributors:
        # volume: total confirmed sales
        volume_pipeline = [
            {"$match": {"user_id": dist["id"], "status": {"$in": ["confirmed", "shipped"]}}},
            {"$group": {"_id": None, "total": {"$sum": "$total_amount"}, "count": {"$sum": 1}}}
        ]
        vol_res = await db.orders.aggregate(volume_pipeline).to_list(1)
        total_vol = vol_res[0]["total"] if vol_res else 0
        order_count = vol_res[0]["count"] if vol_res else 0

        # Get actual last order date
        last_order_res = await db.orders.find_one(
            {"user_id": dist["id"]},
            sort=[("created_at", -1)],
            projection={"created_at": 1}
        )
        last_order_date = last_order_res["created_at"] if last_order_res else None

        vol_score = min(35, (total_vol / 500000) * 35)
        freq_score = min(35, (order_count / 10) * 35)
        const_score = 30 if order_count > 2 else 10

        total_score = round(vol_score + freq_score + const_score)

        health_scores.append({
            "id": dist["id"],
            "name": dist["name"],
            "score": total_score,
            "category": "Elite" if total_score > 75 else "Stable" if total_score > 40 else "At Risk",
            "revenue": total_vol,
            "last_order": last_order_date
        })

    return {
        "sales_velocity": daily_sales,
        "growth_rate": round(growth_rate, 1),
        "demand_forecast": forecasts,
        "distributor_health": sorted(health_scores, key=lambda x: x['score'], reverse=True)
    }


# Brand words ERP item names may start with; ignored when matching to portal products
# ("Reliance Jasmine 023 Shopping Bag LPNK" -> "Jasmine 023 Shopping Bag LPNK").
BRAND_PREFIXES = ['PRIORITY', 'LEVEL NXT', 'TRAWORLD', 'RELIANCE', 'ROSHAN']


async def process_stock_dataframe(df, admin_email=None, dry_run=False, scope=None, allow_mass_zero=False):
    try:
        # Normalize columns robustly
        def normalize(s):
            return str(s).strip().upper().replace(' ', '').replace('_', '').replace('-', '')

        cols = {normalize(c): c for c in df.columns}

        def get_col(options):
            for opt in options:
                n_opt = normalize(opt)
                if n_opt in cols: return cols[n_opt]
            return None

        # Identification Columns
        name_col = get_col(['ITEM_NAME', 'ITEM NAME', 'PRODUCT NAME', 'NAME', 'MODEL', 'DESIGN', 'DESIGN GROUP', 'PARTICULARS', 'BILL ITM ALIAS'])
        id_col = get_col(['ID', 'PRODUCT ID', '_ID'])
        group_col = get_col(['NAME_OF_GROUP', 'GROUP', 'DESIGN GROUP'])
        dept_col = get_col(['DEPARTMENT', 'DEPT'])
        color_col = get_col(['COLORS', 'COLOR', 'COLOUR', 'SHADE', 'VARIANT', 'COLOR_NAME', 'COLOR NAME'])

        # Data Columns
        stock_col = get_col(['CLOSING QTY', 'CLOSING_QTY', 'CLOSING Q', 'CLOSING', 'STOCK', 'QTY', 'QUANTITY', 'CURRENT STOCK', 'BALANCE', 'CLOSING BALANCE', 'NET QTY', 'NET QUANTITY'])
        price_col = get_col(['PRICE', 'RATE', 'MRP', 'NEW PRICE', 'UNIT PRICE'])

        # ERP item code (e.g. "INV31686") — one per product+colour, stored as the colour's SKU.
        # The ERP export often has no header for it, so fall back to sniffing for INV codes.
        def looks_like_codes(c, pattern):
            vals = df[c].dropna().astype(str).str.strip()
            return bool(len(vals)) and vals.str.match(pattern, case=False).mean() > 0.5

        sku_col = get_col(['ITEM CODE', 'ITEM_CODE', 'ITEMCODE', 'SKU', 'CODE', 'ITEM ALIAS', 'ALIAS'])
        if sku_col and not looks_like_codes(sku_col, r'^[A-Z]+\d+$'):
            sku_col = None  # e.g. a numeric HSN "CODE" column, not an item code
        if not sku_col:
            for c in df.columns:
                if c in (name_col, id_col, stock_col, price_col): continue
                if looks_like_codes(c, r'^INV\d+$'):
                    sku_col = c
                    break

        if not (name_col or id_col):
            raise Exception("Excel must have a 'Product Name' or 'ID' column.")

        if not stock_col and not price_col:
            raise Exception("Excel must have a 'Stock' or 'Price' column.")

        # Shared color lookup logic removed (now using global get_color_hex)

        _COMMON_COLORS = [
            'PINK', 'TURQUOISE BLUE', 'TURQOISE BLUE', 'RED', 'DARK GREY', 'NAVY BLUE', 'ROYAL BLUE',
            'YELLOW', 'BLACK', 'DARK GREEN', 'MINT GREEN', 'LIGHT PINK', 'LAVENDER',
            'BEIGE', 'ARCTIC BLUE', 'SKY BLUE', 'AIRPORT BLUE', 'BLUSH PINK',
            'NEON ORANGE', 'NEON GREEN', 'LIGHT PARROT GREEN', 'LIGHT GREY',
            'FUTURE DUSK', 'LIGHT FUTURE DUSK', 'PLUM', 'MAROON', 'BROWN',
            'MUD BROWN', 'GREY', 'WHITE', 'OLIVE', 'TAN', 'ORANGE', 'PURPLE',
            'CREAM', 'STANDARD', 'BLK', 'DGRN', 'NBL', 'RBL', 'GRY', 'RD', 'PNK', 'LPNK', 'BPNK'
        ]

        import resend as _resend

        async def send_low_stock_email(items, target_email):
            if not items or not target_email: return
            try:
                sender = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
                if not _resend.api_key: return

                rows = ""
                for i in items:
                    rows += f"<tr><td style='padding:8px;border:1px solid #ddd;'>{i['name']}</td><td style='padding:8px;border:1px solid #ddd;color:red;font-weight:bold;'>{i['stock']}</td></tr>"

                html = f"""
                <div style="font-family: Arial, sans-serif; padding: 20px;">
                    <h2 style="color: #d9534f;">Low Stock Alert</h2>
                    <p>The following items have dropped below 100 units during the latest update:</p>
                    <table style="border-collapse: collapse; width: 100%; max-width: 600px;">
                        <tr style="background:#f8f9fa;">
                            <th style="padding:10px;border:1px solid #ddd;">Product</th>
                            <th style="padding:10px;border:1px solid #ddd;">Stock</th>
                        </tr>
                        {rows}
                    </table>
                </div>
                """
                _resend.Emails.send({
                    "from": sender,
                    "to": target_email,
                    "subject": f"Low Stock Alert: {len(items)} Items",
                    "html": html
                })
                logging.info(f"Low stock alert sent to {target_email} via Resend")
            except Exception as e:
                logging.error(f"Failed to send low stock alert (Resend): {e}")

        # 1. Fetch All Products
        all_products = await db.products.find({}, {"_id": 0, "id": 1, "name": 1, "design_group": 1, "colors": 1, "archived_colors": 1, "erp_stock": 1, "sku": 1, "stock": 1,
                                                 "category": 1, "sub_category": 1, "discount_percentage": 1, "description": 1}).to_list(length=None)
        products_by_id = {p['id']: p for p in all_products}
        products_by_name = {}
        products_by_group = {}

        def canon_category(name_upper):
            # Treat category synonyms as identical so ERP names match portal names.
            # e.g. "LAPTOP BACKPACK" == "LAPTOP BAG", "BACKPACK" == "BAG".
            s = re.sub(r'\bBACKPACK\b', 'BAG', name_upper)
            return " ".join(s.split())

        for p in all_products:
            # Normalize Name: Upper, Strip, Single Space. Also collapse hyphens/underscores
            # to spaces here, matching the same normalization applied to the Excel row's
            # name below — otherwise a product name containing a hyphen (e.g. a colour pair
            # baked into the name like "FD-LPNK") can never exact-match its own ERP row.
            raw_name = str(p.get('name', '')).replace('-', ' ').replace('_', ' ')
            name_key = canon_category(" ".join(raw_name.strip().upper().split()))
            if name_key: products_by_name[name_key] = p

            group_key = str(p.get('design_group', '')).strip().upper()
            if group_key:
                if group_key not in products_by_group: products_by_group[group_key] = []
                products_by_group[group_key].append(p)

        # SKU -> (product, colour name): an ERP row whose item code is already on a portal
        # colour goes straight to that product+colour, however its name is written.
        # In-stock colours win over archived (hidden) ones if a code ended up on both.
        products_by_sku = {}
        for field in ('colors', 'archived_colors'):
            for p in all_products:
                for c in p.get(field) or []:
                    sku = str(c.get('sku') or '').strip().upper()
                    if sku and sku not in products_by_sku:
                        products_by_sku[sku] = (p, " ".join(str(c.get('name', '')).strip().upper().split()) or None)

        # Multi-word colour codes ("MUD BRWN") read as two separate codes ("BRWN" + "YLW")
        # in suffix matching; collapse them to their single-token alias ("MUDBRWN") first.
        multi_word_codes = sorted([k for k in COLOR_MAP if ' ' in k and k.replace(' ', '') in COLOR_MAP], key=len, reverse=True)

        def collapse_codes(s):
            for k in multi_word_codes:
                s = re.sub(r'\b' + k + r'\b', k.replace(' ', ''), s)
            return s

        def color_key(name):
            # Canonical colour identity: split "DGRN-CREAM" / "DGRN+CREAM" / "DGRN/CREAM" into
            # parts, expand codes to full names — "DGRN+CREAM" and "DARK GREEN+CREAM" share a key.
            # Order is kept: "LVD+LPNK" and "LPNK+LVD" are different bags.
            parts = [" ".join(p.split()) for p in re.split(r'[+\-/,&]', str(name).upper())]
            return "+".join(str(COLOR_MAP.get(p, p)).upper() for p in parts if p)

        VARIANT_MARKERS = ['DM', 'SM', 'FM', 'PM', 'REL', 'GT', 'PLN', 'PRNT', 'VMM', 'ECOMM', 'INSTITUTIONAL']

        # Bag type of an ERP row (from DEPARTMENT, else the item name) vs a portal product's category
        KIND_BY_CATEGORY = {'backpacks': 'backpack', 'accessories': 'accessory', 'travelling-bag': 'travel'}
        KIND_WORDS = [('accessory', r'TIFFIN|LUNCH|POUCH|COLLECTION|SHOPPING|HAND ?BAG|FILE BAG|SLING'),
                      ('travel', r'TRAVELL?ING|TREKKING|DUFFL?EL?|DUFFLE|TROLLEY'),
                      ('backpack', r'SCHOOL|COLLEGE|LAPTOP|BACKPACK|DAYPACK')]

        def bag_kind(dept, name):
            for text in (dept, name):
                text = str(text or '').upper()
                if not text or text == 'NAN': continue
                for kind, pattern in KIND_WORDS:
                    if re.search(r'\b(?:' + pattern + r')\b', text):
                        return kind
            return None

        KNOWN_COLOURS = {str(v).upper() for v in COLOR_MAP.values()} | set(COLOR_MAP) | set(_COMMON_COLORS)

        def strip_colour_label(name):
            # Drop "(INV…)"/"(DM)" labels and the " 2"/" 3" numbers earlier syncs added to
            # same-colour items — the number only when what's left is made of known colours.
            name = strip_code_label(name)
            m = re.match(r'^(.*\S) (\d{1,2})$', name)
            if m and all(" ".join(part.split()) in KNOWN_COLOURS for part in re.split(r'[+\-/,&]', m.group(1)) if part.strip()):
                return m.group(1)
            return name

        def split_trailing_colour(raw):
            # "Priority Daisy 022 Shopping Bag PRNT FD-LPNK" -> ("PRIORITY DAISY 022 SHOPPING BAG PRNT",
            # "FUTURE DUSK+LIGHT PINK"); colour None if the name doesn't end in one
            tokens = collapse_codes(" ".join(str(raw).upper().replace('-', ' ').replace('_', ' ').split())).split()
            found = []
            while tokens:
                two = " ".join(tokens[-2:])
                if len(tokens) >= 2 and two in _COMMON_COLORS:
                    found.insert(0, two); tokens = tokens[:-2]
                elif tokens[-1] in COLOR_MAP or tokens[-1] in _COMMON_COLORS:
                    found.insert(0, str(COLOR_MAP.get(tokens[-1], tokens[-1])).upper()); tokens = tokens[:-1]
                else:
                    break
            return " ".join(tokens), ("+".join(found) or None)

        def trailing_colour(raw):
            return split_trailing_colour(raw)[1]

        # Products whose name ends in a colour ("… Collection Bag NBL"), by the name without it, so
        # the same design's other colours ("… Collection Bag BLK") are added to that product.
        products_by_base, base_count = {}, {}
        for p in all_products:
            base, colour = split_trailing_colour(p.get('name', ''))
            if colour and base:
                key = canon_category(base)
                base_count[key] = base_count.get(key, 0) + 1
                products_by_base[key] = p
        products_by_base = {k: v for k, v in products_by_base.items() if base_count[k] == 1 and k not in products_by_name}

        def strip_code_label(name):
            # Labels earlier syncs added to colour names: "(INV30847)", "(DM)", "(REL GT)"
            markers = '|'.join(VARIANT_MARKERS)
            return re.sub(r'\s*\((?:INV\d+|(?:' + markers + r')(?:\s+(?:' + markers + r'))*)\)\s*$', '', name, flags=re.IGNORECASE)

        bulk_ops = []
        updated_count = 0
        not_found = []
        low_stock_items = []

        # 1.5 Fetch Transit Stock — an order's quantity is "in transit" from the moment it is
        # placed until its ERP invoice is uploaded and applied (invoice_synced_at set): until
        # then the ERP closing stock still includes it, so it is subtracted here.
        # (`is_punched` isn't used: confirming an order sets it long before any invoice exists.)
        # Orders placed before invoice-based tracking went live never get an invoice uploaded,
        # so they keep the old rule — in transit only for a short window after placement.
        # TRANSIT_MAX_DAYS is a safety net for an order whose invoice is never uploaded.
        now_utc = datetime.now(timezone.utc)
        TRANSIT_WINDOW_DAYS = int(os.environ.get('TRANSIT_STOCK_WINDOW_DAYS', '2'))
        TRANSIT_MAX_DAYS = int(os.environ.get('TRANSIT_MAX_DAYS', '30'))
        tracking_since = os.environ.get('TRANSIT_TRACKING_SINCE', '2026-09-29T00:00:00+00:00')
        transit_cutoff = max(
            min(tracking_since, (now_utc - timedelta(days=TRANSIT_WINDOW_DAYS)).isoformat()),
            (now_utc - timedelta(days=TRANSIT_MAX_DAYS)).isoformat()
        )
        transit_orders = await db.orders.find({
            "status": {"$in": ["processing", "confirmed", "shipped"]},
            "invoice_synced_at": None,  # matches missing or null
            "created_at": {"$gte": transit_cutoff}
        }).to_list(None)

        transit_stock = {}  # { product_id: { color_name: total_qty } }
        for o in transit_orders:
            for item in o.get('items', []):
                pid = item.get('product_id')
                if not pid: continue
                color = " ".join(str(item.get('color', 'Standard')).strip().upper().split())
                t_key = (color, str(item.get('sku') or '').strip().upper())
                if pid not in transit_stock: transit_stock[pid] = {}
                transit_stock[pid][t_key] = transit_stock[pid].get(t_key, 0) + item.get('quantity', 0)

        # 2. Process Rows & Aggregate Data
        aggregated_updates = {}
        last_targets = []

        logging.info(f"Starting Stock Sync processing {len(df)} rows...")

        for idx, row in df.iterrows():
            targets = []
            val = ''  # ensure val is always defined for family-mapping fallback

            raw_id = str(row.get(id_col) or '').strip() if id_col else ''
            raw_name = str(row.get(name_col) or '').strip() if name_col else ''

            has_id = bool(raw_id)
            has_name = bool(raw_name)
            no_prefix_val = ''
            no_category_val = ''

            # Forward Fill: Use previous product if current row has NO ID/Name but HAS Stock
            if not has_id and not has_name and last_targets:
                if stock_col and pd.notnull(row.get(stock_col)):
                    logging.info(f"Forward Fill: Row {idx} (Stock={row.get(stock_col)}) assigned to previous product.")
                    targets = last_targets

            row_kind = bag_kind(row.get(dept_col) if dept_col else None, raw_name)

            raw_sku = str(row.get(sku_col) or '').strip().upper() if sku_col else ''
            if raw_sku == 'NAN': raw_sku = ''
            if not targets and raw_sku in products_by_sku:
                sku_prod = products_by_sku[raw_sku][0]
                # A code learned from an earlier wrong name match (a Tiffin row on a School-bag
                # product, a Combo row on the non-combo one) is ignored so the row can re-match.
                kind_clash = row_kind and KIND_BY_CATEGORY.get(sku_prod.get('category'), row_kind) != row_kind
                combo_clash = 'COMBO' in raw_name.upper().split() and 'COMBO' not in str(sku_prod.get('name', '')).upper().split()
                if kind_clash or combo_clash:
                    logging.info(f"Ignoring SKU '{raw_sku}' on '{sku_prod.get('name')}' for '{raw_name}' (bag type/combo mismatch)")
                else:
                    targets.append(products_by_sku[raw_sku])
                    logging.info(f"SKU Match: '{raw_sku}' -> Product: '{targets[0][0].get('name')}', Color: '{targets[0][1]}'")

            # Find Targets (only if we didn't fill forward)
            if not targets:
                if has_id:
                    if raw_id in products_by_id:
                        targets.append((products_by_id[raw_id], None))
                elif has_name:
                    # Replace hyphens and underscores with spaces to normalize "Priority-Stellar" -> "Priority Stellar"
                    clean_raw = str(raw_name).replace('-', ' ').replace('_', ' ')
                    val = canon_category(" ".join(clean_raw.upper().split()))

                    # Helper to check if name exists
                    def check_name(n):
                        p = products_by_name.get(n) or products_by_base.get(n)
                        # A loose (non-exact) name match must not cross bag types: a Tiffin or Pouch
                        # row may not land in a School-bag "Assorted" product just by family name.
                        if p is not None and n != val and row_kind and p.get('category') in KIND_BY_CATEGORY \
                                and KIND_BY_CATEGORY[p['category']] != row_kind:
                            return None
                        return p

                    # 1. Exact Match
                    if check_name(val):
                        targets.append((check_name(val), None))

                    # 2. Strip Prefixes (e.g. "PRIORITY BAG" -> "BAG")
                    no_prefix_val = val
                    for prefix in BRAND_PREFIXES:
                        if val.startswith(prefix):
                            no_prefix_val = val.replace(prefix, '', 1).strip()
                            break

                    if not targets and no_prefix_val != val:
                        if check_name(no_prefix_val):
                            targets.append((check_name(no_prefix_val), None))

                    # 2.2 Add Prefix (Reverse match)
                    if not targets:
                        for prefix in BRAND_PREFIXES:
                            if check_name(f"{prefix} {val}"):
                                targets.append((check_name(f"{prefix} {val}"), None))
                                break

                    # 2.5 USER REQUEST - Assorted/Numbered mapping
                    if not targets:
                        no_category_val = re.sub(r'\b(COLLEGE BAG|LAPTOP BACKPACK|LAPTOP BAG|SCHOOL BAG|DUFFLE BAG|DUFFEL BAG|GYM BAG|BACKPACK|TREKKING BAG|TREKKING|TRAVELLING BAG|SHOPPING BAG|COLLECTION BAG|POUCH BAG|TIFFIN BAG LARGE|TIFFIN BAG|LUNCH BAG LARGE|LUNCH BAG BIG|LUNCH BAG SMALL|LUNCH BAG|SLING BAG|DAYPACK|FOAM FILE BAG|FILE BAG|BAG)\b', '', val).strip()
                        no_category_val = " ".join(no_category_val.split())
                        if no_category_val != val and check_name(no_category_val):
                            targets.append((check_name(no_category_val), None))
                            logging.info(f"Mapped category-stripped variant '{val}' to master '{no_category_val}'")

                        # Numbered variant -> ASSORTED/COMBO ASSORTED routing.
                        # Skip this when the row still has a recognizable trailing colour —
                        # this routing discards everything after the design number (colour
                        # included), so a row like "Daylite 007 College Bag BLK" would map to
                        # the right product but with NO colour attached, leaving every colour
                        # entry at 0 even though the total stock is correct. Let step 3 (colour-
                        # aware matching) handle those instead.
                        trailing_has_color = False
                        if no_category_val:
                            tokens = collapse_codes(no_category_val).split()  # "N GRN" -> "NGRN"
                            if tokens and tokens[-1] in COLOR_MAP:
                                trailing_has_color = True
                            else:
                                upper_val = no_category_val.upper()
                                if any(upper_val.endswith(' ' + cn) for cn in _COMMON_COLORS):
                                    trailing_has_color = True

                        if not targets and not trailing_has_color:
                            has_combo = bool(re.search(r'\bCOMBO\b', val))
                            num_match = re.match(r'^(.*?)\s*\d{3,}.*$', no_category_val)
                            if num_match:
                                base_guess = num_match.group(1).strip()
                                if has_combo:
                                    for combo_cand in [f"{base_guess} COMBO ASSORTED", f"PRIORITY {base_guess} COMBO ASSORTED"]:
                                        if check_name(combo_cand):
                                            targets.append((check_name(combo_cand), None))
                                            logging.info(f"Mapped COMBO variant '{val}' to '{combo_cand}'")
                                            break
                                if not targets:
                                    for cand in [base_guess, f"{base_guess} ASSORTED", f"PRIORITY {base_guess} ASSORTED"]:
                                        if check_name(cand):
                                            targets.append((check_name(cand), None))
                                            logging.info(f"Mapped numbered variant '{val}' to '{cand}'")
                                            break
                    else:
                        no_category_val = val  # ensure variable is defined

                    # 3. Strip Color Suffix
                    if not targets:
                        MATERIAL_MARKERS = ['DM', 'SM', 'FM', 'PM']
                        dm_stripped_val = val
                        for marker in MATERIAL_MARKERS:
                            pattern = re.compile(r'\b' + marker + r'\b')
                            if pattern.search(val):
                                dm_stripped_val = pattern.sub('', val).strip()
                                dm_stripped_val = " ".join(dm_stripped_val.split())
                                break

                        def advanced_check_name(b):
                            if check_name(b): return check_name(b)
                            # Combo rows belong to the family's Combo product ("DRIFT 001 SCHOOL BAG
                            # COMBO" -> "PRIORITY DRIFT COMBO ASSORTED"), not the plain Assorted one.
                            if re.search(r'\bCOMBO\b', b):
                                fam = re.match(r'^(.*?)(?:\s*\d{3,}.*|\s+COMBO\b.*)$', b).group(1).strip()
                                fam_no_pref = re.sub(r'^(' + '|'.join(BRAND_PREFIXES) + r')\s+', '', fam)
                                for cand in dict.fromkeys([f"{fam} COMBO ASSORTED", f"{fam_no_pref} COMBO ASSORTED", f"PRIORITY {fam_no_pref} COMBO ASSORTED"]):
                                    if check_name(cand): return check_name(cand)
                            no_pref = b
                            for prefix in BRAND_PREFIXES:
                                if b.startswith(prefix):
                                    no_pref = b.replace(prefix, '', 1).strip()
                                    break
                            if no_pref != b and check_name(no_pref): return check_name(no_pref)
                            # Reverse: ERP omits the brand prefix the catalog name carries (e.g.
                            # "CAMBRIDGE 001 LAPTOP BAG" -> "PRIORITY CAMBRIDGE 001 LAPTOP BAG").
                            if no_pref == b:
                                for prefix in BRAND_PREFIXES:
                                    if check_name(f"{prefix} {b}"): return check_name(f"{prefix} {b}")

                            # Try appending "ASSORTED" directly with the design number intact —
                            # catalog names like "{Family} {Number} {Category} Assorted" keep the
                            # number before the suffix, unlike the number-stripped ASSORTED checks below.
                            if check_name(f"{b} ASSORTED"): return check_name(f"{b} ASSORTED")
                            if no_pref != b and check_name(f"{no_pref} ASSORTED"): return check_name(f"{no_pref} ASSORTED")
                            if check_name(f"PRIORITY {no_pref} ASSORTED"): return check_name(f"PRIORITY {no_pref} ASSORTED")

                            # Strip trailing category/bag-type words (e.g. "COLLEGE BAG") so a bare
                            # "{Family} {Number}" catalog name can still match a fully descriptive row.
                            for tb in [b, no_pref]:
                                no_cat = re.sub(r'\b(COLLEGE BAG|LAPTOP BACKPACK|LAPTOP BAG|SCHOOL BAG|DUFFLE BAG|DUFFEL BAG|GYM BAG|BACKPACK|TREKKING BAG|TREKKING|TRAVELLING BAG|SHOPPING BAG|COLLECTION BAG|POUCH BAG|TIFFIN BAG LARGE|TIFFIN BAG|LUNCH BAG LARGE|LUNCH BAG BIG|LUNCH BAG SMALL|LUNCH BAG|SLING BAG|DAYPACK|FOAM FILE BAG|FILE BAG|BAG)\b', '', tb).strip()
                                no_cat = " ".join(no_cat.split())
                                if no_cat != tb:
                                    if check_name(no_cat): return check_name(no_cat)
                                    if check_name(f"{no_cat} ASSORTED"): return check_name(f"{no_cat} ASSORTED")

                            for tb in [b, no_pref]:
                                tb_no_num = re.sub(r'\s*\d{3,}\s*', ' ', tb).strip()
                                tb_no_num = " ".join(tb_no_num.split())
                                if tb_no_num != tb:
                                    if check_name(tb_no_num): return check_name(tb_no_num)
                                    if check_name(f"{tb_no_num} ASSORTED"): return check_name(f"{tb_no_num} ASSORTED")
                                    if check_name(f"PRIORITY {tb_no_num} ASSORTED"): return check_name(f"PRIORITY {tb_no_num} ASSORTED")

                                m = re.match(r'^(.*?)\s*(\d{3,}).*$', tb)
                                if m:
                                    bg = m.group(1).strip()
                                    num = m.group(2)
                                    if check_name(bg): return check_name(bg)
                                    if check_name(f"{bg} ASSORTED"): return check_name(f"{bg} ASSORTED")
                                    if check_name(f"PRIORITY {bg} ASSORTED"): return check_name(f"PRIORITY {bg} ASSORTED")
                                    # Keep the design number but drop everything trailing it (e.g.
                                    # ERP jargon like "W/o SHOLD CBM RETAIL") — catalog names for
                                    # individually-numbered products are often just "{Family} {Number}".
                                    if check_name(f"{bg} {num}"): return check_name(f"{bg} {num}")
                                    if check_name(f"PRIORITY {bg} {num}"): return check_name(f"PRIORITY {bg} {num}")
                                    # ERP often zero-pads the design number ("020") while the catalog
                                    # doesn't ("20") — also try the number with leading zeros stripped.
                                    num_int = str(int(num))
                                    if num_int != num:
                                        if check_name(f"{bg} {num_int}"): return check_name(f"{bg} {num_int}")
                                        if check_name(f"PRIORITY {bg} {num_int}"): return check_name(f"PRIORITY {bg} {num_int}")
                                    bg_compact = bg.replace(' ', '')
                                    if bg_compact != bg:
                                        if check_name(bg_compact): return check_name(bg_compact)
                                        if check_name(f"{bg_compact} ASSORTED"): return check_name(f"{bg_compact} ASSORTED")
                                        if check_name(f"PRIORITY {bg_compact} ASSORTED"): return check_name(f"PRIORITY {bg_compact} ASSORTED")
                            return None

                        variant_stripped_val = dm_stripped_val
                        for vkw in ['REL', 'GT', 'PLN', 'PRNT', 'VMM', 'READY', 'ECOMM', 'INSTITUTIONAL']:
                            variant_stripped_val = re.sub(r'\b' + vkw + r'\b', '', variant_stripped_val)
                        variant_stripped_val = re.sub(r'\bSTYLE BAZAAR\b|\bLEVELNXT\b|\bDM READY\b', '', variant_stripped_val)
                        variant_stripped_val = " ".join(variant_stripped_val.split())

                        candidates = [val, no_prefix_val, dm_stripped_val, variant_stripped_val, no_category_val]
                        candidates = list(dict.fromkeys([collapse_codes(c) for c in candidates] + candidates))

                        for candidate in candidates:
                            color_found = False
                            # A. Standard Colors (Suffix)
                            # Try the two-colour reading first (e.g. "... LVD LPNK" -> LAVENDER+LIGHT PINK):
                            # the loose fallbacks in advanced_check_name will happily match a base that
                            # still ends in a colour code, which would drop the first colour. A single-
                            # colour reading only wins first when the base is an exact catalog name.
                            for c_name in sorted(_COMMON_COLORS, key=len, reverse=True):
                                if candidate.endswith(f" {c_name}"):
                                    base = candidate[:-len(c_name)].strip()
                                    c_last = str(COLOR_MAP.get(c_name, c_name)).upper()
                                    if not check_name(base):
                                        for c_name2 in sorted(_COMMON_COLORS, key=len, reverse=True):
                                            if base.endswith(f" {c_name2}"):
                                                base2 = base[:-len(c_name2)].strip()
                                                matched_prod2 = advanced_check_name(base2)
                                                if matched_prod2:
                                                    c_final = f"{COLOR_MAP.get(c_name2, c_name2).upper()}+{c_last}"
                                                    targets.append((matched_prod2, c_final))
                                                    color_found = True
                                                    logging.info(f"Dual-Color Suffix Match: '{candidate}' -> Product: '{base2}', Colors: '{c_final}'")
                                                    break
                                        if color_found: break
                                        base_parts = base.split()
                                        if base_parts and base_parts[-1] in COLOR_MAP:
                                            base2 = " ".join(base_parts[:-1]).strip()
                                            matched_prod2 = advanced_check_name(base2)
                                            if matched_prod2:
                                                c_final = f"{str(COLOR_MAP.get(base_parts[-1], base_parts[-1])).upper()}+{c_last}"
                                                targets.append((matched_prod2, c_final))
                                                color_found = True
                                                logging.info(f"Dual-Color (Code+Std) Match: '{candidate}' -> Product: '{base2}', Colors: '{c_final}'")
                                                break
                                    matched_prod = advanced_check_name(base)
                                    if matched_prod:
                                        targets.append((matched_prod, c_last))
                                        color_found = True
                                        logging.info(f"Color Suffix Match (Std): '{candidate}' -> Product: '{base}', Color: '{c_last}'")
                                        break
                            if color_found: break

                            # B. Color Codes (Suffix)
                            if not color_found:
                                parts = candidate.split()
                                # Prefer two colour codes (e.g. "BLK TBL") over one, unless stripping just
                                # the last code already gives an exact catalog name — see A. above.
                                strip_order = [1, 2] if len(parts) > 1 and check_name(" ".join(parts[:-1])) else [2, 1]
                                for strip_count in strip_order:
                                    if len(parts) > strip_count:
                                        suffix_tokens = parts[-strip_count:]
                                        base = " ".join(parts[:-strip_count]).strip()
                                        matched_prod = advanced_check_name(base) if all(t in COLOR_MAP for t in suffix_tokens) else None
                                        if matched_prod:
                                            c_combined = "+".join([COLOR_MAP.get(t, t).upper() for t in suffix_tokens])
                                            targets.append((matched_prod, c_combined))
                                            color_found = True
                                            logging.info(f"Color Code Suffix Match ({strip_count} tokens): '{candidate}' -> Product: '{base}', Color: '{c_combined}'")
                                            break
                                        # Note: deliberately no early break when strip_count==1 finds a
                                        # valid single color code but no product match — a dual-color-code
                                        # suffix (e.g. "LVD ARBL") needs strip_count==2 to be tried too,
                                        # otherwise only one color of a two-color-code pair ever resolves.
                            if color_found: break

                    # 3.5 Fallback for Numbered Elements without colors
                    if not targets:
                        for test_val in [val, no_prefix_val, no_category_val]:
                            match = re.match(r'^(.*?)\s*\d{3,}.*$', test_val)
                            if match:
                                bg = match.group(1).strip()
                                matched_prod = advanced_check_name(bg)
                                if matched_prod:
                                    targets.append((matched_prod, None))
                                    logging.info(f"Mapped numbered variant without colors '{val}' to master '{matched_prod['name']}'")
                                    break

                    # 3.6 Size-Family Rollup: numbered/coloured variant rows (e.g. "Diner 001 Tiffin
                    # Bag Extra Large DM BLK") that should aggregate into a single size-based catalog
                    # product (e.g. "Priority Diner Large") rather than being created/matched individually.
                    if not targets:
                        SIZE_KEYWORDS = ['EXTRA LARGE', 'LARGE', 'MEDIUM', 'SMALL']
                        SIZE_FALLBACK_ALIAS = {'EXTRA LARGE': 'LARGE'}

                        size_kw = None
                        for kw in SIZE_KEYWORDS:
                            if re.search(r'\b' + kw.replace(' ', r'\s+') + r'\b', val):
                                size_kw = kw
                                break

                        if size_kw:
                            base = re.sub(r'\b\d{3,}\b', '', val)
                            base = re.sub(r'\b(' + '|'.join(MATERIAL_MARKERS) + r')\b', '', base)
                            base = re.sub(r'\b(REL|GT|PLN|PRNT|VMM|READY|ECOMM|INSTITUTIONAL)\b', '', base)
                            base = re.sub(r'\b' + size_kw.replace(' ', r'\s+') + r'\b', '', base)

                            base_tokens = base.split()
                            while base_tokens and (base_tokens[-1] in COLOR_MAP or base_tokens[-1] in _COMMON_COLORS):
                                base_tokens.pop()
                            base = " ".join(base_tokens)
                            base = re.sub(r'\b(TIFFIN BAG|LUNCH BAG|BAG)\b', '', base).strip()
                            base = " ".join(base.split())

                            base_no_prefix = base
                            for prefix in BRAND_PREFIXES:
                                if base.startswith(prefix):
                                    base_no_prefix = base.replace(prefix, '', 1).strip()
                                    break

                            candidate_sizes = [size_kw]
                            if size_kw in SIZE_FALLBACK_ALIAS:
                                candidate_sizes.append(SIZE_FALLBACK_ALIAS[size_kw])

                            matched_prod = None
                            for fam in dict.fromkeys([f for f in [base, base_no_prefix] if f]):
                                group_list = products_by_group.get(fam, [])
                                if not group_list:
                                    for prefix in BRAND_PREFIXES:
                                        group_list = products_by_group.get(f"{prefix} {fam}", [])
                                        if group_list: break
                                if not group_list:
                                    continue
                                for csize in candidate_sizes:
                                    size_matches = [p for p in group_list if csize in " ".join(str(p.get('name', '')).upper().split())]
                                    if len(size_matches) == 1:
                                        matched_prod = size_matches[0]
                                        break
                                if matched_prod:
                                    break

                            # Fallback: no design_group hit — scan all product names for the family word + size
                            if not matched_prod:
                                fam_word = next((t for t in (base_no_prefix or base).split() if len(t) > 2), None)
                                if fam_word:
                                    for csize in candidate_sizes:
                                        cands = [
                                            p for p in all_products
                                            if fam_word in str(p.get('name', '')).upper()
                                            and csize in " ".join(str(p.get('name', '')).upper().split())
                                        ]
                                        if len(cands) == 1:
                                            matched_prod = cands[0]
                                            break

                            if matched_prod:
                                targets.append((matched_prod, None))
                                logging.info(f"Size-Family Rollup: '{val}' -> Product: '{matched_prod['name']}' (family='{base}', size='{size_kw}')")

            # 4. Family Mapping
            if not targets:
                assorted_match = re.search(r'\b(ASSORTED|ASRTD|A/S|ASSORTTED|AAROTEED)\b', val if has_name else '')

                if assorted_match:
                    base_assorted = re.sub(r'\b(ASSORTED|ASRTD|A/S|ASSORTTED|AAROTEED|COLLEGE BAG|LAPTOP BACKPACK|LAPTOP BAG|SCHOOL BAG|DUFFLE BAG|DUFFEL BAG|GYM BAG|BACKPACK|TREKKING BAG|TREKKING|TRAVELLING BAG|SHOPPING BAG|COLLECTION BAG|POUCH BAG|TIFFIN BAG LARGE|TIFFIN BAG|LUNCH BAG LARGE|LUNCH BAG BIG|LUNCH BAG SMALL|LUNCH BAG|SLING BAG|DAYPACK|FOAM FILE BAG|FILE BAG|BAG)\b', '', val if has_name else '').strip()
                    base_assorted = " ".join(base_assorted.strip().upper().split())

                    group_targets = []
                    if base_assorted in products_by_group:
                        group_targets = products_by_group[base_assorted]
                    else:
                        for prefix in BRAND_PREFIXES:
                            p_no = " ".join(base_assorted.replace(prefix, '', 1).strip().split())
                            p_yes = f"{prefix} {base_assorted}"
                            if p_no in products_by_group:
                                group_targets = products_by_group[p_no]
                                break
                            if p_yes in products_by_group:
                                group_targets = products_by_group[p_yes]
                                break

                    if group_targets:
                        for p in group_targets:
                            targets.append((p, None))
                        logging.info(f"Family Mapping applied for '{val}': matched {len(group_targets)} products in family '{base_assorted}'.")
                    else:
                        logging.warning(f"ASSORTED row '{val}' found no family group '{base_assorted}' in portal.")

            if not targets and last_targets:
                clean_val = " ".join(raw_name.upper().split())
                c_raw = COLOR_MAP.get(clean_val, clean_val if clean_val in _COMMON_COLORS else None)

                if c_raw:
                    c_val = str(c_raw).upper()
                    prev_metrics = last_targets[0]
                    targets.append((prev_metrics[0], c_val))
                    logging.info(f"Standalone Color Row: '{clean_val}' -> Product: '{prev_metrics[0].get('name')}', Color: '{c_val}'")

            if not targets:
                if has_name:
                    logging.warning(f"No Match Found for: '{raw_name}' (Group: {row.get(group_col)})")
                    not_found.append(str(row.get(name_col) or 'Unknown'))
                continue

            # Save for next iteration (Forward Fill)
            last_targets = targets

            # Deduplicate targets for this row to prevent double-counting
            unique_rows_targets = {}
            for tp, col in targets:
                tp_id = tp['id']
                if tp_id not in unique_rows_targets: unique_rows_targets[tp_id] = (tp, col)

            for target_product, name_extracted_color in unique_rows_targets.values():
                p_id = target_product['id']
                if p_id not in aggregated_updates:
                    aggregated_updates[p_id] = {'product': target_product, 'colors': {}, 'main_stock': 0, 'has_main_stock': False, 'mrp': None}

                # Extract Price if available
                if price_col and pd.notnull(row.get(price_col)):
                    try:
                        pval = str(row.get(price_col) or '')
                        clean_pval = re.sub(r'[^0-9.]', '', pval)
                        if clean_pval:
                            aggregated_updates[p_id]['mrp'] = float(clean_pval)
                    except: pass

                # Determine Color
                target_color_val = None
                if color_col and pd.notnull(row.get(color_col)):
                    raw_c = str(row.get(color_col)).strip().upper()
                    raw_c = raw_c.replace('-', '+').replace('/', '+')
                    mapped_parts = [str(COLOR_CODE_MAP.get(p.strip(), p.strip())).upper() for p in raw_c.split('+')]
                    target_color_val = "+".join(mapped_parts)
                elif name_extracted_color:
                    target_color_val = name_extracted_color
                elif raw_sku and not (target_product.get('colors') or target_product.get('archived_colors')):
                    # A product with no colours yet, matched by its exact name: take the colour
                    # from the end of the ERP name ("... Collection Bag NBL") so the stock and
                    # the item code land on a real colour.
                    target_color_val = trailing_colour(raw_name)

                qty = 0
                if stock_col and pd.notnull(row.get(stock_col)):
                    try:
                        val_str = str(row.get(stock_col) or '')
                        clean_val_str = re.sub(r'[^0-9.]', '', val_str)
                        if clean_val_str:
                            qty = int(float(clean_val_str))
                    except Exception as e:
                        logging.warning(f"Stock Parse Failed: '{row.get(name_col)}' val='{val_str}' error={e}")

                if target_color_val:
                    # One entry per (colour, ERP item code): the same colour can be two ERP items
                    # (e.g. a normal and a "DM" version), each its own portal colour.
                    entry = aggregated_updates[p_id]['colors'].setdefault(
                        (target_color_val, raw_sku), {'qty': 0})
                    entry['qty'] += qty
                else:
                    if raw_sku:
                        aggregated_updates[p_id].setdefault('main_sku', raw_sku)
                    aggregated_updates[p_id]['main_stock'] += qty
                    aggregated_updates[p_id]['has_main_stock'] = True

        # 3. Generate Bulk Ops from Aggregated Data
        for p_id, data in aggregated_updates.items():
            target_product = data['product']
            updates = {}

            # --- Replacement & Deduplication Strategy (STOCK ONLY) ---
            if stock_col:
                # One portal colour per ERP item code (SKU). Colours are compared by meaning
                # (color_key), not spelling, so the portal's hand-made "DGRN+CREAM" and the ERP's
                # "DARK GREEN+CREAM" are one colour — unless they carry different SKUs, in which
                # case they are different ERP items (e.g. normal vs "DM") and both are kept.
                final_colors = []
                by_sku, by_key = {}, {}

                def add_color(c):
                    final_colors.append(c)
                    by_key.setdefault(color_key(c['name']), []).append(c)
                    sku = str(c.get('sku') or '').strip().upper()
                    if sku: by_sku[sku] = c

                # 1. Initialize from existing colors (Zero default). Archived (sold-out, hidden)
                # colours come back in too, so fresh stock revives them with their SKU and images.
                # Colours with a SKU go first, so a SKU-less duplicate merges into its SKU'd twin.
                existing = (target_product.get('colors') or []) + (target_product.get('archived_colors') or [])
                existing = sorted(existing, key=lambda c: not str(c.get('sku') or '').strip())
                for c in existing:
                    c_name = " ".join(str(c.get('name', '')).strip().upper().split())
                    if not c_name: continue
                    sku = str(c.get('sku') or '').strip().upper()
                    twin = by_sku.get(sku) if sku else next(iter(by_key.get(color_key(c_name), [])), None)
                    if twin is not None:
                        twin['images'] = list(dict.fromkeys((twin.get('images') or []) + (c.get('images') or [])))
                        logging.info(f"Merged duplicate colour '{c_name}' into '{twin['name']}' on '{target_product.get('name')}'")
                        continue
                    new_c = c.copy()
                    # Earlier syncs labelled or numbered same-colour items ("NAVY BLUE (INV30847)",
                    # "BLACK 2"). Each item's code (SKU) keeps them apart, so names stay plain.
                    new_c['name'] = strip_colour_label(c_name) if sku else c_name
                    new_c['stock'] = 0
                    add_color(new_c)

                # 2. Apply Excel Updates
                for (color_name, sku), entry in data['colors'].items():
                    key = color_key(color_name)
                    c_obj = by_sku.get(sku) if sku else None
                    if c_obj is None:
                        same = by_key.get(key, [])
                        # A same-colour entry that isn't already another ERP item's
                        free = [c for c in same if not str(c.get('sku') or '').strip() or not sku]
                        c_obj = free[0] if free else None
                        if c_obj is not None and sku:
                            c_obj['sku'] = sku
                            by_sku[sku] = c_obj
                    if c_obj is None:
                        # Plain colour name even if another item has it: the SKU tells them apart
                        c_obj = {"name": color_name, "stock": 0, "hex": get_color_hex(color_name), "images": []}
                        if sku: c_obj['sku'] = sku
                        add_color(c_obj)
                    c_obj['stock'] = c_obj.get('stock', 0) + entry['qty']
                    if c_obj.get('hex') in ['#000000', '#94A3B8', None]:
                        c_obj['hex'] = get_color_hex(color_name)

                # Orders still in transit come off the colour they were placed on
                for (t_name, t_sku), t_val in transit_stock.get(p_id, {}).items():
                    t_name = strip_colour_label(t_name)
                    target = by_sku.get(t_sku) if t_sku else None
                    if target is None:
                        target = next((c for c in final_colors if c['name'] == t_name), None)
                    if target is None:
                        same = by_key.get(color_key(t_name), [])
                        target = same[0] if len(same) == 1 else None
                    if target is not None:
                        target['stock'] = max(0, target['stock'] - t_val)

                # Final calculation of total stock
                new_total_stock = sum(c.get('stock', 0) for c in final_colors)

                if data['has_main_stock']:
                    t_total = sum(transit_stock.get(p_id, {}).values())
                    net_main = max(0, data['main_stock'] - t_total)

                    if not data['colors']:
                        new_total_stock = net_main
                        # Product matched via an exact/name-level match with no colour
                        # extracted (e.g. colour baked into the product name itself). If
                        # there's exactly one colour on record, it unambiguously IS the
                        # stock — otherwise it'd sit at 0 forever despite a correct total.
                        if len(final_colors) == 1:
                            final_colors[0]['stock'] = net_main
                    else:
                        new_total_stock += net_main

                # A single-colour product's stock is all that colour's, however the rows matched
                # (e.g. an exact-name row plus a colour-suffixed row) — never leave it stranded at 0.
                if len(final_colors) == 1:
                    final_colors[0]['stock'] = new_total_stock

                # Stock that came without a colour on a single-colour product: that colour's SKU;
                # on a product with no colours at all, the product's own SKU.
                if data.get('main_sku') and len(final_colors) == 1 and not str(final_colors[0].get('sku') or '').strip():
                    final_colors[0]['sku'] = data['main_sku']
                elif data.get('main_sku') and not final_colors and not str(target_product.get('sku') or '').strip():
                    updates['sku'] = data['main_sku']

                # Hide sold-out colours from the portal: move them to archived_colors (kept with
                # their SKU and images for when stock returns). Only when every unit is on a colour —
                # if some stock came without a colour, the colours are still needed to sell it.
                archived_colors = []
                if final_colors and sum(c.get('stock', 0) for c in final_colors) == new_total_stock:
                    archived_colors = [c for c in final_colors if c.get('stock', 0) <= 0]
                    final_colors = [c for c in final_colors if c.get('stock', 0) > 0]

                erp_raw = data['main_stock'] if data['has_main_stock'] else sum(e['qty'] for e in data['colors'].values())
                transit_raw = sum(transit_stock.get(p_id, {}).values())
                updates.update({
                    "colors": final_colors,
                    "archived_colors": archived_colors,
                    "stock": new_total_stock,
                    "erp_stock": erp_raw,
                    "transit_qty": transit_raw,
                    "availability": "In Stock" if new_total_stock > 0 else "Out of Stock",
                    "last_stock_sync": datetime.now(timezone.utc).isoformat()
                })

                if new_total_stock < 100:
                    low_stock_items.append({"name": target_product['name'], "stock": new_total_stock})

            # --- Price Update Logic ---
            if data['mrp'] is not None:
                updates['mrp'] = data['mrp']
                discount = target_product.get('discount_percentage', 0)
                updates['price'] = round(data['mrp'] - (data['mrp'] * discount / 100))

            # --- Description Cleanup Logic ---
            desc = target_product.get('description', '')
            if desc and desc.lower().startswith('high-quality'):
                updates['description'] = ""
                logging.info(f"Cleaned up auto-generated description for '{target_product.get('name')}'")

            if not updates:
                continue

            logging.info(f"Syncing '{target_product.get('name')}' (ID: {p_id}): Updates={list(updates.keys())}")
            bulk_ops.append(pymongo.UpdateOne({"id": p_id}, {"$set": updates}))
            updated_count += 1

        # Calculate unique products touched by Excel (matched products)
        found_ids = set(aggregated_updates.keys())

        if scope:
            all_db_ids = set(p['id'] for p in all_products if p.get('category') == scope or p.get('sub_category') == scope)
        else:
            all_db_ids = set(p['id'] for p in all_products)
        untouched_ids = all_db_ids - found_ids

        # Safety guard: products missing from the sheet are set to 0, which is right for the
        # full daily ERP stock file but wrong for a partial sheet (one category, a cut-off
        # export). If the sheet would sell out an unusually large share of products that are
        # in stock right now, skip the zeroing unless the admin explicitly confirms it.
        in_stock_ids = {pid for pid in all_db_ids if (products_by_id[pid].get('stock') or 0) > 0}
        newly_zeroed = untouched_ids & in_stock_ids
        zero_limit = max(10, int(len(in_stock_ids) * 0.25))
        zero_held_back = []
        if len(newly_zeroed) > zero_limit and not allow_mass_zero and not dry_run:
            zero_held_back = sorted(products_by_id[pid].get('name', pid) for pid in newly_zeroed)
            logging.warning(
                f"Stock import: {len(newly_zeroed)} in-stock products are missing from the sheet "
                f"(limit {zero_limit}). Zeroing skipped; matched products were still updated."
            )
            untouched_ids = set()

        if dry_run:
            msg = f"Dry Run: {len(untouched_ids)} missing products WOULD BE ZEROED."
            return {"success": True, "message": msg, "would_zero": list(untouched_ids), "not_found": not_found}

        if untouched_ids:
            logging.info(f"'Match Exact Stock' Mode: Setting {len(untouched_ids)} products missing from Excel to 0 stock.")
            for p_id in untouched_ids:
                p_obj = products_by_id[p_id]
                # Not in the ERP file at all: every colour is sold out, so all are archived.
                reset_colors = []
                for c in (p_obj.get('colors') or []) + (p_obj.get('archived_colors') or []):
                    c_reset = c.copy()
                    c_reset['stock'] = 0
                    reset_colors.append(c_reset)

                bulk_ops.append(pymongo.UpdateOne(
                    {"id": p_id},
                    {"$set": {
                        "stock": 0,
                        "colors": [],
                        "archived_colors": reset_colors,
                        "availability": "Out of Stock",
                        "last_stock_sync": datetime.now(timezone.utc).isoformat()
                    }}
                ))

        if bulk_ops:
            await db.products.bulk_write(bulk_ops)

        if low_stock_items and admin_email:
            unique_low_stock = {i['name']: i for i in low_stock_items}.values()
            await send_low_stock_email(list(unique_low_stock), admin_email)

        msg = f"Stock Match Complete. Processed {len(df)} rows. Matched {len(found_ids)} products from Excel. Set {len(untouched_ids)} missing products to 0."
        if not_found: msg += f" {len(not_found)} rows had no match."
        result = {"success": True, "message": msg, "not_found": not_found}
        if zero_held_back:
            result["needs_confirmation"] = True
            result["would_zero"] = zero_held_back
            result["message"] = (
                f"Stock updated for {len(found_ids)} products. {len(zero_held_back)} products that are in stock "
                f"now are missing from this sheet, so they were NOT set to 0. If this was the full stock file, "
                f"confirm to set them to 0."
            )
        return result

    except Exception as e:
        import traceback
        logging.error(f"Stock Process Error: {e}\n{traceback.format_exc()}")
        raise e

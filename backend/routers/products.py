import os
import io
import uuid
import logging
import re
from datetime import datetime, timezone
from typing import List, Optional

import pandas as pd
import cloudinary.api

from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks, File, UploadFile, Body, Request

from ..database import db
from ..models import Product, ProductCreate, SyncFolderRequest, User
from ..dependencies import get_current_user, get_admin_user, get_super_admin_user
from ..services.cache import _cache_get, _cache_set, invalidate_products_cache
from ..services.image_service import resolve_image_path, delete_cloudinary_image, background_process_bulk_upload, background_sync_local_folder
from ..services.email_service import send_new_product_email
from ..config import (
    _ALLOWED_ZIP_TYPES, _ALLOWED_EXCEL_TYPES, _MAX_EXCEL_SIZE, _MAX_ZIP_SIZE,
    _MAX_IMAGE_SIZE, _ALLOWED_IMAGE_TYPES, _validate_upload, UPLOAD_DIR,
    COLOR_CODE_MAP, COLOR_MAP, COMMON_COLORS, get_color_hex
)

router = APIRouter()


async def notify_registered_distributors_restock(product_id: str, product_name: str, stock_qty: int, price: float):
    """Send restock WhatsApp only to distributors who clicked Notify Me for this product."""
    from ..interakt_service import interakt_service
    try:
        registrations = await db.stock_notifications.find(
            {"product_id": product_id},
            {"_id": 0, "user_id": 1, "phone": 1, "name": 1}
        ).to_list(None)

        if not registrations:
            logging.info(f"No restock registrations for product {product_id} ({product_name})")
            return

        for reg in registrations:
            phone = reg.get('phone')
            if phone:
                interakt_service.send_restock(
                    phone=phone,
                    customer_name=reg.get('name', 'Distributor'),
                    product_name=product_name,
                    stock_qty=stock_qty,
                    price=price
                )

        await db.stock_notifications.delete_many({"product_id": product_id})
        logging.info(f"Restock alerts sent to {len(registrations)} distributors for: {product_name}")
    except Exception as e:
        logging.error(f"Restock notification failed: {e}")


@router.post("/products/{product_id}/notify-me")
async def toggle_notify_me(product_id: str, current_user: User = Depends(get_current_user)):
    """Register or unregister the current distributor for a restock notification."""
    existing = await db.stock_notifications.find_one({"product_id": product_id, "user_id": current_user.id})
    if existing:
        await db.stock_notifications.delete_one({"product_id": product_id, "user_id": current_user.id})
        return {"registered": False}
    product = await db.products.find_one({"id": product_id}, {"_id": 0, "stock": 1})
    if product and product.get("stock", 0) > 0:
        raise HTTPException(status_code=400, detail="Product is already in stock")
    await db.stock_notifications.insert_one({
        "product_id": product_id,
        "user_id": current_user.id,
        "phone": current_user.phone,
        "name": current_user.name,
        "created_at": datetime.utcnow()
    })
    return {"registered": True}


@router.get("/products/notify-me/my-registrations")
async def get_my_notify_registrations(current_user: User = Depends(get_current_user)):
    """Return list of product IDs the current user is registered to be notified for."""
    registrations = await db.stock_notifications.find(
        {"user_id": current_user.id},
        {"_id": 0, "product_id": 1}
    ).to_list(None)
    return [r["product_id"] for r in registrations]


@router.get("/products/{product_id}/notify-me/status")
async def get_notify_me_status(product_id: str, current_user: User = Depends(get_current_user)):
    """Check if the current user is registered for a restock notification on this product."""
    existing = await db.stock_notifications.find_one({"product_id": product_id, "user_id": current_user.id})
    return {"registered": bool(existing)}


@router.post("/products", response_model=Product)
async def create_product(
    product_data: ProductCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_admin_user)
):
    data = product_data.model_dump()

    # Auto-distribute stock across colors
    total_stock = data.get('stock', 0)
    colors = data.get('colors', [])
    if colors and total_stock > 0:
        n = len(colors)
        base = total_stock // n
        rem = total_stock % n
        for idx, c in enumerate(colors):
            c['stock'] = base + (1 if idx < rem else 0)

    product = Product(**data)
    doc = product.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    await db.products.insert_one(doc)
    invalidate_products_cache()

    # Trigger Email Notification in Background
    background_tasks.add_task(send_new_product_email, product)

    return product


@router.get("/products/emergency-cleanup-v5")
async def emergency_cleanup_v5(current_user: User = Depends(get_super_admin_user)):
    """
    Smart Inventory Cleanup V5:
    1. Replaces shorthands (Bpnk, Lpnk, PNK) with full names (BLUSH PINK, LIGHT PINK, PINK).
    2. Merges stock if duplicates exist.
    3. Removes "Standard" colors.
    4. Recalculates total product stock.
    """
    logging.info("SMART CLEANUP V5 TRIGGERED")

    # Mapping for merging
    SHORTHAND_MAP = {
        "BPNK": "BLUSH PINK", "LPNK": "LIGHT PINK", "PNK": "PINK",
        "GRY": "GREY", "NBL": "NAVY BLUE", "RBL": "ROYAL BLUE",
        "RD": "RED", "BLK": "BLACK", "YLW": "YELLOW", "DGR": "DARK GREY"
    }

    products = await db.products.find({}).to_list(length=None)
    cleaned_count = 0
    merged_total = 0

    for p in products:
        colors = p.get('colors', [])
        if not colors: continue

        new_colors_dict = {}  # Target Name -> Color Object
        changed = False

        for c in colors:
            raw_name = str(c.get('name', '')).strip()
            up_name = raw_name.upper()

            # 1. Skip Standard/Empty
            if up_name in ["STANDARD", ""]:
                changed = True
                continue

            # 2. Determine proper name
            target_name = SHORTHAND_MAP.get(up_name, up_name)
            target_name = " ".join(target_name.upper().split())

            if target_name not in new_colors_dict:
                # First time seeing this target name
                c['name'] = target_name  # Ensure it uses the full name
                new_colors_dict[target_name] = c
                if target_name != raw_name: changed = True
            else:
                # Duplicate! Merge stock
                existing = new_colors_dict[target_name]
                old_stock = int(existing.get('stock', 0))
                add_stock = int(c.get('stock', 0))
                existing['stock'] = old_stock + add_stock
                changed = True
                merged_total += 1

        if changed:
            final_colors = list(new_colors_dict.values())
            # Recalculate total stock from colors
            total_stock = sum(int(c.get('stock', 0)) for c in final_colors)

            await db.products.update_one(
                {"id": p['id']},
                {"$set": {"colors": final_colors, "stock": total_stock}}
            )
            cleaned_count += 1

    msg = f"Smart Cleanup Complete! Processed {len(products)} products. Fixed {cleaned_count} products and merged {merged_total} duplicates."
    logging.info(msg)
    return {"success": True, "message": msg}


@router.get("/products/emergency-cleanup-v4")
async def emergency_cleanup_v4(current_user: User = Depends(get_super_admin_user)):
    return await emergency_cleanup_v5(current_user)


@router.get("/products")
async def get_products(
    category: Optional[str] = None,
    sub_category: Optional[str] = None,
    is_upcoming: Optional[bool] = None,
    is_featured: Optional[bool] = None,
    is_new: Optional[bool] = None,
    search: Optional[str] = None,
    include_out_of_stock: Optional[bool] = False
):
    cache_key = f"{category}|{sub_category}|{is_upcoming}|{is_featured}|{is_new}|{search}|{include_out_of_stock}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    try:
        from typing import Any
        query: dict[str, Any] = {}
        if category:
            if str(category).lower() in ['luggage', 'travelling-bag']:
                query['category'] = {"$in": ['luggage', 'travelling-bag']}
            else:
                query['category'] = category
        if sub_category: query['sub_category'] = sub_category
        if is_upcoming is not None:
            if is_upcoming: query['is_upcoming'] = True
            else: query['is_upcoming'] = {"$ne": True}

        if is_featured is not None:
            if is_featured: query['is_featured'] = True
            else: query['is_featured'] = {"$ne": True}

        if is_new is not None:
            if is_new: query['is_new'] = True
            else: query['is_new'] = {"$ne": True}

        if not include_out_of_stock:
            query['stock'] = {"$gt": 0}

        if search:
            search_regex = {"$regex": re.escape(search), "$options": "i"}
            or_conditions = [
                {"name": search_regex},
                {"category": search_regex},
                {"sub_category": search_regex},
                {"sku": search_regex}
            ]

            # Map search term 'Luggage' to internal slug too
            if 'luggage' in str(search).lower():
                or_conditions.append({"category": "travelling-bag"})

            query["$or"] = or_conditions

        # Get products from DB
        raw_products = await db.products.find(query, {"_id": 0}).to_list(2000)

        cleaned_products = []
        for p in raw_products:
            try:
                # Ensure basic fields exist to prevent frontend crashes
                p['id'] = p.get('id', str(uuid.uuid4()))
                p['name'] = p.get('name', 'Unnamed Product')

                # Robust type casting for price and stock
                try: p['price'] = float(p.get('price', 0))
                except (ValueError, TypeError): p['price'] = 0.0

                try: p['stock'] = int(p.get('stock', 0))
                except (ValueError, TypeError): p['stock'] = 0

                p['images'] = p.get('images', [])
                if not isinstance(p['images'], list): p['images'] = []

                # Handle created_at carefully
                c_at = p.get('created_at')
                if isinstance(c_at, str):
                    try: p['created_at'] = datetime.fromisoformat(c_at.replace('Z', '+00:00'))
                    except: p['created_at'] = datetime.now(timezone.utc)
                elif not isinstance(c_at, datetime):
                    p['created_at'] = datetime.now(timezone.utc)

                # Ensure colors is a list
                if 'colors' not in p or not isinstance(p['colors'], list):
                    p['colors'] = []

                cleaned_products.append(p)
            except Exception as item_err:
                logging.warning(f"Skipping a messy product: {item_err}")
                continue

        # Custom Sorting: Products with images FIRST, then by stock level
        cleaned_products.sort(
            key=lambda x: (
                len(x.get('images', [])) > 0,
                x.get('stock', 0)
            ),
            reverse=True
        )

        _cache_set(cache_key, cleaned_products)
        return cleaned_products
    except Exception as e:
        logging.error(f"Global products error: {e}")
        return []


@router.get("/products/{product_id}", response_model=Product)
async def get_product(product_id: str):
    product = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    if isinstance(product['created_at'], str):
        product['created_at'] = datetime.fromisoformat(product['created_at'])
    return product


@router.put("/products/{product_id}", response_model=Product)
async def update_product(product_id: str, product_data: ProductCreate, background_tasks: BackgroundTasks, current_user: User = Depends(get_admin_user)):
    existing = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")

    update_data = product_data.model_dump()

    # NOTE: stock is NOT auto-distributed evenly across colors here. The admin edit
    # form only has a single Total Stock field with no per-color inputs, so blindly
    # splitting the total evenly on every save silently overwrote the real, ERP-synced
    # per-color breakdown any time a product was saved for an unrelated reason (e.g.
    # reordering images). Per-color stock is authoritative from the stock sync; this
    # endpoint only touches it if the submitted colors already carry their own values
    # (i.e. came from the existing product unchanged), which they do by default.

    # Detect removed images and wipe from Cloudinary
    existing_images = existing.get('images', [])
    new_images = update_data.get('images', [])
    removed_images = [img for img in existing_images if img not in new_images]
    for img in removed_images:
        delete_cloudinary_image(img)

    old_stock = int(existing.get('stock', 0))
    new_stock = int(update_data.get('stock', 0))

    await db.products.update_one({"id": product_id}, {"$set": update_data})
    invalidate_products_cache()

    # Notify registered distributors if product was out of stock and is now restocked
    if old_stock == 0 and new_stock > 0:
        background_tasks.add_task(
            notify_registered_distributors_restock,
            product_id,
            update_data.get('name', existing.get('name', 'Product')),
            new_stock,
            update_data.get('price', existing.get('price', 0))
        )

    updated = await db.products.find_one({"id": product_id}, {"_id": 0})
    if isinstance(updated['created_at'], str):
        updated['created_at'] = datetime.fromisoformat(updated['created_at'])
    return Product(**updated)


@router.post("/products/stock-update")
async def bulk_update_stock(
    file: UploadFile = File(...),
    dry_run: bool = False,
    scope: Optional[str] = None,
    allow_mass_zero: bool = False,
    current_user: User = Depends(get_admin_user)
):
    try:
        contents = await file.read()
        _validate_upload(contents, _ALLOWED_EXCEL_TYPES, _MAX_EXCEL_SIZE, file.content_type or "")

        # Read Excel using Pandas
        try:
            df = pd.read_excel(io.BytesIO(contents))
        except Exception as e:
            raise HTTPException(status_code=400, detail="Invalid Excel file. Please upload .xlsx")

        logging.info(f"Manual Stock Update via API by {current_user.email}")

        # Use simple, robust shared logic
        # Import lazily to avoid circular imports
        from .admin import process_stock_dataframe
        result = await process_stock_dataframe(df, admin_email=current_user.email, dry_run=dry_run, scope=scope,
                                              allow_mass_zero=allow_mass_zero)
        if not dry_run:
            invalidate_products_cache()
        return result

    except HTTPException as he:
        raise he
    except Exception as e:
        import traceback
        logging.error(f"Manual Stock Update Failed: {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Stock Update Failed: {str(e)}")


async def _update_prices_by_sku(df, sku_col, price_col, mrp_col, current_user):
    """Set the price of each product found by one of its colour SKUs.

    MRP comes from the sheet when given; otherwise it is recalculated from
    the product's discount so the admin product form (which derives price
    from MRP) keeps the same price on save.
    """
    updated, unchanged, not_found, invalid = [], 0, [], []
    seen_products = {}
    for row in df.to_dict('records'):
        sku = str(row.get(sku_col) or '').strip().upper()
        if not sku or sku == 'NAN':
            continue
        try:
            new_price = float(re.sub(r'[^0-9.]', '', str(row.get(price_col) or '')))
        except ValueError:
            new_price = 0
        try:
            sheet_mrp = float(re.sub(r'[^0-9.]', '', str(row.get(mrp_col) or ''))) if mrp_col else 0
        except ValueError:
            sheet_mrp = 0
        if new_price <= 0:
            invalid.append(sku)
            continue

        product = await db.products.find_one(
            {"$or": [{"colors.sku": {"$regex": f"^{re.escape(sku)}$", "$options": "i"}},
                     {"sku": {"$regex": f"^{re.escape(sku)}$", "$options": "i"}}]},
            {"_id": 0, "id": 1, "name": 1, "price": 1, "mrp": 1, "discount_percentage": 1, "special_discount": 1}
        )
        if not product:
            not_found.append(sku)
            continue
        if product["id"] in seen_products:
            continue  # other colours of the same product carry the same price
        seen_products[product["id"]] = new_price

        same_price = abs((product.get("price") or 0) - new_price) < 0.01
        same_mrp = sheet_mrp <= 0 or abs((product.get("mrp") or 0) - sheet_mrp) < 0.01
        if same_price and same_mrp:
            unchanged += 1
            continue

        discount = (product.get("discount_percentage") or 0) + (product.get("special_discount") or 0)
        update = {"price": new_price}
        if sheet_mrp > 0:
            update["mrp"] = sheet_mrp
        elif 0 < discount < 100:
            factor = 1 - discount / 100
            mrp = round(new_price / factor)
            update["mrp"] = mrp if round(mrp * factor) == round(new_price) else round(new_price / factor, 2)
        await db.products.update_one({"id": product["id"]}, {"$set": update})
        updated.append({"name": product.get("name"), "old_price": product.get("price"), "new_price": new_price})

    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "bulk_price_update_by_sku",
        "details": updated,
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    invalidate_products_cache()
    msg = f"Updated {len(updated)} products, {unchanged} already correct."
    if not_found:
        msg += f" {len(not_found)} codes not found: {', '.join(not_found[:10])}{'...' if len(not_found) > 10 else ''}."
    if invalid:
        msg += f" {len(invalid)} rows skipped (no valid price)."
    return {"message": msg, "updated": updated, "not_found": not_found}


@router.post("/products/price-update")
async def bulk_update_prices(
    file: UploadFile = File(...),
    current_user: User = Depends(get_super_admin_user)
):
    try:
        contents = await file.read()
        _validate_upload(contents, _ALLOWED_EXCEL_TYPES, _MAX_EXCEL_SIZE, file.content_type or "")
        df = pd.read_excel(io.BytesIO(contents))

        def normalize(s):
            return str(s).strip().upper().replace(' ', '').replace('_', '').replace('-', '')

        cols = {normalize(c): c for c in df.columns}

        def get_col(options):
            for opt in options:
                n_opt = normalize(opt)
                if n_opt in cols: return cols[n_opt]
            return None

        # Exact mode: rows identified by item code (SKU / INV), price set per product
        sku_col = get_col(['SKU', 'INV', 'ITEM CODE', 'ITEMCODE'])
        exact_price_col = get_col(['NEW PRICE', 'NET PRICE', 'PRICE'])
        if sku_col and exact_price_col:
            sku_mrp_col = get_col(['MRP', 'M.R.P', 'PRINT MRP', 'MRP PRICE'])
            return await _update_prices_by_sku(df, sku_col, exact_price_col, sku_mrp_col, current_user)

        # Headers logic based on user's manual price list format
        group_col = get_col(['NAME', 'PRODUCT NAME', 'PRODUCT', 'DESIGN GROUP', 'DESIGNGROUP', 'DESIGN', 'GROUP', 'MODEL', 'PARTICULARS'])
        cat_col = get_col(['CATEGORY', 'CAT', 'NAME_OF_GROUP'])
        sub_cat_col = get_col(['SUB CATEGORY', 'SUB_CATEGORY', 'SUBCATEGORY', 'SUB CAT'])
        mrp_col = get_col(['MRP', 'M.R.P', 'PRICE', 'RATE', 'PRINT MRP', 'MRP PRICE'])
        net_price_col = get_col(['NEW PRICE', 'NET PRICE', 'DISTRIBUTOR PRICE', 'DEALER PRICE', 'RATE', 'PRICE'])

        if not group_col or (not mrp_col and not net_price_col):
            raise HTTPException(status_code=400, detail="Excel must have columns for 'Product Name'/'Design Group' and either 'MRP' or 'New Price'.")

        updated_count = 0
        records = df.to_dict('records')
        logging.info(f"Processing {len(records)} rows for Bulk Price Update")
        for row in records:
            group = str(row.get(group_col) or '').strip()
            if not group or group.upper() == 'NAN': continue

            try:
                raw_mrp = str(row.get(mrp_col) or '0')
                clean_mrp = re.sub(r'[^0-9.]', '', raw_mrp)
                new_mrp = float(clean_mrp) if clean_mrp else 0
            except:
                new_mrp = 0

            try:
                raw_net = str(row.get(net_price_col) or '0')
                clean_net = re.sub(r'[^0-9.]', '', raw_net)
                new_price = float(clean_net) if clean_net else 0
            except:
                new_price = 0

            # If net price is not provided, calculate it from MRP (67.75% discount)
            if new_price <= 0 and new_mrp > 0:
                new_price = round(new_mrp * (1 - 67.75/100))

            if new_price <= 0 and new_mrp <= 0: continue

            # Query construction
            search_terms = re.split(r'[/+,]', group)
            search_regex = "|".join([re.escape(t.strip()) for t in search_terms if t.strip()])

            if not search_regex: continue

            query = {
                "$or": [
                    {"design_group": {"$regex": search_regex, "$options": "i"}},
                    {"name": {"$regex": search_regex, "$options": "i"}}
                ]
            }

            # Optional refinement by category/sub-category if columns are found
            cat = str(row.get(cat_col) or '').strip()
            if cat and cat.upper() != 'NAN':
                if cat.upper() in ['BACKPACK', 'BACKPACKS']: query['category'] = 'backpacks'
                elif cat.upper() in ['LUGGAGE', 'TRAVELLING BAG', 'TRAVEL', 'TRAVEL BAGS', 'TRAVELLING-BAG']:
                    query['category'] = 'travelling-bag'
                elif cat.upper() in ['ACCESSORIES', 'ACCESSORY']: query['category'] = 'accessories'

            sub_cat = str(row.get(sub_cat_col) or '').strip()
            if sub_cat and sub_cat.upper() != 'NAN':
                query['sub_category'] = {"$regex": f"^{re.escape(sub_cat)}$", "$options": "i"}

            logging.info(f"Price Update Query: {query} -> New MRP: {new_mrp}, New Price: {new_price}")
            update = {"price": new_price}
            if new_mrp > 0:
                update["mrp"] = new_mrp
            res = await db.products.update_many(query, {"$set": update})
            updated_count += res.modified_count
            if res.modified_count > 0:
                logging.info(f"   Updated {res.modified_count} products for group '{group}'")
            else:
                logging.warning(f"   No products matched for group '{group}' with query {query}")

        logging.info(f"Bulk Price Update Finished. Total updated: {updated_count}")
        return {"message": f"Successfully updated prices for {updated_count} products across matching design groups."}

    except HTTPException as he: raise he
    except Exception as e:
        import traceback
        logging.info(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Price Update Failed: {str(e)}")


@router.delete("/products/reset")
async def reset_products(current_user: User = Depends(get_admin_user)):
    try:
        # 1. Delete all images in the 'priority_bags_products' folder
        try:
            cloudinary.api.delete_resources_by_prefix("priority_bags_products")
            logging.info("Wiped all Cloudinary images in 'priority_bags_products'")
        except Exception as c_err:
            logging.error(f"Failed to wipe Cloudinary folder: {c_err}")

        # 2. Delete DB records
        await db.products.delete_many({})
        return {"message": "All products and remote images deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Reset failed: {str(e)}")


@router.delete("/products/{product_id}")
async def delete_product(product_id: str, current_user: User = Depends(get_admin_user)):
    # 1. Fetch the product to get image URLs
    product = await db.products.find_one({"id": product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    # 2. Delete images from Cloudinary
    images = product.get('images', [])
    if images:
        for img_url in images:
            delete_cloudinary_image(img_url)

    # 3. Delete from Database
    await db.products.delete_one({"id": product_id})
    invalidate_products_cache()
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "product_deleted",
        "target_id": product_id,
        "target_name": product.get("name", ""),
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {"message": "Product and associated images deleted successfully"}


@router.post("/products/bulk-delete")
async def bulk_delete_products(product_ids: List[str], current_user: User = Depends(get_admin_user)):
    if not product_ids:
        return {"message": "No products selected"}

    # 1. Fetch all products to get their image URLs
    cursor = db.products.find({"id": {"$in": product_ids}})
    found_products = await cursor.to_list(length=len(product_ids))

    # 2. Delete all images from Cloudinary
    for product in found_products:
        images = product.get('images', [])
        if images:
            for img_url in images:
                delete_cloudinary_image(img_url)

    # 3. Delete from Database
    result = await db.products.delete_many({"id": {"$in": product_ids}})
    invalidate_products_cache()
    return {"message": f"Successfully deleted {result.deleted_count} products"}


@router.delete("/products/{product_id}/image")
async def delete_product_image(product_id: str, image_url: str, current_user: User = Depends(get_admin_user)):
    product = await db.products.find_one({"id": product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    # 1. Remove from DB list
    images = product.get('images', [])
    if image_url in images:
        await db.products.update_one(
            {"id": product_id},
            {"$pull": {"images": image_url}}
        )
        # 2. Delete from Cloudinary
        delete_cloudinary_image(image_url)
        return {"message": "Image deleted from product and Cloudinary"}

    raise HTTPException(status_code=400, detail="Image not found in product")


@router.post("/products/bulk-image-upload")
async def bulk_image_upload(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    current_user: User = Depends(get_admin_user)
):
    # Temp Paths
    file_id = str(uuid.uuid4())
    zip_path = UPLOAD_DIR / f"{file_id}.zip"
    extract_path = UPLOAD_DIR / file_id

    try:
        # Validate before saving to disk
        content = await file.read()
        _validate_upload(content, _ALLOWED_ZIP_TYPES, _MAX_ZIP_SIZE, file.content_type or "")

        # 1. Save Zip Locally Temp
        with open(zip_path, "wb") as f:
            f.write(content)

        # 2. Add to Background Tasks
        background_tasks.add_task(background_process_bulk_upload, zip_path, extract_path, file.filename)

        return {
            "message": "Bulk Upload Started. You will receive a WhatsApp notification when complete.",
            "errors": []
        }

    except Exception as e:
        # Cleanup on immediate fail
        import os as _os
        if _os.path.exists(zip_path): _os.remove(zip_path)
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/products/sync-local-images")
async def sync_local_images(req: SyncFolderRequest, background_tasks: BackgroundTasks, current_user: User = Depends(get_admin_user)):
    # Robust Cleaning
    raw_path = req.folder_path
    # 1. Strip whitespace
    s1 = raw_path.strip()
    # 2. Strip surrounding quotes (both types)
    s2 = s1.strip('"').strip("'")
    # 3. Strip whitespace again (in case quotes had spaces inside)
    clean_path = s2.strip()

    # 4. Normalize slashes for Windows
    clean_path = os.path.normpath(clean_path)

    logging.info(f"Sync Request | Raw: '{raw_path}' | Final: '{clean_path}'")

    if not os.path.exists(clean_path):
        logging.error(f"Path check failed for: {repr(clean_path)}")

        # Debug: List parent directory to see what IS there
        parent = os.path.dirname(clean_path)
        base = os.path.basename(clean_path)
        suggestions = []
        msg_extra = ""

        if os.path.exists(parent):
            try:
                available = os.listdir(parent)
                # Find close matches
                from difflib import get_close_matches
                matches = get_close_matches(base, available, n=3, cutoff=0.6)
                if matches:
                    suggestions = matches
                    msg_extra = f"\nDid you mean: {', '.join(matches)}?"
                else:
                    msg_extra = f"\nParent '{os.path.basename(parent)}' contents: {available[:5]}..."
            except: pass

        raise HTTPException(
            status_code=400,
            detail=f"Path not found on server:\n'{clean_path}'\n(Raw: {len(raw_path)} chars){msg_extra}"
        )

    background_tasks.add_task(background_sync_local_folder, clean_path)
    return {"message": f"Sync started for {clean_path}. Check WhatsApp for completion."}


@router.post("/products/import")
async def import_products_excel(file: UploadFile = File(...), current_user: User = Depends(get_admin_user)):
    try:
        content = await file.read()
        df = pd.read_excel(io.BytesIO(content))

        # Flexibly find column names
        cols = {str(c).strip().upper(): c for c in df.columns}
        def get_col(options, default=None):
            for opt in options:
                # Normalize: remove space, underscore, hyphen
                clean_opt = opt.upper().replace(' ', '').replace('_', '').replace('-', '')
                for k, original in cols.items():
                    clean_k = k.replace(' ', '').replace('_', '').replace('-', '')
                    if clean_opt == clean_k: return original
            return default

        # Priotitize DESIGN or PRODUCT NAME for grouping
        model_col = get_col(['PRODUCT NAME', 'ITEM NAME', 'PARTICULARS', 'PRODUCT MODEL', 'MODEL', 'ITEM CODE'])
        # Also look specifically for DESIGN column for design_group field
        design_col_explicit = get_col(['DESIGN', 'DESIGN NAME', 'SERIES', 'FASHION NAME'])

        if not model_col:
            # If still not found, try any column that might contain names
            potential_cols = [c for c in df.columns if 'NAME' in str(c).upper() or 'DESIGN' in str(c).upper()]
            if potential_cols: model_col = potential_cols[0]
            else: raise HTTPException(status_code=400, detail="Excel must have a name/model column (e.g., 'DESIGN' or 'PRODUCT NAME').")

        rate_col = get_col(['MRP', 'STD RATE', 'RATE', 'PRICE', 'AMOUNT'])
        stock_col = get_col(['STOCK', 'CLOSING QTY', 'QTY', 'QUANTITY', 'CLOSING BALANCE', 'BALANCE'])
        color_col = get_col(['COLOR NAME', 'COLOUR', 'COLOR', 'SHADE', 'VARIANT'])
        barcode_col = get_col(['SKU', 'BARCODE', 'ITEM CODE'])
        dept_col = get_col(['CATEGORY', 'DEPARTMENT', 'DEPT'])
        group_col = get_col(['SUB CATEGORY', 'SUB-CATEGORY', 'GROUP', 'NAME OF GROUP', 'STOCK GROUP', 'ITEM GROUP', 'PARENT GROUP'])
        item_name_col = get_col(['PRODUCT NAME', 'ITEM NAME', 'PARTICULARS']) or model_col

        images_col = get_col(['IMAGES', 'PHOTOS', 'IMAGE LINKS', 'IMAGE URLS'])
        discount_col = get_col(['DISCOUNT', 'DISCOUNT %', 'DISCOUNT PERCENTAGE'])

        # Technical columns for features
        material_col = get_col(['MAIN MATERIAL', 'MATERIAL'])
        dim_col = get_col(['DIMENTION(L W D)', 'DIMENSION', 'SIZE'])
        comp_col = get_col(['POCKET COMPARTMENT', 'POCKETS'])
        mc_col = get_col(['MAIN COMPARTMENT'])
        laptop_col = get_col(['LAPTOP COMPARTMENT', 'LAPTOP SPACE'])
        rain_cover_col = get_col(['RAIN COVER'])
        height_col = get_col(['HEIGHT', 'HEIGHT (IN)'])
        liter_col = get_col(['LITER CAPACITY', 'LITERS'])

        # Flags
        is_new_col = get_col(['IS NEW ARRIVAL', 'NEW ARRIVAL', 'IS NEW'])
        is_featured_col = get_col(['IS BEST SELLER', 'BEST SELLER', 'IS FEATURED'])
        is_upcoming_col = get_col(['IS UPCOMING', 'UPCOMING'])

        def get_category_slug(dept, group, name):
            combined = f"{str(dept or '')} {str(group or '')} {str(name or '')}".upper()
            if any(k in combined for k in ['BACKPACK', 'COLLEGE', 'SCHOOL', 'BAG PACK']): return 'backpacks'
            if any(k in combined for k in ['DUFFLE', 'DUFFEL', 'GYM']): return 'duffle-bags'
            if any(k in combined for k in ['TRAVEL', 'TROLLEY', 'LUGGAGE']): return 'travelling-bag'
            if any(k in combined for k in ['OFFICE', 'LAPTOP', 'PROFESSIONAL', 'MESSENGER', 'BRIEFCASE']): return 'office-bags'
            if any(k in combined for k in ['LUNCH', 'TIFFIN']): return 'lunch-bags'

            # Fallback: Use explicit Excel category if available
            if dept and str(dept).strip() and str(dept).lower() not in ('nan', 'none', ''):
                return str(dept).strip().lower().replace(' ', '-')
            if group and str(group).strip() and str(group).lower() not in ('nan', 'none', ''):
                return str(group).strip().lower().replace(' ', '-')

            return 'backpacks'  # Default

        products_upserted = 0

        # Pre-process DF to extract colors from ITEM_NAME if they aren't in a separate column
        common_colors = [
            'PINK', 'TURQUOISE BLUE', 'TURQOISE BLUE', 'RED', 'DARK GREY', 'NAVY BLUE',
            'ROYAL BLUE', 'YELLOW', 'BLACK', 'DARK GREEN', 'MINT GREEN', 'LIGHT PINK',
            'LAVENDER', 'BEIGE', 'ARCTIC BLUE', 'SKY BLUE', 'AIRPORT BLUE', 'BLUSH PINK',
            'NEON ORANGE', 'NEON GREEN', 'LIGHT PARROT GREEN', 'LIGHT GREY',
            'FUTURE DUSK', 'LIGHT FUTURE DUSK', 'PLUM', 'MAROON', 'BROWN',
            'MUD BROWN', 'GREY', 'WHITE', 'OLIVE', 'TAN', 'ORANGE', 'PURPLE',
            'CREAM', 'STANDARD'
        ]

        def extract_info(row):
            full_name = ""
            if item_name_col:
                full_name = str(row.get(item_name_col, '')).strip()
                # User Request: Append Sub-Category to Name
                if group_col and pd.notnull(row.get(group_col)):
                    sub_cat = str(row.get(group_col, '')).strip()
                    # specific check to avoid "Laptop Bag Laptop Bag"
                    if sub_cat and sub_cat.upper() not in full_name.upper():
                        full_name = f"{full_name} {sub_cat}".strip()
            else:
                # Fallback: Construct name from Categories
                p_group = str(row.get(group_col, '')).strip()
                p_cat3 = str(row.get('cat3_col', '') if 'cat3_col' in locals() else '').strip()
                p_dept = str(row.get(dept_col, '')).strip()
                full_name = f"{p_group} {p_cat3} {p_dept}".strip()

            base_name = full_name
            detected_color = 'Standard'

            name_upper = full_name.upper()

            # Check for common full-name colors (BLACK, NAVY BLUE) at end
            color_found = False
            for color in sorted(common_colors, key=len, reverse=True):
                if name_upper.endswith(f" {color}"):
                    detected_color = color.capitalize()
                    base_name = full_name[:-len(color)].strip()  # STRIP IT
                    color_found = True
                    break

            # Check for 3-4 Letter Suffixes (LPNK, BPNK) if no standard color found
            if not color_found:
                parts = full_name.split()
                if len(parts) > 1:
                    last_word = parts[-1].strip().upper()
                    # If it's a known code or 3-4 uppercase letters
                    if last_word in COLOR_CODE_MAP:
                        detected_color = COLOR_CODE_MAP[last_word]
                        base_name = " ".join(parts[:-1]).strip()
                    elif last_word.isupper() and 3 <= len(last_word) <= 4 and last_word.isalpha() and last_word not in ['BAG', 'PACK', 'KIT', 'SET', 'BOX', 'NEW', 'PRO', 'MAX']:
                        detected_color = last_word
                        base_name = " ".join(parts[:-1]).strip()

            # If color column exists (Category 6), use it OVERRIDE
            if color_col and pd.notnull(row.get(color_col)):
                raw_color = str(row.get(color_col)).strip().upper()
                mapped_parts = []
                for part in raw_color.replace('/', '+').split('+'):
                    part = part.strip()
                    mapped_parts.append(COLOR_CODE_MAP.get(part, part.capitalize()))
                detected_color = "+".join(mapped_parts)

            # Normalize Base Name to title case to avoid "Bag" vs "bag" duplicates
            grouping_key = " ".join(base_name.upper().split())

            # Preserve a "Pretty" version for display
            pretty_name = " ".join([p.capitalize() for p in base_name.split()])

            return pd.Series([grouping_key, detected_color, pretty_name])

        # Create temporary columns for grouping
        df[['_grouping_key', '_extracted_color', '_pretty_name']] = df.apply(extract_info, axis=1)

        # Group by the normalized key (Case-Insensitive)
        grouped = df.groupby('_grouping_key')

        for group_key, group in grouped:
            if not group_key or str(group_key).strip() == "": continue

            first_row = group.iloc[0]
            model_name = first_row.get('_pretty_name', group_key)
            colors_dict = {}  # Name -> Color Object
            total_stock = 0

            for _, row in group.iterrows():
                color_name = str(row['_extracted_color']).strip().upper()
                if not color_name: color_name = "STANDARD"

                # Enhanced Hex Lookup: Handle single or first of multi-color
                hex_code = get_color_hex(color_name)

                qty = 0
                if stock_col:
                    try:
                        raw_stock = str(row.get(stock_col, '0'))
                        clean_stock = re.sub(r'[^0-9.]', '', raw_stock)
                        qty = int(float(clean_stock))
                    except: qty = 0

                total_stock += qty

                if color_name not in colors_dict:
                    colors_dict[color_name] = {
                        "name": color_name,
                        "hex": hex_code,
                        "sku": str(row.get(barcode_col, '')) if barcode_col else f"{model_name}-{color_name}",
                        "image": "",
                        "stock": qty
                    }
                else:
                    # Aggregate stock for duplicate color entries in Excel
                    colors_dict[color_name]['stock'] += qty

            colors = list(colors_dict.values())

            # Re-calculate total from the aggregated colors
            total_stock = sum(c['stock'] for c in colors)

            # Extract price (MRP)
            price_val = 0
            if rate_col:
                try:
                    raw_price = str(first_row.get(rate_col, '0'))
                    clean_price = re.sub(r'[^0-9.]', '', raw_price)
                    price_val = float(clean_price)
                except: pass

            # Get discount from Excel if provided, otherwise 0
            discount_pct = 0
            if discount_col and pd.notnull(first_row.get(discount_col)):
                try:
                    discount_pct = float(first_row.get(discount_col, 0))
                except: pass

            # Build features from tech columns
            features = []
            def add_feature(label, raw_val):
                if pd.notnull(raw_val):
                    s_val = str(raw_val).strip()
                    if s_val and s_val.lower() not in ('nan', 'none', '-', 'null', 'n/a', '.', 'false', '0'):
                        features.append(f"{label}: {s_val}")

            if material_col: add_feature("Material", first_row.get(material_col))
            if dim_col: add_feature("Size", first_row.get(dim_col))
            if comp_col: add_feature("Compartments", first_row.get(comp_col))
            if laptop_col: add_feature("Laptop Space", first_row.get(laptop_col))
            if mc_col: add_feature("Main Compartment", first_row.get(mc_col))
            if rain_cover_col: add_feature("Rain Cover", first_row.get(rain_cover_col))
            if height_col: add_feature("Height", first_row.get(height_col))

            # Flags parsing
            def parse_bool(val):
                if pd.isna(val): return False
                s = str(val).strip().upper()
                return s in ['YES', 'TRUE', '1', 'Y', 'YES ARRIVAL', 'BEST SELLER']

            is_new = parse_bool(first_row.get(is_new_col)) if is_new_col else True
            is_featured = parse_bool(first_row.get(is_featured_col)) if is_featured_col else False
            is_upcoming = parse_bool(first_row.get(is_upcoming_col)) if is_upcoming_col else False

            effective_price = price_val - (price_val * discount_pct / 100)

            # Extract Images (including Network Paths)
            final_images = []
            if images_col and pd.notnull(first_row.get(images_col)):
                raw_img_path = str(first_row.get(images_col)).strip()
                logging.info(f"Processing images for {model_name}: {raw_img_path}")
                final_images = await resolve_image_path(raw_img_path)

            # Clean Sub-Category (Strip " Bag" suffix for consistency)
            def clean_sub_cat(val):
                if pd.isna(val): return "College"
                s = str(val).strip().upper()
                if not s or s.lower() in ('nan', 'none', ''): return "College"

                # USER REQUEST: "REMOVE HARD LUGGAGE AND PUT TRAVELLING baG"
                if "HARD LUGGAGE" in s:
                    return "Travelling Bag"

                res = re.sub(r'(?i)\s+bags?$', '', s)
                return " ".join([p.capitalize() for p in res.split()])

            product_data = {
                "name": str(model_name).strip(),
                "description": "",
                "category": get_category_slug(first_row.get(dept_col), first_row.get(group_col), model_name),
                "sub_category": clean_sub_cat(first_row.get(group_col)),
                "design_group": str(first_row.get(design_col_explicit, first_row.get(group_col, 'College Bags'))).strip(),
                "colors": colors,
                "mrp": round(price_val),
                "price": round(effective_price),
                "discount_percentage": discount_pct,
                "stock": total_stock,
                "availability": "In Stock" if total_stock > 0 else "Out of Stock",
                "images": final_images,
                "features": features,
                "liter_capacity": str(first_row.get(liter_col)).strip() if liter_col and pd.notnull(first_row.get(liter_col)) and str(first_row.get(liter_col)).strip().lower() not in ('nan', 'none', '', '-', 'null', '0') else '',
                "is_featured": is_featured,
                "is_upcoming": is_upcoming,
                "is_new": is_new,
                "created_at": datetime.now(timezone.utc)
            }

            # SAFEGUARD: Don't overwrite existing images with empty list if Excel has no images
            if not final_images:
                del product_data['images']

            await db.products.update_one(
                {"name": product_data["name"]},  # Fix: Key by Unique Name, NOT Design Group (which is shared)
                {"$set": product_data, "$setOnInsert": {"id": str(uuid.uuid4())}},
                upsert=True
            )
            products_upserted += 1

        return {"success": True, "message": f"Successfully imported {products_upserted} Priority products."}
    except Exception as e:
        import traceback
        logging.error(f"Import Error: {str(e)}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Import failed: {str(e)}")


@router.post("/upload")
async def upload_image(file: UploadFile = File(...), current_user: User = Depends(get_admin_user)):
    try:
        logging.info(f"Upload request from user: {current_user.email} (role: {current_user.role})")
        logging.info(f"   File: {file.filename}, Content-Type: {file.content_type}")

        # Read content first (to reuse for both Cloudinary or Local)
        content = await file.read()
        _validate_upload(content, _ALLOWED_IMAGE_TYPES, _MAX_IMAGE_SIZE, file.content_type or "")

        # Try Cloudinary upload
        if os.environ.get('CLOUDINARY_API_KEY'):
            import cloudinary.uploader
            upload_result = cloudinary.uploader.upload(content)
            url = upload_result.get("secure_url")
            logging.info(f"   Cloudinary upload success: {url}")
            return {"url": url}

        # Local upload (Fallback)
        file_extension = os.path.splitext(file.filename)[1]
        new_filename = f"{uuid.uuid4()}{file_extension}"
        file_path = UPLOAD_DIR / new_filename

        logging.info(f"   Saving locally (Fallback): {file_path}")

        with open(file_path, "wb") as buffer:
            buffer.write(content)

        url = f"/uploads/{new_filename}"
        return {"url": url}
    except Exception as e:
        logging.error(f"Upload failed: {str(e)}")
        import traceback
        logging.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Upload failed: {str(e)}")


@router.post("/fetch-external")
async def fetch_external_image(data: dict = Body(...), current_user: User = Depends(get_admin_user)):
    logging.info(f"Incoming manual fetch request for URL: {data.get('url')}")
    url = data.get('url')
    if not url:
        raise HTTPException(status_code=400, detail="URL is required")

    urls = await resolve_image_path(url)
    if not urls:
        raise HTTPException(status_code=400, detail="Could not resolve any images from the provided path")

    return {"url": ",".join(urls)}

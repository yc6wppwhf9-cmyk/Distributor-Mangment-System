import io
from datetime import datetime
from typing import Optional

import pandas as pd

from fastapi import APIRouter, HTTPException, Depends, File, UploadFile
from fastapi.responses import StreamingResponse

from ..database import db
from ..models import User
from ..dependencies import get_current_user, get_admin_user

router = APIRouter()


@router.get("/orders/export")
@router.get("/reports/orders/excel")
async def export_orders_excel(
    start: Optional[str] = None,
    end: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    try:
        query = {}
        if current_user.role == "distributor":
            query['user_id'] = current_user.id

        # Date Filter Logic
        if start or end:
            date_query = {}
            if start:
                try:
                    start_dt = datetime.fromisoformat(start)
                    date_query["$gte"] = start_dt
                except:
                    date_query["$gte"] = start
            if end:
                try:
                    end_dt = datetime.fromisoformat(end)
                    # If it's just a date, make it end of day
                    if len(end) <= 10:
                        end_dt = end_dt.replace(hour=23, minute=59, second=59)
                    date_query["$lte"] = end_dt
                except:
                    date_query["$lte"] = end

            if date_query:
                query["created_at"] = date_query

        orders = await db.orders.find(query, {"_id": 0}).sort("created_at", -1).to_list(2000)

        # Pre-fetch products for name lookup
        products = await db.products.find({}, {"id": 1, "name": 1}).to_list(10000)
        product_map = {p['id']: p.get('name', 'Unknown') for p in products}

        export_data = []
        for order in orders:
            # Aggregation: The user doesn't want Color or Design Group in the Excel.
            aggregated_items = {}
            for item in order.get('items', []):
                pid = item.get('product_id')
                if not pid: continue

                if pid not in aggregated_items:
                    aggregated_items[pid] = {
                        "name": product_map.get(pid, item.get('product_name', 'Unknown Article')),
                        "quantity": 0,
                        "total_amount": 0
                    }

                aggregated_items[pid]["quantity"] += item.get('quantity', 0)
                aggregated_items[pid]["total_amount"] += (item.get('price', 0) * item.get('quantity', 0))

            for pid, i_data in aggregated_items.items():
                # Date Formatting Fix
                order_date = order.get('created_at')
                if isinstance(order_date, datetime):
                    date_str = order_date.strftime('%d-%m-%Y')
                elif isinstance(order_date, str):
                    date_str = order_date.split('T')[0]
                else:
                    date_str = str(order_date)

                export_data.append({
                    "Order Number": order.get('order_number'),
                    "Date": date_str,
                    "Distributor Name": order.get('user_name'),
                    "Product Name": i_data["name"],
                    "Qty": i_data["quantity"],
                    "Total Amount": round(i_data["total_amount"]),
                    "Status": order.get('status', 'processing').upper()
                })

        if not export_data:
            # Create a blank row if no data
            export_data.append({
                "Order Number": "No data", "Date": "-", "Distributor Name": "-",
                "Product Name": "-", "Qty": 0, "Total Amount": 0, "Status": "-"
            })

        df = pd.DataFrame(export_data)
        output = io.BytesIO()
        with pd.ExcelWriter(output, engine='openpyxl') as writer:
            df.to_excel(writer, index=False, sheet_name='Orders')

        output.seek(0)
        filename = f"Priority_Orders_{datetime.now().strftime('%Y%m%d')}.xlsx"

        return StreamingResponse(
            output,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f"attachment; filename={filename}"}
        )
    except Exception as e:
        import traceback
        import logging
        logging.error(f"Export Error: {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/reports/products/template")
async def download_product_template(current_user: User = Depends(get_admin_user)):
    data = {
        'PRODUCT NAME': ['Infinity Backpack', 'Classic Duffel'],
        'MRP': [2499, 1899],
        'CATEGORY': ['Backpacks', 'Duffle Bags'],
        'GROUP': ['College Bags', 'Travel'],
        'STOCK': [100, 50],
        'COLOR NAME': ['Black', 'Blue'],
        'IMAGE URLS': ['https://example.com/img1.jpg, https://example.com/img2.jpg', ''],
        'MAIN MATERIAL': ['Polyester', 'Nylon'],
        'DIMENSION': ['18x12x8', '20x10x10'],
        'HEIGHT': ['18', '20'],
        'LITER CAPACITY': ['35L', '45L'],
        'MAIN COMPARTMENT': ['2', '1'],
        'POCKET COMPARTMENT': ['3', '2'],
        'LAPTOP SPACE': ['Yes', 'No'],
        'RAIN COVER': ['Included', 'None'],
        'IS NEW ARRIVAL': ['Yes', 'No'],
        'IS BEST SELLER': ['No', 'Yes'],
        'IS UPCOMING': ['No', 'No']
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Products')

    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=product_import_template.xlsx"}
    )


@router.get("/reports/distributors/template")
async def download_distributor_template(current_user: User = Depends(get_admin_user)):
    data = {
        'Party': ['ABC Enterprises', 'XYZ Traders'],
        'Sales Representative': ['Raj Kumar', 'Priya Sharma'],
        'Location': ['Mumbai', 'Delhi'],
        'Email': ['abc@example.com', 'xyz@example.com'],
        'Whatsapp Number': ['9876543210', '9876543211'],
        'Address': ['123 Main St, Andheri West', '456 Ring Road, Saket'],
        'Gst': ['27AAAAA0000A1Z5', '07AAAAA0000A1Z5'],
        'Password': ['Priority@123', 'Priority@456'],
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Distributors')
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=priority_bags_distributor_template.xlsx"}
    )


@router.get("/reports/warehouse/template")
async def download_warehouse_template(current_user: User = Depends(get_admin_user)):
    return await get_users_template(role="warehouse")


@router.get("/reports/sales/template")
async def download_sales_template(current_user: User = Depends(get_admin_user)):
    return await get_users_template(role="sales")


async def get_users_template(role: str):
    data = {
        'PARTY NAME': ['John Doe', 'Jane Smith'],
        'EMAIL': [f'john_{role}@example.com', f'jane_{role}@example.com'],
        'PASSWORD': ['Priority@123', 'Priority@456'],
        'PHONE': ['9876543210', '9876543211'],
        'CITY': ['Mumbai', 'Delhi'],
        'STATE': ['Maharashtra', 'Delhi'],
        'ZONE': ['West', 'North'],
        'GST NUMBER': ['27AAAAA0000A1Z5', '07AAAAA0000A1Z5']
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name=f'{role.capitalize()}s')

    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=priority_bags_{role}_template.xlsx"}
    )


@router.get("/reports/price-update/template")
async def download_price_update_template(current_user: User = Depends(get_admin_user)):
    data = {
        'DESIGN GROUP': ['Example Series 1', 'Example Series 2'],
        'CATEGORY': ['Backpacks', 'Executive Bags'],
        'SUB CATEGORY': ['Standard', 'Premium'],
        'MRP': [2999, 4999],
        'NEW PRICE': [967, 1612]
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Price Update')

    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=price_update_template.xlsx"}
    )


@router.get("/reports/orders/excel/admin")
async def download_orders_excel(current_user: User = Depends(get_admin_user), start: str = None, end: str = None):

    query = {}
    if start or end:
        query["created_at"] = {}
        if start:
            query["created_at"]["$gte"] = start
        if end:
            # End of day for comparison
            query["created_at"]["$lte"] = f"{end}T23:59:59.999Z"

    orders = await db.orders.find(query, {"_id": 0}).to_list(10000)
    if not orders:
        raise HTTPException(status_code=404, detail="No orders found")

    # Fetch products for lookup to show real names and categories
    all_products = await db.products.find({}, {"_id": 0, "id": 1, "name": 1, "category": 1, "sub_category": 1, "design_group": 1}).to_list(10000)
    product_map = {p.get('id'): p for p in all_products if p.get('id')}

    # Fetch all distributors to get Zone and accurate Email
    all_users = await db.users.find({"role": "distributor"}, {"_id": 0, "id": 1, "email": 1, "zone": 1}).to_list(10000)
    user_map = {u.get('id'): u for u in all_users if u.get('id')}

    # Process orders for better Excel format: One row per item
    processed_orders = []
    for order in orders:
        items = order.get('items', [])
        address = order.get('shipping_address', {})
        user_info = user_map.get(order.get('user_id'), {})

        for item in items:
            p_info = product_map.get(item['product_id'], {})
            processed_orders.append({
                "Order Number": order.get('order_number'),
                "Order Date": order.get('created_at', '')[:19] if order.get('created_at') else '',
                "Customer Name": order.get('user_name'),
                "Distributor Email": user_info.get('email', order.get('user_email')),
                "Zone": user_info.get('zone', 'N/A'),
                "Category": p_info.get('category', 'N/A'),
                "Sub-Category": p_info.get('sub_category', 'N/A'),
                "Article Name": p_info.get('design_group', 'N/A'),
                "Product Name": p_info.get('name', 'Unknown'),
                "Color": item.get('color', 'N/A'),
                "Quantity": item.get('quantity', 0),
                "Unit Price": round(item.get('price', 0)),
                "Subtotal": round(item.get('price', 0) * item.get('quantity', 0)),
                "Total Amount": round(order.get('total_amount')),
                "Status": order.get('status'),
                "Punched to ERP": "YES" if order.get('is_punched') else "NO",
                "Shipping Address": address.get('address', ''),
                "City": address.get('city', ''),
                "State": address.get('state', ''),
                "Pincode": address.get('pincode', ''),
                "Phone": address.get('phone', '')
            })

    df = pd.DataFrame(processed_orders)

    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Orders Report')
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=priority_bags_orders_report.xlsx"}
    )


@router.get("/reports/products/excel")
async def download_products_excel(current_user: User = Depends(get_admin_user)):
    products = await db.products.find({}, {"_id": 0}).to_list(10000)
    if not products:
        raise HTTPException(status_code=404, detail="No products found")

    processed_products = []
    for p in products:
        features = p.get('features', [])
        material = next((f.split(': ')[1] for f in features if 'Material' in f), '')
        size = next((f.split(': ')[1] for f in features if 'Size' in f or 'Dimension' in f), '')
        compartments = next((f.split(': ')[1] for f in features if 'Compartment' in f and 'Laptop' not in f), '')
        laptop = next((f.split(': ')[1] for f in features if 'Laptop' in f), '')

        # Products without color variants still need a row, using product-level stock
        colors = list(p.get('colors') or [{"name": "", "sku": p.get('sku', ''), "stock": p.get('stock', 0)}])
        # Stock synced at product level (e.g. assorted items) isn't split across colours;
        # emit the remainder as its own row so the Stock column always sums to the product total
        unassigned = (p.get('stock') or 0) - sum((c.get('stock') or 0) for c in colors)
        if unassigned > 0:
            if len(colors) == 1:
                colors[0] = {**colors[0], "stock": (colors[0].get('stock') or 0) + unassigned}
            else:
                colors.append({"name": "Unassigned", "sku": "", "stock": unassigned})
        for color in colors:
            processed_products.append({
                "Product Name": p.get('name'),
                "Category": p.get('category'),
                "Sub-Category": p.get('sub_category'),
                "Design Group": p.get('design_group'),
                "Color": color.get('name'),
                "SKU": color.get('sku'),
                "Price": p.get('price'),
                "Discount %": p.get('discount_percentage', 0),
                "Stock": color.get('stock', 0),
                "Total Stock": p.get('stock'),
                "Main Material": material,
                "Pocket Compartment": compartments,
                "Laptop Compartment": laptop,
                "Dimension": size
            })

    df = pd.DataFrame(processed_products)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Products Report')
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=priority_bags_products_report.xlsx"}
    )


@router.get("/reports/distributors/excel")
async def download_distributors_excel(current_user: User = Depends(get_admin_user)):
    return await download_users_excel(role="distributor")


@router.get("/reports/warehouse/excel")
async def download_warehouse_excel(current_user: User = Depends(get_admin_user)):
    return await download_users_excel(role="warehouse")


@router.get("/reports/sales/excel")
async def download_sales_excel(current_user: User = Depends(get_admin_user)):
    return await download_users_excel(role="sales")


async def download_users_excel(role: str):
    users = await db.users.find({"role": role}, {"_id": 0, "hashed_password": 0}).to_list(1000)
    if not users:
        raise HTTPException(status_code=404, detail=f"No {role} users found")

    processed_users = []
    for u in users:
        joined_date = u.get('created_at', '')
        if isinstance(joined_date, datetime):
            joined_date = joined_date.strftime("%Y-%m-%d %H:%M:%S")
        elif isinstance(joined_date, str):
            joined_date = joined_date[:19].replace('T', ' ')

        processed_users.append({
            "Party Name": u.get('name', ''),
            "Email": u.get('email', ''),
            "Phone": u.get('phone', ''),
            "City": u.get('city', ''),
            "Joined Date": joined_date
        })

    df = pd.DataFrame(processed_users)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name=f'{role.capitalize()} Report')
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=priority_bags_{role}_report.xlsx"}
    )


@router.get("/reports/secondary-sales/excel")
async def download_secondary_sales_excel(current_user: User = Depends(get_admin_user), start: str = None, end: str = None):
    query = {}
    if start or end:
        query["created_at"] = {}
        if start:
            query["created_at"]["$gte"] = start
        if end:
            query["created_at"]["$lte"] = f"{end}T23:59:59.999Z"

    sales = await db.secondary_sales.find(query).sort("created_at", -1).to_list(1000)

    if not sales:
        raise HTTPException(status_code=404, detail="No sales found for the selected period")

    processed_sales = []
    for sale in sales:
        for item in sale.get('items', []):
            processed_sales.append({
                "Date": sale.get('created_at', '').isoformat()[:10] if isinstance(sale.get('created_at'), datetime) else str(sale.get('created_at', ''))[:10],
                "Distributor Name": sale.get('distributor_name'),
                "Customer Name": sale.get('customer_name'),
                "Customer Phone": sale.get('customer_phone'),
                "Product Name": item.get('product_name'),
                "Quantity": item.get('quantity'),
                "Unit Price": item.get('price'),
                "Total Price": item.get('quantity', 0) * item.get('price', 0),
                "Sale Total": sale.get('total_amount')
            })

    df = pd.DataFrame(processed_sales)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Secondary Sales')
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=secondary_sales_report.xlsx"}
    )


@router.get("/sales/secondary/template")
async def download_secondary_sales_template(current_user: User = Depends(get_current_user)):
    data = {
        'CUSTOMER NAME': ['Alice', 'Bob'],
        'AREA': ['Mumbai', 'Delhi'],
        'DEPARTMENT': ['College Bag', 'Duffle Bag'],
        'ARTICLE NAME': ['Infinity Backpack', 'Classic Duffle'],
        'QUANTITY': [1, 2],
        'UNIT PRICE': [2000, 1500]
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Secondary Sales Import')
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=secondary_sales_import_template.xlsx"}
    )


@router.post("/sales/secondary/import")
async def import_secondary_sales_excel(file: UploadFile = File(...), current_user: User = Depends(get_current_user)):
    from ..models import SecondarySaleItem, SecondarySale

    if current_user.role != "distributor":
        raise HTTPException(status_code=403, detail="Only distributors can import sales")

    try:
        content = await file.read()
        df = pd.read_excel(io.BytesIO(content))

        # Normalize columns
        cols = {str(c).strip().upper(): c for c in df.columns}
        def get_col(options):
            for opt in options:
                clean = opt.replace(' ', '').upper()
                for k, orig in cols.items():
                    if clean == k.replace(' ', ''): return orig
            return None

        cust_col = get_col(['CUSTOMER NAME', 'CUSTOMER'])
        area_col = get_col(['AREA', 'CUSTOMER AREA', 'LOCATION'])
        dept_col = get_col(['DEPARTMENT', 'SUB CATEGORY', 'CATEGORY'])
        prod_col = get_col(['ARTICLE NAME', 'PRODUCT NAME', 'ITEM NAME'])
        qty_col = get_col(['QUANTITY', 'QTY', 'QTY PER PIECE'])
        price_col = get_col(['UNIT PRICE', 'PRICE', 'RATE', 'AMOUNT'])

        if not all([cust_col, prod_col, qty_col, price_col]):
            raise HTTPException(status_code=400, detail="Missing required columns (Customer Name, Article Name, Qty, Unit Price). Please use the template.")

        success_count = 0
        errors = []

        for _, row in df.iterrows():
            try:
                c_name = str(row.get(cust_col, 'Unknown')).strip()
                c_area = str(row.get(area_col, '')).strip()
                p_cat = str(row.get(dept_col, 'General')).strip()
                p_name = str(row.get(prod_col, '')).strip()

                qty_val = row.get(qty_col, 0)
                try: qty = int(float(qty_val))
                except: qty = 0

                price_val = row.get(price_col, 0)
                try: price = float(price_val)
                except: price = 0.0

                if qty <= 0 or price < 0: continue

                item = SecondarySaleItem(
                    product_id=None,
                    sub_category=p_cat,
                    product_name=p_name,
                    quantity=qty,
                    price=price
                )

                sale = SecondarySale(
                    distributor_id=current_user.id,
                    distributor_name=current_user.name,
                    customer_name=c_name,
                    customer_area=c_area,
                    customer_phone=None,
                    items=[item],
                    total_amount=qty * price
                )

                await db.secondary_sales.insert_one(sale.model_dump())
                success_count += 1
            except Exception as row_err:
                errors.append(f"Row error: {str(row_err)}")

        return {"message": f"Successfully imported {success_count} sales", "errors": errors}

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Import failed: {str(e)}")

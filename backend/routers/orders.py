import os
import re
import uuid
import logging
import asyncio
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks, File, UploadFile, Form, Body, Request
import cloudinary.uploader
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
import resend

from ..database import db
from ..models import Order, OrderCreate, CartItem, User, InvoiceSyncRequest
from ..dependencies import get_current_user, get_admin_user, get_ops_user
from ..config import UPLOAD_DIR
from ..services.email_service import send_order_email
from ..services.pdf_service import _generate_order_pdf_bytes
from ..services.invoice_service import parse_invoice_file, match_invoice_items
from ..interakt_service import interakt_service

router = APIRouter()


async def ensure_remarks_list(order_id):
    """Orders are created with item_edit_remarks = null, and $push onto null fails — turn it
    into an empty list before the first remark is added."""
    await db.orders.update_one({"id": order_id, "item_edit_remarks": None}, {"$set": {"item_edit_remarks": []}})


def color_filter(sku, name):
    """Array filter selecting one product colour: by its ERP item code (SKU) when known, since
    two colours may share a name (e.g. a combo bag and a tiffin, both BLACK+ARCTIC BLUE);
    else by name, case-insensitively."""
    if sku:
        return {"elem.sku": sku}
    return {"elem.name": {"$regex": f"^{re.escape(str(name or ''))}$", "$options": "i"}}


def color_match(sku, name):
    """The same colour selection as color_filter, written for $elemMatch inside a query."""
    if sku:
        return {"sku": sku}
    return {"name": {"$regex": f"^{re.escape(str(name or ''))}$", "$options": "i"}}


def allocate_across_colors(colors, quantity):
    """Split an order quantity across a product's colours as evenly as possible without
    taking more of any colour than it has in stock. When one colour runs short, the rest is
    spread over the colours that still have stock. Returns one quantity per colour, or None
    when all colours together hold less than the quantity ordered."""
    available = [max(0, int(c.get('stock') or 0)) for c in colors]
    if quantity <= 0 or sum(available) < quantity:
        return None
    allocation = [0] * len(colors)
    remaining = quantity
    while remaining > 0:
        open_idx = [i for i in range(len(colors)) if allocation[i] < available[i]]
        share, extra = divmod(remaining, len(open_idx))
        for k, i in enumerate(open_idx):
            take = min(share + (1 if k < extra else 0), available[i] - allocation[i])
            allocation[i] += take
            remaining -= take
    return allocation


async def _return_stock(lines):
    """Put back stock taken for an order: lines are (product_id, sku, colour name or None, qty)."""
    for product_id, sku, color, qty in lines:
        try:
            if color is None:
                await db.products.update_one({"id": product_id}, {"$inc": {"stock": qty}})
            else:
                await db.products.update_one(
                    {"id": product_id},
                    {"$inc": {"stock": qty, "colors.$[elem].stock": qty}},
                    array_filters=[color_filter(sku, color)]
                )
        except Exception as e:
            logging.error(f"Could not return {qty} units of {product_id}/{color}: {e}")


async def restore_order_stock(order):
    """Return the stock held by an order's items (used when an order is cancelled)."""
    await _return_stock([
        (i['product_id'], i.get('sku'), i.get('color'), i['quantity'])
        for i in order.get('items', []) if i.get('product_id') and i.get('quantity')
    ])


_order_counter_seeded = False


async def next_order_number():
    """Allocate the next HS/000123/26-27 reference atomically, so two checkouts at the same
    moment can never receive the same number."""
    global _order_counter_seeded
    if not _order_counter_seeded:
        highest = await db.orders.count_documents({})
        async for o in db.orders.find({"order_number": {"$regex": r"^HS/\d+/"}}, {"_id": 0, "order_number": 1}):
            try:
                highest = max(highest, int(o["order_number"].split("/")[1]))
            except (ValueError, IndexError):
                pass
        await db.counters.update_one({"_id": "order_number"}, {"$max": {"seq": highest}}, upsert=True)
        _order_counter_seeded = True

    doc = await db.counters.find_one_and_update(
        {"_id": "order_number"}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER
    )
    now = datetime.now(timezone.utc)
    # Financial year starts in April
    if now.month <= 3:
        fy = f"{str(now.year-1)[-2:]}-{str(now.year)[-2:]}"
    else:
        fy = f"{str(now.year)[-2:]}-{str(now.year+1)[-2:]}"
    return f"HS/{doc['seq']:06d}/{fy}"


def get_moq_for_product(product: dict) -> int:
    moq = None
    p_moq = product.get('moq')
    if p_moq is not None:
        try:
            val = int(p_moq)
            if val > 1:
                moq = val
        except (ValueError, TypeError):
            pass

    if moq is None:
        category = (product.get('category') or '').lower()
        sub_category = (product.get('sub_category') or '').lower()
        if 'laptop' in category or 'laptop' in sub_category:
            moq = 45
        elif 'luggage' in category or 'luggage' in sub_category:
            moq = 1
        else:
            moq = 60

    # Clearance rule: if remaining stock can't meet the configured MOQ,
    # the only orderable quantity is the entire remaining stock (take-all-or-nothing).
    stock = product.get('stock', 0)
    if stock < moq:
        return stock

    return moq


def send_interakt_notification(notification_type: str, data: dict):
    """
    Sends WhatsApp notifications via Interakt.
    """
    try:
        phone = data.get('user_phone')

        if notification_type == 'order_placed':
            # 1. Send Confirmation to User
            if phone:
                interakt_service.send_order_confirmation(
                    phone=phone,
                    customer_name=data.get('user_name', 'Distributor'),
                    order_id=data.get('order_number'),
                    item_list=data.get('item_list'),
                    total_qty=data.get('total_qty'),
                    amount=data.get('amount')
                )

            # 2. Send Alert to Admin
            interakt_service.send_admin_order_alert(
                user_name=data.get('user_name', 'Distributor'),
                product_names=data.get('product_names', data.get('item_list', 'N/A')),
                total_qty=data.get('total_qty'),
                amount=data.get('amount')
            )

        elif notification_type == 'status_update':
            # Only send to distributor, not admin
            if not phone:
                logging.warning("No distributor phone for status update. Skipping WhatsApp.")
                return
            interakt_service.send_order_status_update(
                phone=phone,
                order_number=data.get('order_number'),
                status=data.get('status', 'Updated')
            )

        elif notification_type == 'new_launch':
            interakt_service.send_new_product_launch(
                phone=phone,
                product_name=data.get('product_name'),
                category=data.get('category')
            )

        elif notification_type == 'offer':
            # Interakt uses template for offers too
            interakt_service.send_template_message(
                phone=phone,
                template_name="special_offer",
                body_values=[data.get('offer_title', 'Offer'), data.get('offer_details', '')]
            )
    except Exception as e:
        logging.error(f"Interakt Service Error: {e}")


async def send_order_whatsapp_with_pdf(order: Order, wa_data: dict):
    """
    Combined background task: generate order PDF, upload to Cloudinary,
    then send the order confirmation WhatsApp message with the PDF attached.
    Falls back to sending the text-only confirmation if PDF upload fails.
    """
    phone = wa_data.get('user_phone')
    pdf_url = None

    # Try to generate and upload PDF
    if os.environ.get('CLOUDINARY_API_KEY') and os.environ.get('INTERAKT_API_KEY'):
        try:
            distributor = await db.users.find_one({"id": order.user_id})
            dist_phone = distributor.get('phone', 'N/A') if distributor else 'N/A'
            dist_gst = distributor.get('gst_number', 'N/A') if distributor else 'N/A'

            consolidated_items = {}
            for item in order.items:
                pid = item.product_id if hasattr(item, 'product_id') else item.get('product_id', '')
                qty = item.quantity if hasattr(item, 'quantity') else item.get('quantity', 0)
                price = item.price if hasattr(item, 'price') else item.get('price', 0)
                if pid not in consolidated_items:
                    prod = await db.products.find_one({"id": pid})
                    p_name = prod.get('name', 'Unknown Product') if prod else pid
                    consolidated_items[pid] = {'name': p_name, 'quantity': 0, 'rate': price, 'amount': 0}
                consolidated_items[pid]['quantity'] += qty
                consolidated_items[pid]['amount'] += qty * price

            pdf_bytes = _generate_order_pdf_bytes(
                order_number=order.order_number,
                user_name=order.user_name,
                user_email=order.user_email,
                dist_phone=dist_phone,
                dist_gst=dist_gst,
                shipping_address=order.shipping_address,
                total_amount=order.total_amount,
                final_items_list=list(consolidated_items.values())
            )

            if pdf_bytes:
                loop = asyncio.get_event_loop()
                def _upload():
                    import io as _io
                    return cloudinary.uploader.upload(
                        _io.BytesIO(pdf_bytes),
                        resource_type="raw",
                        folder="priority_bags_order_pdfs",
                        public_id=f"Order_{order.order_number}_Summary",
                        format="pdf"
                    )
                result = await loop.run_in_executor(None, _upload)
                pdf_url = result.get("secure_url")
                if pdf_url:
                    logging.info(f"PDF uploaded: {pdf_url}")
        except Exception as e:
            logging.error(f"PDF generation/upload failed, sending text-only confirmation: {e}")

    # Send order confirmation to distributor (with PDF if available)
    try:
        if phone:
            interakt_service.send_order_confirmation(
                phone=phone,
                customer_name=wa_data.get('user_name', 'Distributor'),
                order_id=wa_data.get('order_number'),
                item_list=wa_data.get('item_list'),
                total_qty=wa_data.get('total_qty'),
                amount=wa_data.get('amount'),
                pdf_url=pdf_url
            )

        # Admin alert (text only)
        interakt_service.send_admin_order_alert(
            user_name=wa_data.get('user_name', 'Distributor'),
            product_names=wa_data.get('product_names', wa_data.get('item_list', 'N/A')),
            total_qty=wa_data.get('total_qty'),
            amount=wa_data.get('amount'),
            phone=wa_data.get('salesperson_phone')  # Will fallback to admin if None
        )
    except Exception as e:
        logging.error(f"send_order_whatsapp_with_pdf notification failed: {e}")


async def send_status_update_email(order, new_status):
    logging.info(f"Attempting to send status update email for Order #{order.get('order_number')} via Resend")

    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')

    if not resend.api_key:
        logging.warning("Resend not configured (Missing RESEND_API_KEY). Status email not sent.")
        return

    try:
        status_msg = {
            'confirmed': 'Your order has been confirmed and is being processed by our team.',
            'shipped': 'Great news! Your order has been dispatched and is on its way to you.',
            'delivered': 'Your order has been successfully delivered. Thank you for choosing Priority Bags!',
            'cancelled': 'Your order has been cancelled as per request or system update.'
        }.get(new_status, f"Your order status has been updated to: {new_status}")

        html_content = f"""
        <html>
        <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: sans-serif;">
            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc;">
                <tr>
                    <td align="center" style="padding: 40px 0;">
                        <table border="0" cellpadding="0" cellspacing="0" width="600" style="background-color: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden;">
                            <tr>
                                <td align="center" style="background-color: #0f172a; padding: 40px;">
                                    <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 900; text-transform: uppercase;">Order Update</h1>
                                    <p style="color: #94a3b8; margin: 8px 0 0 0; font-weight: 600;">Order #{order.get('order_number')}</p>
                                </td>
                            </tr>
                            <tr>
                                <td style="padding: 40px;">
                                    <h2 style="color: #0f172a;">Hi {order.get('user_name')},</h2>
                                    <p style="color: #475569; font-size: 16px; line-height: 1.6;">{status_msg}</p>
                                    <div style="margin-top: 32px; background-color: #f1f5f9; padding: 24px; border-radius: 8px;">
                                        <p style="margin: 0; color: #64748b; font-size: 12px; font-weight: 700; text-transform: uppercase;">Current Status</p>
                                        <p style="margin: 4px 0 0 0; color: #0f172a; font-size: 20px; font-weight: 800; text-transform: uppercase;">{new_status}</p>
                                    </div>
                                    <p style="color: #64748b; font-size: 14px; margin-top: 32px; font-style: italic;">You can view your history in the dashboard.</p>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
            </table>
        </body>
        </html>
        """

        resend.Emails.send({
            "from": sender_email,
            "to": order.get('user_email'),
            "subject": f"Update for Order #{order.get('order_number')} - Priority Bags",
            "html": html_content
        })
        logging.info(f"   Status update email sent to {order.get('user_email')} via Resend")
    except Exception as e:
        logging.error(f"   Resend Error for status update: {e}")


async def send_order_edit_email(order, remark, editor_role, recipient_email):
    """Sends an email when an order is modified (e.g., by Warehouse)."""
    if not resend.api_key:
        return

    sender_email = "Rateapproval@prioritybags.com"
    order_number = order.get('order_number')
    distributor_name = order.get('user_name', 'Valued Distributor')

    html_content = f"""
    <html>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #f59e0b; color: #fff; padding: 20px; text-align: center;">
                <h1 style="margin: 0; font-size: 24px;">Order Modification Alert</h1>
            </div>
            <div style="padding: 30px;">
                <p>Hello {distributor_name},</p>
                <p>Please note that items in your order <strong>#{order_number}</strong> have been modified by the <strong>{editor_role} team</strong> due to stock availability.</p>

                <div style="background-color: #fffbeb; border: 1px solid #fde68a; padding: 15px; border-radius: 6px; margin: 20px 0;">
                    <p style="margin: 0; font-size: 14px; color: #b45309; font-weight: bold;">Warehouse Remark:</p>
                    <p style="margin: 5px 0 0 0; font-size: 16px; color: #92400e;">{remark}</p>
                </div>

                <p>This change was made to ensure the rest of your shipment is dispatched without delay. If you have any concerns regarding this modification, please contact your sales representative.</p>

                <p style="margin-top: 30px;">Best regards,<br><strong>Priority Bags Team</strong></p>
            </div>
        </div>
    </body>
    </html>
    """

    try:
        resend.Emails.send({
            "from": sender_email,
            "to": recipient_email,
            "subject": f"Order Update #{order_number} - Priority Bags",
            "html": html_content
        })
        logging.info(f"Order edit email sent to {recipient_email}")
    except Exception as e:
        logging.error(f"Failed to send order edit email to {recipient_email}: {e}")


async def send_shipment_email_with_lr(order, lr_no, recipient_email):
    """Sends a detailed shipment email including LR number."""
    if not resend.api_key:
        return

    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
    order_number = order.get('order_number')
    distributor_name = order.get('user_name', 'Valued Distributor')

    html_content = f"""
    <html>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #000; color: #fff; padding: 20px; text-align: center;">
                <h1 style="margin: 0; font-size: 24px;">Order Dispatched!</h1>
            </div>
            <div style="padding: 30px;">
                <p>Hello {distributor_name},</p>
                <p>Great news! Your order <strong>#{order_number}</strong> has been dispatched from our warehouse.</p>

                <div style="background-color: #f8fafc; border: 1px dashed #cbd5e1; padding: 15px; border-radius: 6px; margin: 20px 0;">
                    <p style="margin: 0; font-size: 14px; color: #64748b;">Tracking Information:</p>
                    <p style="margin: 5px 0 0 0; font-size: 18px; font-weight: bold; color: #0f172a;">LR Number: {lr_no}</p>
                </div>

                <p>If you have any questions, please contact your sales representative.</p>

                <p style="margin-top: 30px;">Thank you for your business!<br><strong>Priority Bags Team</strong></p>
            </div>
        </div>
    </body>
    </html>
    """

    try:
        resend.Emails.send({
            "from": sender_email,
            "to": recipient_email,
            "subject": f"Dispatch Alert: Order #{order_number} (LR: {lr_no})",
            "html": html_content
        })
        logging.info(f"Shipment email sent to {recipient_email}")
    except Exception as e:
        logging.error(f"Failed to send shipment email to {recipient_email}: {e}")


@router.post("/orders", response_model=Order)
async def create_order(
    order_data: OrderCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user)
):
    # 0. Resolve who the order is for. Admins may place it for any distributor; a salesperson
    # only for a distributor assigned to them.
    target_user = current_user
    if order_data.user_id and current_user.role in ["admin", "super_admin", "sales"]:
        proxy_user = await db.users.find_one({"id": order_data.user_id}, {"_id": 0})
        if not proxy_user or proxy_user.get("role") != "distributor":
            raise HTTPException(status_code=404, detail="Distributor not found")
        if current_user.role == "sales" and proxy_user.get("salesperson_id") != current_user.id:
            raise HTTPException(status_code=403, detail="This distributor is not assigned to you")
        target_user = User(**proxy_user)

    # A repeated submission of the same checkout (double tap, retry after a network error)
    # returns the order already placed instead of creating a second one.
    request_id = (order_data.request_id or "").strip() or None
    if request_id:
        existing = await db.orders.find_one({"placed_by_id": current_user.id, "request_id": request_id}, {"_id": 0})
        if existing:
            return Order(**existing)

    # 1. Verification phase: MOQ, prices and stock, all read from the database. Prices sent
    # by the browser are ignored, so a stale cart or an edited request cannot set the amount.
    prices = {}
    for item in order_data.items:
        product = await db.products.find_one({"id": item.product_id})
        if not product:
            raise HTTPException(status_code=404, detail=f"Product {item.product_id} not found")

        moq = get_moq_for_product(product)
        if item.quantity < moq:
            logging.warning(f"Checkout Blocked: Product {product.get('id')} requires MOQ {moq}, but user requested {item.quantity}")
            raise HTTPException(status_code=400, detail=f"Minimum order for {product.get('name')} is {moq} units")
        if item.quantity <= 0:
            raise HTTPException(status_code=400, detail=f"Quantity for {product.get('name')} must be at least 1")

        insufficient = product.get('stock', 0) < item.quantity
        if not insufficient and product.get('colors'):
            insufficient = allocate_across_colors(product['colors'], item.quantity) is None
        if insufficient:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {product.get('name', 'Product')}. Available: {product.get('stock')}, Requested: {item.quantity}"
            )
        prices[item.product_id] = float(product.get('price') or 0)

    # One rounding rule: line amount = current price x quantity; the order total is the
    # sum of the lines, rounded to the nearest rupee.
    total_amount = round(sum(prices[i.product_id] * i.quantity for i in order_data.items))

    # 2. Execution phase. Every stock deduction is recorded so that, if any later step fails,
    # all of them are put back and no stock disappears without an order.
    applied = []  # (product_id, sku, colour name or None, qty)
    final_items = []
    try:
        for item in order_data.items:
            price = prices[item.product_id]
            product = await db.products.find_one({"id": item.product_id})

            # Product without colours
            if not product or not product.get('colors'):
                result = await db.products.update_one(
                    {"id": item.product_id, "stock": {"$gte": item.quantity}},
                    {"$inc": {"stock": -item.quantity}}
                )
                if result.modified_count == 0:
                    raise HTTPException(status_code=400, detail=f"Failed to secure stock for {(product or {}).get('name', 'Product')}. Please try again.")
                applied.append((item.product_id, None, None, item.quantity))

                item_dump = item.model_dump()
                if not item_dump.get('color'):
                    item_dump['color'] = 'Standard'
                item_dump['price'] = price
                final_items.append(item_dump)
                continue

            # Colours: balanced assortment, but never more of a colour than it has in stock.
            colors = product['colors']
            allocation = allocate_across_colors(colors, item.quantity)
            if allocation is None:
                raise HTTPException(status_code=400, detail=f"Insufficient stock for {product.get('name', 'Product')}. Please refresh and try again.")

            for col, qty_to_take in zip(colors, allocation):
                if qty_to_take <= 0:
                    continue
                result = await db.products.update_one(
                    {
                        "id": item.product_id,
                        "stock": {"$gte": qty_to_take},
                        "colors": {"$elemMatch": {**color_match(col.get('sku'), col.get('name')), "stock": {"$gte": qty_to_take}}},
                    },
                    {"$inc": {"stock": -qty_to_take, "colors.$[elem].stock": -qty_to_take}},
                    array_filters=[color_filter(col.get('sku'), col.get('name'))]
                )
                if result.modified_count == 0:
                    logging.error(f"Race condition hit for {product.get('name')} color {col.get('name')}")
                    raise HTTPException(status_code=400, detail="Stock updated while processing. Please retry order.")
                applied.append((item.product_id, col.get('sku'), col.get('name'), qty_to_take))

                final_items.append({
                    "product_id": item.product_id,
                    "quantity": qty_to_take,
                    "color": col['name'],
                    "sku": col.get('sku') or '',
                    "price": price,
                    "product_name": item.product_name or product.get('name'),
                    "product_image": item.product_image,
                })

        # 3. Finalize order
        order_number = await next_order_number()
        order = Order(
            order_number=order_number,
            user_id=target_user.id,
            user_email=target_user.email,
            user_name=target_user.name,
            total_amount=total_amount,
            shipping_address=order_data.shipping_address,
            items=final_items,
            is_punched=False,
            created_at=datetime.now(timezone.utc)
        )

        doc = order.model_dump()
        doc['created_at'] = doc['created_at'].isoformat()
        doc['placed_by_id'] = current_user.id
        if request_id:
            doc['request_id'] = request_id
        await db.orders.insert_one(doc)
    except Exception as e:
        await _return_stock(applied)
        if request_id and isinstance(e, DuplicateKeyError):
            # The same checkout was submitted twice at the same moment: return the first order.
            existing = await db.orders.find_one({"placed_by_id": current_user.id, "request_id": request_id}, {"_id": 0})
            if existing:
                return Order(**existing)
        if isinstance(e, HTTPException):
            raise
        logging.error(f"Order creation failed, stock returned: {e}")
        raise HTTPException(status_code=500, detail="Order processing failed due to system error. No stock was taken.")

    # Clear cart
    await db.carts.update_one(
        {"user_id": current_user.id},
        {"$set": {"items": [], "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    # 1. Email notification
    salesperson_email = None
    salesperson_phone = None

    # Look up assigned salesperson via salesperson_id on the distributor record
    dist_record = await db.users.find_one({"id": target_user.id})
    sp_id = dist_record.get('salesperson_id') if dist_record else None
    if sp_id:
        sp = await db.users.find_one({"id": sp_id, "role": "sales"})
        if sp:
            salesperson_email = sp.get('email')
            salesperson_phone = sp.get('phone')

    admin_email = os.environ.get('ADMIN_EMAIL') or os.environ.get('SENDGRID_TO_EMAIL')
    # Primary: assigned salesperson; always CC admin so nothing is missed
    primary_notif_email = salesperson_email or admin_email
    cc_email = admin_email if salesperson_email and salesperson_email != admin_email else None
    background_tasks.add_task(send_order_email, order, primary_notif_email, cc_email)

    # Warehouse email — new orders now go straight to the warehouse team for review/confirmation.
    # Send to every user with the warehouse role, not just the single WAREHOUSE_EMAIL env var,
    # so all warehouse accounts stay in the loop.
    warehouse_users = await db.users.find({"role": "warehouse"}, {"_id": 0, "email": 1}).to_list(None)
    warehouse_emails = {u["email"] for u in warehouse_users if u.get("email")}
    if not warehouse_emails:
        fallback_warehouse_email = os.environ.get('WAREHOUSE_EMAIL') or admin_email
        if fallback_warehouse_email:
            warehouse_emails = {fallback_warehouse_email}
    for warehouse_email in warehouse_emails:
        if warehouse_email != primary_notif_email and warehouse_email != cc_email:
            background_tasks.add_task(send_order_email, order, warehouse_email)

    # Gather data needed for WhatsApp notification
    dist_phone = order_data.shipping_address.get('phone')
    if not dist_phone:
        dist_user = await db.users.find_one({"id": current_user.id})
        if dist_user: dist_phone = dist_user.get('phone')

    try:
        item_list = "\n".join([f"- {item.product_name} (Qty: {item.quantity})" for item in order_data.items])
        total_qty = sum([item.quantity for item in order_data.items])
    except:
        item_list = "- Priority Bags Order"
        total_qty = "Multiple"

    try:
        product_names = ", ".join([item.product_name for item in order_data.items])
    except:
        product_names = "Priority Bags Order"

    wa_data = {
        'order_number': order_number,
        'amount': total_amount,
        'user_name': current_user.name,
        'user_phone': dist_phone,
        'item_list': item_list,
        'product_names': product_names,
        'total_qty': total_qty,
        'salesperson_phone': salesperson_phone
    }
    # Single background task: generate PDF -> upload -> send confirmation with PDF attached
    background_tasks.add_task(send_order_whatsapp_with_pdf, order, wa_data)

    # Warehouse WhatsApp alert — new orders now route straight to the warehouse team
    def try_send_warehouse_placed_wa():
        try:
            interakt_service.send_warehouse_alert(
                order_number=order_number,
                distributor_name=current_user.name,
                item_summary=product_names,
                total_amount=f"{round(total_amount):,}"
            )
            logging.info(f"Warehouse WhatsApp alert sent for placed Order #{order_number}")
        except Exception as e:
            logging.error(f"Failed to send warehouse WhatsApp alert on placement: {e}")

    background_tasks.add_task(try_send_warehouse_placed_wa)

    return order


@router.get("/orders", response_model=List[Order])
async def get_orders(
    current_user: User = Depends(get_current_user),
    status: Optional[str] = None,
    search: Optional[str] = None,
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
    page: int = 1,
    limit: int = 500
):
    query = {}
    if current_user.role == "distributor":
        query['user_id'] = current_user.id
    elif current_user.role == "sales":
        my_distributors = await db.users.find(
            {"role": "distributor", "salesperson_id": current_user.id},
            {"_id": 0, "id": 1}
        ).to_list(1000)
        dist_ids = [d["id"] for d in my_distributors]
        query['user_id'] = {"$in": dist_ids}

    if status and status != "all":
        query['status'] = status

    if search:
        if len(search) > 100:
            raise HTTPException(status_code=400, detail="Search query too long")
        safe_search = re.escape(search)
        query["$or"] = [
            {"order_number": {"$regex": safe_search, "$options": "i"}},
            {"user_name": {"$regex": safe_search, "$options": "i"}},
            {"user_email": {"$regex": safe_search, "$options": "i"}},
            {"lr_no": {"$regex": safe_search, "$options": "i"}},
            {"items.product_name": {"$regex": safe_search, "$options": "i"}}
        ]

    if from_date or to_date:
        date_q = {}
        if from_date:
            try:
                date_q["$gte"] = datetime.fromisoformat(from_date.replace("Z", "+00:00"))
            except Exception:
                try:
                    date_q["$gte"] = f"{from_date}T00:00:00"
                except Exception:
                    pass
        if to_date:
            try:
                date_q["$lte"] = datetime.fromisoformat(f"{to_date}T23:59:59.999999+00:00")
            except Exception:
                try:
                    date_q["$lte"] = f"{to_date}T23:59:59"
                except Exception:
                    pass
        if date_q:
            query["created_at"] = date_q

    skip = (page - 1) * limit
    orders = await db.orders.find(query, {"_id": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)

    # Collect missing product_ids to resolve product_name
    missing_pids = set()
    for order in orders:
        for item in order.get('items', []) or []:
            if isinstance(item, dict) and item.get('product_id') and not item.get('product_name'):
                missing_pids.add(item['product_id'])

    prod_name_map = {}
    if missing_pids:
        try:
            prods = await db.products.find({"id": {"$in": list(missing_pids)}}, {"_id": 0, "id": 1, "name": 1}).to_list(len(missing_pids))
            prod_name_map = {p['id']: p['name'] for p in prods if p.get('name')}
        except Exception:
            pass

    for order in orders:
        if 'created_at' in order and order['created_at']:
            if isinstance(order['created_at'], str):
                try:
                    order['created_at'] = datetime.fromisoformat(order['created_at'].replace('Z', '+00:00'))
                except Exception:
                    try:
                        clean_ts = re.sub(r'[^\d\-T:\.Z\+]', '', str(order['created_at'])).replace('Z', '+00:00')
                        order['created_at'] = datetime.fromisoformat(clean_ts)
                    except Exception:
                        order['created_at'] = None
        if 'shipped_at' in order and order['shipped_at']:
            if isinstance(order['shipped_at'], str):
                try:
                    order['shipped_at'] = datetime.fromisoformat(order['shipped_at'].replace('Z', '+00:00'))
                except Exception:
                    order['shipped_at'] = None

        if not order.get('shipping_address') or not isinstance(order.get('shipping_address'), dict):
            order['shipping_address'] = {}

        sanitized_items = []
        for item in order.get('items', []) or []:
            if isinstance(item, dict):
                if not item.get('color'):
                    item['color'] = 'Standard'
                if item.get('quantity') is None:
                    item['quantity'] = 1
                if item.get('price') is None:
                    item['price'] = 0.0
                if not item.get('product_name'):
                    item['product_name'] = prod_name_map.get(item.get('product_id'), 'Product')
                sanitized_items.append(item)
        order['items'] = sanitized_items

    return orders


@router.get("/orders/{order_id}", response_model=Order)
async def get_order(order_id: str, current_user: User = Depends(get_current_user)):
    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if current_user.role == "distributor" and order.get('user_id') != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    if 'created_at' in order and order['created_at']:
        if isinstance(order['created_at'], str):
            try:
                order['created_at'] = datetime.fromisoformat(order['created_at'].replace('Z', '+00:00'))
            except Exception:
                order['created_at'] = None
    if 'shipped_at' in order and order['shipped_at']:
        if isinstance(order['shipped_at'], str):
            try:
                order['shipped_at'] = datetime.fromisoformat(order['shipped_at'].replace('Z', '+00:00'))
            except Exception:
                order['shipped_at'] = None

    if not order.get('shipping_address') or not isinstance(order.get('shipping_address'), dict):
        order['shipping_address'] = {}

    sanitized_items = []
    for item in order.get('items', []) or []:
        if isinstance(item, dict):
            if not item.get('color'):
                item['color'] = 'Standard'
            if item.get('quantity') is None:
                item['quantity'] = 1
            if item.get('price') is None:
                item['price'] = 0.0
            if not item.get('product_name') and item.get('product_id'):
                try:
                    p = await db.products.find_one({"id": item['product_id']}, {"_id": 0, "name": 1})
                    if p and p.get('name'):
                        item['product_name'] = p['name']
                except Exception:
                    pass
            sanitized_items.append(item)
    order['items'] = sanitized_items

    return Order(**order)




@router.put("/orders/{order_id}/status")
async def update_order_status(
    order_id: str,
    background_tasks: BackgroundTasks,
    status: Optional[str] = None,
    total_amount: Optional[float] = None,
    current_user: User = Depends(get_ops_user)
):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # Warehouse: can confirm placed orders and ship confirmed orders
    WAREHOUSE_ALLOWED_STATUSES = {"confirmed", "shipped"}
    if current_user.role == "warehouse":
        if status and status not in WAREHOUSE_ALLOWED_STATUSES:
            raise HTTPException(status_code=403, detail=f"Warehouse can only set status to: {', '.join(sorted(WAREHOUSE_ALLOWED_STATUSES))}")
        if total_amount is not None:
            raise HTTPException(status_code=403, detail="Warehouse cannot modify order amount")
        if status == 'confirmed' and order.get('status') != 'processing':
            raise HTTPException(status_code=403, detail="Warehouse can only confirm orders that are still processing")
        if status == 'shipped' and order.get('status') != 'confirmed':
            raise HTTPException(status_code=403, detail="Warehouse can only ship confirmed orders")

    # Sales: no longer part of the confirmation flow — cannot change order status
    if current_user.role == "sales":
        raise HTTPException(status_code=403, detail="Sales cannot change order status. Orders are confirmed by the warehouse team.")

    old_status = order.get('status')
    update_data = {}
    if status:
        if status == "confirmed":
            pending_approval = await db.price_approvals.find_one({"order_id": order_id, "status": "processing"})
            if pending_approval:
                raise HTTPException(status_code=400, detail="Order cannot be confirmed while a price approval is pending.")
        update_data['status'] = status
    if total_amount is not None:
        update_data['total_amount'] = round(total_amount)

    if not update_data:
        return {"message": "No changes requested"}

    # AUTO-PUNCH: confirmed = entering ERP pipeline, shipped = definitely in ERP
    if status in ('confirmed', 'shipped'):
        update_data['is_punched'] = True

    if status == 'cancelled' and old_status != 'cancelled':
        # Atomic transition: only the request that actually moves the order to cancelled
        # returns its stock, so repeated or simultaneous cancels cannot restore it twice.
        flipped = await db.orders.find_one_and_update(
            {"id": order_id, "status": {"$ne": "cancelled"}},
            {"$set": update_data}
        )
        if flipped:
            await restore_order_stock(flipped)
    else:
        await db.orders.update_one({"id": order_id}, {"$set": update_data})

    # Send status update notifications to distributor (non-blocking)
    if status and status != old_status:
        background_tasks.add_task(send_status_update_email, order, status)

        distributor = await db.users.find_one({"id": order['user_id']})
        dist_phone = (distributor.get('phone') if distributor else None) \
                     or order.get('shipping_address', {}).get('phone')
        order_number = order['order_number']

        def try_send_status_wa():
            try:
                if not dist_phone:
                    logging.warning(f"No phone found for distributor on Order #{order_number} - WhatsApp status skipped")
                    return
                send_interakt_notification('status_update', {
                    'user_phone': dist_phone,
                    'order_number': order_number,
                    'status': status
                })
                logging.info(f"Interakt status update sent for Order #{order_number}")
            except Exception as e:
                logging.error(f"Failed to send WhatsApp status notification: {e}")

        background_tasks.add_task(try_send_status_wa)

    return {"message": f"Order updated successfully. Status: {status or old_status}"}


@router.post("/orders/{order_id}/ship")
async def ship_order_with_lr(
    order_id: str,
    background_tasks: BackgroundTasks,
    lr_no: str = Form(...),
    notes: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    current_user: User = Depends(get_ops_user)
):
    if current_user.role not in ["warehouse", "admin", "super_admin"]:
        raise HTTPException(status_code=403, detail="Only warehouse can ship orders")

    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if current_user.role == "warehouse" and order.get("status") != "confirmed":
        raise HTTPException(status_code=403, detail="Warehouse can only ship confirmed orders")

    lr_document_url = None
    if file and file.filename:
        content = await file.read()
        if os.environ.get('CLOUDINARY_API_KEY'):
            try:
                loop = asyncio.get_event_loop()
                def _upload_lr():
                    return cloudinary.uploader.upload(
                        content,
                        folder="priority_bags_lr",
                        resource_type="auto"
                    )
                result = await loop.run_in_executor(None, _upload_lr)
                lr_document_url = result.get("secure_url")
            except Exception as e:
                logging.error(f"LR upload to Cloudinary failed: {e}")

        if not lr_document_url:
            ext = os.path.splitext(file.filename)[1] or ".pdf"
            fname = f"{uuid.uuid4()}{ext}"
            fpath = UPLOAD_DIR / fname
            with open(fpath, "wb") as fw:
                fw.write(content)
            lr_document_url = f"/uploads/{fname}"

    update_data = {
        "status": "shipped",
        "lr_no": lr_no,
        "shipped_at": datetime.now(timezone.utc),
    }
    if notes:
        update_data["warehouse_notes"] = notes
    if lr_document_url:
        update_data["lr_document_url"] = lr_document_url

    old_status = order.get("status")
    await db.orders.update_one({"id": order_id}, {"$set": update_data})

    if old_status != "shipped":
        background_tasks.add_task(send_status_update_email, order, "shipped")
        distributor = await db.users.find_one({"id": order["user_id"]})
        dist_phone = (distributor.get("phone") if distributor else None) \
                     or order.get("shipping_address", {}).get("phone")
        order_number = order["order_number"]

        async def try_send_ship_notif():
            try:
                # 1. WhatsApp to distributor
                if dist_phone:
                    interakt_service.send_shipment_with_lr(dist_phone, order_number, lr_no, "distributor")

                # 2. Notify assigned salesperson via salesperson_id
                sp_id = distributor.get("salesperson_id") if distributor else None
                sr = await db.users.find_one({"id": sp_id, "role": "sales"}) if sp_id else None
                if sr:
                    if sr.get("phone"):
                        interakt_service.send_shipment_with_lr(sr["phone"], order_number, lr_no, "sales")
                    if sr.get("email"):
                        background_tasks.add_task(send_shipment_email_with_lr, order, lr_no, sr["email"])
                else:
                    logging.warning(f"No assigned salesperson for Order #{order_number} - skipping sales alerts")

                # 3. Email to distributor with LR
                if order.get("user_email"):
                    background_tasks.add_task(send_shipment_email_with_lr, order, lr_no, order["user_email"])

            except Exception as e:
                logging.error(f"Shipment notifications failed: {e}", exc_info=True)

        background_tasks.add_task(try_send_ship_notif)

    return {"message": "Order shipped", "lr_no": lr_no, "lr_document_url": lr_document_url}


@router.put("/orders/{order_id}/notes")
async def update_order_notes(
    order_id: str,
    notes: str = Body(..., embed=True),
    current_user: User = Depends(get_ops_user)
):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    await db.orders.update_one({"id": order_id}, {"$set": {"warehouse_notes": notes}})
    return {"message": "Notes updated"}


@router.put("/orders/{order_id}/items/quantity")
async def update_order_item_qty(
    order_id: str,
    product_id: str = Body(...),
    color: Optional[str] = Body(None),
    quantity: Optional[int] = Body(None),
    color_breakdown: Optional[dict] = Body(None),
    remark: Optional[str] = Body(None),
    background_tasks: BackgroundTasks = BackgroundTasks(),
    current_user: User = Depends(get_ops_user)
):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if current_user.role == "warehouse" and order.get("status") not in ["confirmed", "processing"]:
        raise HTTPException(status_code=403, detail="Warehouse can only edit confirmed or new processing orders")

    items = order.get('items', [])
    if not items:
        raise HTTPException(status_code=404, detail="No items found in this order")

    # Find all items matching this product_id
    matching_items = [i for i in items if i.get('product_id') == product_id]
    if not matching_items:
        matching_items = [i for i in items if i.get('product_name') == product_id]

    if not matching_items:
        raise HTTPException(status_code=404, detail=f"Product {product_id} not found in this order")

    updated = False
    old_qty = 0
    new_qty = 0
    diff = 0
    color_diffs = {}

    # Case A: Detailed color breakdown provided
    if color_breakdown and isinstance(color_breakdown, dict):
        old_qty = sum(i.get('quantity', 0) for i in matching_items)
        # Keys are a colour's ERP item code (SKU) when it has one — two colours can share a
        # name — else its name.
        product_doc = await db.products.find_one({"id": product_id}, {"_id": 0, "colors": 1}) or {}
        for col_name, target_qty in color_breakdown.items():
            t_qty = max(0, int(target_qty))
            m_item = next((i for i in matching_items if i.get('sku') and i.get('sku') == str(col_name)), None) \
                or next((i for i in matching_items if not i.get('sku') and (i.get('color') or '').strip().lower() == str(col_name).strip().lower()), None)
            if m_item:
                old_c = m_item.get('quantity', 0)
                c_diff = t_qty - old_c
                m_item['quantity'] = t_qty
                color_diffs[(m_item.get('color') or col_name, m_item.get('sku'))] = c_diff
            else:
                p_col = next((c for c in product_doc.get('colors') or [] if c.get('sku') and c.get('sku') == str(col_name)), None)
                new_item = {
                    "product_id": product_id,
                    "color": p_col['name'] if p_col else col_name,
                    "sku": p_col['sku'] if p_col else '',
                    "quantity": t_qty,
                    "price": matching_items[0].get('price', 0),
                    "product_name": matching_items[0].get('product_name')
                }
                items.append(new_item)
                matching_items.append(new_item)
                color_diffs[(new_item['color'], new_item['sku'])] = t_qty
        new_qty = sum(i.get('quantity', 0) for i in matching_items)
        diff = new_qty - old_qty
        updated = True

    # Case B: Specific single color provided
    elif color and color.strip().lower() not in ["all", "total", "standard", ""]:
        for item in matching_items:
            item_color = (item.get('color') or '').strip().lower()
            if (item.get('sku') and item.get('sku') == color.strip()) or item_color == color.strip().lower():
                old_qty = item.get('quantity', 0)
                target_q = max(0, int(quantity if quantity is not None else old_qty))
                diff = target_q - old_qty
                item['quantity'] = target_q
                color_diffs[(item.get('color') or color, item.get('sku'))] = diff
                new_qty = target_q
                updated = True
                break

    # Case C: Product-level total quantity edit
    if not updated:
        old_qty = sum(i.get('quantity', 0) for i in matching_items)
        target_q = max(0, int(quantity if quantity is not None else old_qty))
        new_qty = target_q
        diff = target_q - old_qty
        n_items = len(matching_items)

        if n_items == 1:
            matching_items[0]['quantity'] = target_q
            c_name = matching_items[0].get('color')
            color_diffs[(c_name, matching_items[0].get('sku'))] = diff
        else:
            base_q = target_q // n_items
            rem_q = target_q % n_items
            for idx, m_item in enumerate(matching_items):
                new_c_qty = base_q + (1 if idx < rem_q else 0)
                c_diff = new_c_qty - m_item.get('quantity', 0)
                m_item['quantity'] = new_c_qty
                c_name = m_item.get('color')
                color_diffs[(c_name, m_item.get('sku'))] = c_diff

        updated = True

    new_total = sum(i.get('price', 0) * i.get('quantity', 0) for i in items)
    update_payload: dict = {"items": items, "total_amount": round(new_total)}

    remark_text = remark or f"Quantity adjusted from {old_qty} to {new_qty}"
    remark_entry = {
        "text": remark_text,
        "by": current_user.name,
        "at": datetime.now(timezone.utc).isoformat(),
        "product_id": product_id,
        "color": color or "Total",
        "old_qty": old_qty,
        "new_qty": new_qty,
    }
    update_payload["$push"] = {"item_edit_remarks": remark_entry}  # type: ignore


    set_payload = {k: v for k, v in update_payload.items() if k != "$push"}
    push_payload = update_payload.get("$push")

    mongo_update: dict = {"$set": set_payload}
    if push_payload:
        mongo_update["$push"] = push_payload  # type: ignore

    await ensure_remarks_list(order_id)
    await db.orders.update_one({"id": order_id}, mongo_update)

    # Adjust live stock in products collection safely
    if order.get('status') not in ['cancelled', 'delivered']:
        try:
            if diff != 0:
                await db.products.update_one(
                    {"id": product_id},
                    {"$inc": {"stock": -diff}}
                )
            for (c_name, c_sku), c_diff in color_diffs.items():
                if c_diff != 0 and (c_sku or (c_name and c_name.lower() != 'standard')):
                    try:
                        await db.products.update_one(
                            {"id": product_id},
                            {"$inc": {"colors.$[elem].stock": -c_diff}},
                            array_filters=[color_filter(c_sku, c_name)]
                        )
                    except Exception as col_err:
                        logging.warning(f"Could not update color stock for {product_id} color {c_name}: {col_err}")
        except Exception as stock_err:
            logging.error(f"Stock adjustment error during quantity edit: {stock_err}")

    # WhatsApp Notifications (non-blocking)
    if remark:
        async def try_send_remarks():
            try:
                user = await db.users.find_one({"id": order.get("user_id")})
                if user and user.get("phone"):
                    interakt_service.send_order_edit_remark(
                        phone=user["phone"],
                        order_number=order.get("order_number", order_id),
                        remark=remark,
                        editor_role=current_user.role
                    )
                if user and user.get("email"):
                    background_tasks.add_task(send_order_edit_email, order, remark, current_user.role, user["email"])
            except Exception as e:
                logging.error(f"Failed to send remark notifications: {e}")

        background_tasks.add_task(try_send_remarks)

    return {"message": "Quantity updated successfully", "new_total": new_total}


@router.post("/orders/{order_id}/invoice/upload")
async def upload_and_parse_invoice(
    order_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_ops_user)
):
    """
    Uploads ERP Tax Invoice (PDF or Excel), parses invoice header details and line items,
    and returns a comparison against the existing order items.
    """
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    content = await file.read()
    if not content or len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    file_url = None
    if os.environ.get('CLOUDINARY_API_KEY'):
        try:
            loop = asyncio.get_event_loop()
            def _upload():
                return cloudinary.uploader.upload(
                    content,
                    folder="priority_bags_invoices",
                    resource_type="auto"
                )
            result = await loop.run_in_executor(None, _upload)
            file_url = result.get("secure_url")
        except Exception as e:
            logging.error(f"Invoice upload to Cloudinary failed: {e}")

    if not file_url:
        invoices_dir = UPLOAD_DIR / "invoices"
        invoices_dir.mkdir(exist_ok=True)
        ext = os.path.splitext(file.filename or "")[1] or ".pdf"
        clean_name = re.sub(r'[^a-zA-Z0-9_\-\.]', '_', file.filename or "invoice")
        fname = f"{order_id}_{uuid.uuid4().hex[:6]}_{clean_name}"
        fpath = invoices_dir / fname
        with open(fpath, "wb") as fw:
            fw.write(content)
        file_url = f"/uploads/invoices/{fname}"

    try:
        parsed_data = parse_invoice_file(content, file.filename or "invoice.pdf")
    except Exception as parse_err:
        logging.error(f"Invoice parsing failed: {parse_err}")
        raise HTTPException(status_code=422, detail=f"Failed to parse invoice: {str(parse_err)}")

    # Fetch DB products for catalog matching
    db_products = await db.products.find({}, {"_id": 0, "id": 1, "name": 1, "price": 1, "colors": 1}).to_list(1000)

    # Enrich existing order items with product names
    order_items = order.get("items", []) or []
    prod_name_map = {p["id"]: p.get("name") for p in db_products}
    for item in order_items:
        if not item.get("product_name") and item.get("product_id"):
            item["product_name"] = prod_name_map.get(item["product_id"], "Product")

    comparison = match_invoice_items(parsed_data["items"], order_items, db_products)

    order_total_qty = sum(int(i.get("quantity", 0)) for i in order_items)
    invoice_total_qty = parsed_data["metadata"].get("total_units") or sum(int(i.get("quantity", 0)) for i in parsed_data["items"])

    return {
        "file_url": file_url,
        "file_name": file.filename,
        "metadata": parsed_data["metadata"],
        "comparison": comparison,
        "summary": {
            "order_total_qty": order_total_qty,
            "invoice_total_qty": invoice_total_qty,
            "qty_diff": invoice_total_qty - order_total_qty,
            "order_total_amount": round(order.get("total_amount", 0)),
            "invoice_grand_total": round(parsed_data["metadata"].get("grand_total", 0)),
            "total_items_in_order": len(order_items),
            "total_items_in_invoice": len(parsed_data["items"])
        }
    }


@router.post("/orders/{order_id}/invoice/apply-sync")
async def apply_invoice_sync(
    order_id: str,
    payload: InvoiceSyncRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_ops_user)
):
    """
    Applies parsed and verified invoice line items and metadata to the order.
    Updates live product stock, order total, attaches invoice URL, LR No, Eway Bill No,
    and creates an audit log entry.
    """
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    old_items = order.get("items", []) or []
    
    # Calculate stock adjustments by comparing (product_id, color)
    # Lines are keyed by (product, ERP item code) when the colour has one — two colours can
    # share a name — else by (product, colour name).
    def line_key(p_id, color, sku):
        return (p_id, sku) if sku else (p_id, (color or "Standard").strip().title())

    old_qty_map, key_color = {}, {}
    for it in old_items:
        key = line_key(it.get("product_id"), it.get("color"), it.get("sku"))
        old_qty_map[key] = old_qty_map.get(key, 0) + int(it.get("quantity", 0))
        key_color[key] = (it.get("color") or "Standard").strip().title()

    new_items_list = []
    new_qty_map = {}
    total_amount = 0.0

    for it in payload.items:
        qty = int(it.quantity)
        if qty <= 0:
            continue
        p_id = it.product_id or str(uuid.uuid4())
        c_name = (it.color or "Standard").strip().title()
        price = float(it.price or 0.0)
        
        sku = (it.sku or "").strip()
        new_items_list.append({
            "product_id": p_id,
            "product_name": it.product_name or "Product",
            "color": c_name,
            "sku": sku,
            "quantity": qty,
            "price": price
        })
        key = line_key(p_id, c_name, sku)
        key_color[key] = c_name
        new_qty_map[key] = new_qty_map.get(key, 0) + qty
        total_amount += qty * price

    # Compute diffs for stock updates safely
    all_keys = set(old_qty_map.keys()).union(set(new_qty_map.keys()))
    if order.get("status") not in ["cancelled", "delivered"]:
        for key in all_keys:
            p_id, ident = key
            if not p_id or p_id.startswith("custom_"):
                continue
            c_name = key_color.get(key, ident)
            c_sku = ident if ident != c_name else None
            o_q = old_qty_map.get(key, 0)
            n_q = new_qty_map.get(key, 0)
            diff = n_q - o_q
            if diff != 0:
                try:
                    await db.products.update_one(
                        {"id": p_id},
                        {"$inc": {"stock": -diff}}
                    )
                    if c_sku or (c_name and c_name.lower() != "standard"):
                        await db.products.update_one(
                            {"id": p_id},
                            {"$inc": {"colors.$[elem].stock": -diff}},
                            array_filters=[color_filter(c_sku, c_name)]
                        )
                except Exception as stock_err:
                    logging.warning(f"Stock sync warning for {p_id} ({c_name}): {stock_err}")

    now_iso = datetime.now(timezone.utc).isoformat()
    update_fields: dict = {
        "items": new_items_list,
        "total_amount": round(total_amount),
        # Setting this takes the order out of transit in the ERP stock sync: the invoice
        # means the ERP closing stock now reflects these quantities itself.
        "invoice_synced_at": now_iso,
        "is_punched": True
    }
    if payload.invoice_no:
        update_fields["invoice_no"] = payload.invoice_no
    if payload.invoice_date:
        update_fields["invoice_date"] = payload.invoice_date
    if payload.lr_no:
        update_fields["lr_no"] = payload.lr_no
    if payload.eway_bill_no:
        update_fields["eway_bill_no"] = payload.eway_bill_no
    if payload.challan_no:
        update_fields["challan_no"] = payload.challan_no
    if payload.file_url:
        update_fields["invoice_url"] = payload.file_url

    # Remark audit entry
    remark_text = payload.remark or f"Invoice #{payload.invoice_no or ''} synced with {len(new_items_list)} items"
    remark_entry = {
        "text": remark_text,
        "by": current_user.name,
        "at": now_iso,
        "invoice_no": payload.invoice_no,
        "lr_no": payload.lr_no,
        "type": "invoice_sync"
    }

    await ensure_remarks_list(order_id)
    await db.orders.update_one(
        {"id": order_id},
        {
            "$set": update_fields,
            "$push": {"item_edit_remarks": remark_entry}
        }
    )

    refreshed_order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    return {
        "message": "Invoice quantities and details synced successfully",
        "order": refreshed_order
    }


@router.put("/orders/{order_id}/punch")
async def toggle_order_punch(
    order_id: str,
    is_punched: bool = Body(embed=True),
    current_user: User = Depends(get_admin_user)
):
    result = await db.orders.update_one(
        {"id": order_id},
        {"$set": {"is_punched": is_punched}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Order not found")
    return {"message": "Order punch status updated", "is_punched": is_punched}


@router.put("/orders/{order_id}/cancel")
async def cancel_order(order_id: str, current_user: User = Depends(get_current_user)):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # Who may cancel: admins any order; a distributor only their own; a salesperson only
    # orders of distributors assigned to them.
    role = current_user.role
    if role in ["admin", "super_admin"]:
        pass
    elif role == "distributor":
        if order.get('user_id') != current_user.id:
            raise HTTPException(status_code=403, detail="Access denied")
    elif role == "sales":
        owner = await db.users.find_one({"id": order.get('user_id')}, {"_id": 0, "salesperson_id": 1})
        if not owner or owner.get('salesperson_id') != current_user.id:
            raise HTTPException(status_code=403, detail="Access denied")
    else:
        raise HTTPException(status_code=403, detail="Access denied")

    if order.get('status') == 'cancelled':
        return {"message": "Order already cancelled"}
    if order.get('status') in ('shipped', 'delivered'):
        raise HTTPException(status_code=400, detail="Shipped orders cannot be cancelled")
    if role in ["sales", "distributor"] and order.get('status') != 'processing':
        raise HTTPException(status_code=400, detail="Only processing orders can be cancelled")

    # Flip the status in one atomic step and only restore stock if this request made the
    # change, so a double click or two people cancelling together return stock once.
    allowed_from = ['processing'] if role in ["sales", "distributor"] else [order.get('status')]
    flipped = await db.orders.find_one_and_update(
        {"id": order_id, "status": {"$in": allowed_from}},
        {"$set": {"status": "cancelled", "cancelled_by": current_user.id,
                  "cancelled_at": datetime.now(timezone.utc).isoformat()}}
    )
    if not flipped:
        return {"message": "Order already cancelled or changed. Please refresh."}

    await restore_order_stock(flipped)
    return {"message": "Order cancelled successfully"}


@router.delete("/orders/reset")
async def reset_orders(current_user: User = Depends(get_admin_user)):
    try:
        await db.orders.delete_many({})
        return {"message": "All orders deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Reset failed: {str(e)}")

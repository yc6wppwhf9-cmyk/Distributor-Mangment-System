import os
import logging
import base64
from pathlib import Path
from datetime import datetime

import resend

from ..database import db
from ..models import Product, Order
from ..services.pdf_service import _generate_order_pdf_bytes
from ..interakt_service import interakt_service


async def send_order_email(order: Order, admin_email: str, cc_email: str = None):
    logging.info(f"Attempting to send order emails for Order #{order.order_number} via Resend")

    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')

    if not resend.api_key or not sender_email:
        logging.warning("Resend not configured (Missing RESEND_API_KEY or SENDER_EMAIL). Email not sent.")
        return

    try:
        logging.info(f"   Using Sender: {sender_email}")

        # Fetch Distributor Details for more info
        distributor = await db.users.find_one({"id": order.user_id})
        dist_phone = distributor.get('phone', 'N/A') if distributor else 'N/A'
        dist_gst = distributor.get('gst_number', 'N/A') if distributor else 'N/A'

        # Consolidate items by Product ID
        consolidated_items = {}
        for item in order.items:
            pid = item.product_id
            if pid not in consolidated_items:
                prod = await db.products.find_one({"id": pid})
                p_name = prod.get('name', 'Unknown Product') if prod else pid
                consolidated_items[pid] = {
                    'name': p_name,
                    'quantity': 0,
                    'rate': getattr(item, 'price', 0),
                    'amount': 0
                }

            consolidated_items[pid]['quantity'] += item.quantity
            consolidated_items[pid]['amount'] += (item.quantity * getattr(item, 'price', 0))

        final_items_list = list(consolidated_items.values())

        # Prepare Attachments
        attachments = []

        # 1. PDF Attachment
        pdf_bytes = None
        try:
            pdf_bytes = _generate_order_pdf_bytes(
                order_number=order.order_number,
                user_name=order.user_name,
                user_email=order.user_email,
                dist_phone=dist_phone,
                dist_gst=dist_gst,
                shipping_address=order.shipping_address,
                total_amount=order.total_amount,
                final_items_list=final_items_list
            )
            if pdf_bytes:
                attachments.append({
                    "filename": f"Order_{order.order_number}_Summary.pdf",
                    "content": base64.b64encode(pdf_bytes).decode("utf-8")
                })
                logging.info("   PDF Summary attached")
        except Exception as pdf_err:
            logging.error(f"   PDF Generation Failed: {pdf_err}")

        # 2. Logo Attachment (for CID in HTML)
        logo_path = Path(__file__).parent.parent.parent / "frontend" / "public" / "pdf logo.png"
        if logo_path.exists():
            with open(logo_path, 'rb') as f:
                logo_bytes = f.read()
                attachments.append({
                    "filename": "logo.png",
                    "content": base64.b64encode(logo_bytes).decode("utf-8"),
                    "content_id": "logo_img"
                })

        # Prepare Items HTML
        items_html = ""
        for item_data in final_items_list:
            items_html += f"""
            <tr>
                <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; color: #1e293b;">{item_data['name']}</td>
                <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; text-align: center; color: #1e293b;">{item_data['quantity']}</td>
                <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; text-align: right; color: #1e293b;">&#8377;{round(item_data['rate']):,}</td>
                <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: 700; color: #1e293b;">&#8377;{round(item_data['amount']):,}</td>
            </tr>
            """

        html_content = f"""
        <html>
            <body style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #1e293b; background-color: #f8fafc; padding: 40px 0;">
                <div style="max-width: 650px; margin: 0 auto; background: #ffffff; border-radius: 24px; overflow: hidden; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);">
                    <div style="background: #0f172a; padding: 40px; text-align: center;">
                        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 900; letter-spacing: -0.025em; text-transform: uppercase;">Order Placed</h1>
                        <p style="color: #94a3b8; margin: 8px 0 0 0; font-weight: 600;">Order #{order.order_number}</p>
                    </div>
                    <div style="padding: 40px;">
                        <div style="background: #f1f5f9; padding: 24px; border-radius: 16px; margin-bottom: 32px;">
                            <h3 style="margin-top: 0; color: #0f172a; font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 16px;">Distributor Information</h3>
                            <table style="width: 100%; font-size: 14px;">
                                <tr><td style="color: #64748b; padding-bottom: 8px; width: 120px;">Name</td><td style="font-weight: 700;">{order.user_name}</td></tr>
                                <tr><td style="color: #64748b; padding-bottom: 8px;">Email</td><td style="font-weight: 700;">{order.user_email}</td></tr>
                                <tr><td style="color: #64748b; padding-bottom: 8px;">Phone</td><td style="font-weight: 700;">{dist_phone}</td></tr>
                                <tr><td style="color: #64748b; padding-bottom: 8px;">GSTIN</td><td style="font-weight: 700;">{dist_gst}</td></tr>
                            </table>
                        </div>
                        <h3 style="color: #0f172a; font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 16px;">Order Breakdown</h3>
                        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                            <thead>
                                <tr style="text-align: left; color: #64748b;">
                                    <th style="padding: 12px; border-bottom: 2px solid #f1f5f9;">Product</th>
                                    <th style="padding: 12px; border-bottom: 2px solid #f1f5f9; text-align: center;">Qty</th>
                                    <th style="padding: 12px; border-bottom: 2px solid #f1f5f9; text-align: right;">Rate</th>
                                    <th style="padding: 12px; border-bottom: 2px solid #f1f5f9; text-align: right;">Amount</th>
                                </tr>
                            </thead>
                            <tbody>{items_html}</tbody>
                        </table>
                        <div style="text-align: right; margin-top: 32px; padding: 24px; background: #0f172a; color: #ffffff; border-radius: 16px;">
                            <span style="font-size: 14px; font-weight: 600; color: #94a3b8;">Total Order Value</span>
                            <div style="font-size: 28px; font-weight: 900;">&#8377;{int(order.total_amount):,}</div>
                        </div>
                        <div style="margin-top: 32px;">
                            <h3 style="color: #0f172a; font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 12px;">Shipping Details</h3>
                            <div style="color: #475569; font-size: 14px; background: #f8fafc; padding: 20px; border-radius: 16px; border: 1px solid #f1f5f9;">
                                <strong>{order.shipping_address.get('address', '')}</strong><br>
                                {order.shipping_address.get('city', '')}{', ' + order.shipping_address.get('state') if order.shipping_address.get('state') else ''} {order.shipping_address.get('pincode', '')}<br>
                                <span style="display: block; margin-top: 8px; font-weight: 600;">Phone: {order.shipping_address.get('phone', '')}</span>
                            </div>
                        </div>
                    </div>
                    <div style="background: #f8fafc; padding: 32px; text-align: center; border-top: 1px solid #f1f5f9;">
                        <img src="cid:logo_img" alt="Priority Bags" style="height: 30px; margin-bottom: 16px; filter: grayscale(1); opacity: 0.5;">
                        <p style="color: #94a3b8; font-size: 12px; margin: 0; font-weight: 600;">High Spirit Commercial Ventures Pvt. Ltd</p>
                    </div>
                </div>
            </body>
        </html>
        """

        # Send notification to salesperson (primary) with admin CC
        notif_payload = {
            "from": sender_email,
            "to": admin_email,
            "subject": f"Order Placed: #{order.order_number} from {order.user_name}",
            "html": html_content,
            "attachments": attachments
        }
        if cc_email:
            notif_payload["cc"] = [cc_email]
        resend.Emails.send(notif_payload)
        logging.info(f"   Order notification sent to {admin_email}" + (f" (CC: {cc_email})" if cc_email else ""))

        # Send Distributor Email
        resend.Emails.send({
            "from": sender_email,
            "to": order.user_email,
            "subject": f"Order Placed: #{order.order_number} - Priority Bags",
            "html": html_content,
            "attachments": attachments
        })
        logging.info(f"   Distributor notification sent to {order.user_email}")

    except Exception as global_err:
        logging.error(f"Global error in send_order_email (Resend): {str(global_err)}")


async def send_new_product_email(product: Product):
    logging.info(f"Preparing to send new product email for: {product.name} via Resend")

    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')

    if not resend.api_key or not sender_email:
        logging.warning("Resend not configured. New product email skipped.")
        return

    # 1. Fetch all distributors
    distributors = await db.users.find({"role": "distributor"}, {"email": 1, "phone": 1, "name": 1, "_id": 0}).to_list(1000)
    recipient_emails = [d['email'] for d in distributors if d.get('email')]

    if not recipient_emails:
        logging.info("No distributor emails found to notify.")
        return

    # 2. Prepare Email Content
    try:
        image_url = product.images[0] if product.images else "https://via.placeholder.com/400x300?text=No+Image"
        product_link = f"https://prioritybags.com/products/{product.id}"

        html_content = f"""
        <!DOCTYPE html>
        <html>
        <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc;">
                <tr>
                    <td align="center" style="padding: 40px 0;">
                        <table border="0" cellpadding="0" cellspacing="0" width="600" style="background-color: #ffffff; max-width: 600px; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
                            <tr>
                                <td align="center" style="background-color: #0f172a; padding: 40px;">
                                    <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em;">New Arrival!</h1>
                                    <p style="color: #94a3b8; margin: 8px 0 0 0; font-size: 16px;">Check out our latest addition</p>
                                </td>
                            </tr>
                            <tr>
                                <td align="center" style="background-color: #ffffff; padding: 0;">
                                    <img src="{image_url}" alt="{product.name}" style="display: block; width: 100%; max-height: 400px; object-fit: cover;">
                                </td>
                            </tr>
                            <tr>
                                <td style="padding: 40px;">
                                    <h2 style="color: #0f172a; margin: 0 0 8px 0; font-size: 24px; font-weight: 700;">{product.name}</h2>
                                    <p style="color: #64748b; font-size: 14px; margin: 0 0 24px 0; text-transform: uppercase; letter-spacing: 0.05em;">{product.category} / {product.sub_category}</p>
                                    <p style="color: #334155; font-size: 16px; line-height: 1.6; margin-bottom: 24px;">{product.description[:200]}...</p>
                                    <div style="background-color: #f1f5f9; padding: 20px; border-radius: 8px; text-align: center; margin-bottom: 32px;">
                                        <p style="color: #64748b; font-size: 12px; margin: 0 0 4px 0; font-weight: 600; text-transform: uppercase;">Wholesale Price</p>
                                        <p style="color: #0f172a; font-size: 32px; margin: 0; font-weight: 900;">&#8377;{int(product.price):,}</p>
                                    </div>
                                    <table border="0" cellpadding="0" cellspacing="0" width="100%">
                                        <tr><td align="center"><a href="{product_link}" style="display: inline-block; background-color: #2563eb; color: #ffffff; font-size: 16px; font-weight: 600; text-decoration: none; padding: 16px 32px; border-radius: 8px;">View on Portal</a></td></tr>
                                    </table>
                                </td>
                            </tr>
                            <tr>
                                <td align="center" style="background-color: #f8fafc; padding: 32px; border-top: 1px solid #f1f5f9; color: #94a3b8; font-size: 12px;">
                                    <p style="margin: 0 0 8px 0;">Priority Bags - High Spirit Commercial Ventures Pvt. Ltd</p>
                                    <p style="margin: 0;">You are receiving this email as a registered distributor.</p>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
            </table>
        </body>
        </html>
        """

        # 3. Send WhatsApp Notification to Admin via Interakt
        try:
            interakt_service.send_new_product_launch(
                phone=os.getenv("WHATSAPP_ADMIN_NUMBER"),
                product_name=product.name,
                category=product.category
            )
        except Exception as tg_err:
            logging.error(f"Failed to send Interakt notification: {tg_err}")

        # 4. Send Email Notifications via Resend
        logging.info(f"Sending new product email to {len(recipient_emails)} distributors via Resend...")
        for email_addr in recipient_emails:
            try:
                resend.Emails.send({
                    "from": sender_email,
                    "to": email_addr,
                    "subject": f"New Arrival: {product.name}",
                    "html": html_content
                })
            except Exception as e:
                logging.error(f"Failed to email {email_addr} via Resend: {e}")

        logging.info("New product notifications completed.")

    except Exception as e:
        logging.error(f"Error in send_new_product_email (Resend): {e}")

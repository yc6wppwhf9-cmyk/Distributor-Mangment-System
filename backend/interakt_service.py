import os
import logging
import requests
import re
from dotenv import load_dotenv

load_dotenv()

class InteraktService:
    """
    Interakt WhatsApp Business API service.
    Replaces Meta Cloud API with a simpler, BSP-managed interface.
    
    Setup:
        1. Get API Key from Interakt Dashboard -> Developer Settings.
        2. Set INTERAKT_API_KEY in .env.
        3. Ensure templates are approved and synced in Interakt.
    """

    def __init__(self):
        self.api_key = os.getenv("INTERAKT_API_KEY", "")
        self.admin_phone = os.getenv("WHATSAPP_ADMIN_NUMBER", "")
            self.warehouse_phone = os.getenv("WHATSAPP_WAREHOUSE_NUMBER", "")
        self.base_url = "https://api.interakt.ai/v1/public/message/"

    def _normalize_phone(self, phone):
        """Ensure phone number has country code for Interakt."""
        if not phone:
            return None
        phone = str(phone).strip().replace(" ", "").replace("-", "").replace("+", "")
        
        # If starts with 0 and is 11 digits, remove 0 and add 91 (Common in India)
        if phone.startswith("0") and len(phone) == 11:
            phone = f"91{phone[1:]}"
        # Default to India (+91) if 10 digits
        elif len(phone) == 10:
            phone = f"91{phone}"
            
        return phone

    def _sanitize_value(self, val):
        """Sanitize values for Interakt (no tabs, newlines, or >2 consecutive spaces)."""
        if not val:
            return ""
        s = str(val)
        # Replace newlines and tabs with single space
        s = s.replace("\n", " ").replace("\r", " ").replace("\t", " ")
        # Remove multiple spaces
        s = re.sub(r'\s{2,}', ' ', s)
        return s.strip()

    def send_template_message(self, phone, template_name, body_values=None, header_values=None):
        """
        Core method: send a template message via Interakt.
        """
        if not self.api_key:
            logging.warning("⚠️ INTERAKT_API_KEY not configured. Skipping WhatsApp notification.")
            return None

        phone = self._normalize_phone(phone)
        if not phone:
            return None

        payload = {
            "fullPhoneNumber": phone,
            "type": "Template",
            "template": {
                "name": template_name,
                "languageCode": "en",
                "bodyValues": [self._sanitize_value(v) for v in (body_values or [])]
            }
        }

        if header_values:
            payload["template"]["headerValues"] = header_values

        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Basic {self.api_key}"
        }

        try:
            response = requests.post(self.base_url, json=payload, headers=headers, timeout=10)
            data = response.json()

            if response.status_code not in [200, 201, 202]:
                logging.error(f"❌ Interakt API Error [{response.status_code}] template={template_name} phone={phone}: {data}")
                return None

            # Log full response so template rejections (wrong variable count, unapproved) are visible
            result_msg = data.get('message') or data.get('result') or 'queued'
            logging.info(f"✅ Interakt WhatsApp to {phone} | template={template_name} | response={result_msg}")
            if not data.get('result') and not data.get('success') and 'error' in str(data).lower():
                logging.warning(f"⚠️ Interakt accepted request but response looks like an error: {data}")
            return data
        except Exception as e:
            logging.error(f"❌ Interakt send failed: {e}")
            return None

    # ─── Order Notifications ────────────────────────────────────────────

    def send_order_confirmation(
        self,
        phone,
        customer_name=None,
        order_id=None,
        item_list=None,
        total_qty=None,
        amount=None,
        pdf_url=None,
        **kwargs
    ):
        """Send order confirmation to distributor (text only — no PDF attachment).
        
        PDF is sent via email separately. Passing a pdf_url to WhatsApp header
        causes Meta error 131053 (media upload failure), so we always use
        header_values=None here regardless of whether a pdf_url is provided.
        
        Template: order_confirmation_
        Body: {{1}} = Customer Name, {{2}} = Order ID, {{3}} = Item List,
              {{4}} = Total Qty, {{5}} = Amount
        """
        if customer_name is None:
            customer_name = kwargs.get("user_name") or kwargs.get("name") or "Distributor"

        return self.send_template_message(
            phone=phone,
            template_name="order_confirmation_",
            header_values=None,  # PDF skipped on WhatsApp — sent via email instead
            body_values=[
                str(customer_name),
                str(order_id),
                str(item_list),
                str(total_qty),
                str(amount)
            ]
        )

    def send_admin_order_alert(self, user_name, product_names, total_qty, amount, phone=None):
        """Send a detailed order alert to the admin's or salesperson's WhatsApp."""
        target_phone = phone or self.admin_phone
        if not target_phone:
            return None
        
        # Template: admin_order_alert
        # Vars: {{1}} = Distributor Name, {{2}} = Product Names, {{3}} = Total Qty, {{4}} = Total Amount
        return self.send_template_message(
            phone=target_phone,
            template_name="admin_order_alert_qs",
            body_values=[str(user_name), str(product_names), str(total_qty), str(amount)]
        )

    def send_order_status_update(self, phone, order_number, status):
        """Send status update to distributor."""
        # Template: order_status_update
        # Vars: {{1}} = Order Number, {{2}} = New Status
        return self.send_template_message(
            phone=phone,
            template_name="order_status_update",
            body_values=[str(order_number), str(status).upper()]
        )

    def send_order_pdf_document(self, phone, pdf_url, order_number, distributor_name, amount):
        """
        Send the order PDF summary as a WhatsApp document.

        Requires an Interakt template named 'order_summary_pdf' with:
          - Header type: Document
          - Body variables: {{1}} distributor name, {{2}} order number, {{3}} amount
        """
        return self.send_template_message(
            phone=phone,
            template_name="order_summary_pdf",
            header_values=[str(pdf_url)],
            body_values=[str(distributor_name), str(order_number), str(amount)]
        )

    # ─── Admin Alerts ───────────────────────────────────────────────────

    def send_admin_alert(self, message):
        """Send a general alert to the admin's WhatsApp."""
        if not self.admin_phone:
            logging.warning("⚠️ WHATSAPP_ADMIN_NUMBER not set. Skipping admin alert.")
            return None

        # Template: admin_alert
        # Vars: {{1}} = Message text
        return self.send_template_message(
            phone=self.admin_phone,
            template_name="admin_alert",
            body_values=[str(message)]
        )

    def send_warehouse_alert(self, order_number, distributor_name, item_summary, total_amount):
        """Notify warehouse team when a new order is placed and needs review/confirmation."""
        if not self.warehouse_phone:
            logging.warning("⚠️ WHATSAPP_WAREHOUSE_NUMBER not set. Skipping warehouse alert.")
            return None

        message = (
            f"📦 New Order Placed – Please Review & Confirm!\n\n"
            f"Order: #{order_number}\n"
            f"Distributor: {distributor_name}\n"
            f"Items: {item_summary}\n"
            f"Value: ₹{total_amount}"
        )
        return self.send_template_message(
            phone=self.warehouse_phone,
            template_name="admin_alert",
            body_values=[message]
        )

    def send_order_edit_remark(self, phone, order_number, remark, editor_role):
        """Notify distributor or sales team that an order item was modified."""
        message = (
            f"Order Update: #{order_number}\n\n"
            f"The {editor_role} team has modified items in this order due to stock availability.\n\n"
            f"Remark: {remark}"
        )
        return self.send_template_message(
            phone=phone,
            template_name="admin_alert",
            body_values=[message]
        )

    def send_shipment_with_lr(self, phone, order_number, lr_no, recipient_role):
        """Notify distributor or sales team that an order has shipped with its LR number."""
        if recipient_role == "sales":
            message = f"Shipment Update\n\nOrder #{order_number} for your zone has been dispatched.\nLR Number: {lr_no}"
        else:
            message = f"Shipment Update\n\nYour Order #{order_number} has been dispatched.\nLR Number: {lr_no}\n\nYou can track this with your transport provider."
        
        return self.send_template_message(
            phone=phone,
            template_name="admin_alert",
            body_values=[message]
        )



    # ─── Product Notifications ──────────────────────────────────────────

    def send_restock(self, phone, customer_name, product_name, stock_qty, price):
        """Notify distributor that a product is back in stock."""
        # Template: restock_
        # {{1}} = Distributor Name, {{2}} = Product Name, {{3}} = Stock Qty, {{4}} = Price
        return self.send_template_message(
            phone=phone,
            template_name="restock_",
            body_values=[str(customer_name), str(product_name), str(stock_qty), str(int(price))]
        )

    def send_new_product_launch(self, phone, product_name, category):
        """Send new product announcement to distributor."""
        # Template: new_product_launch
        # Vars: {{1}} = Product Name, {{2}} = Category
        return self.send_template_message(
            phone=phone,
            template_name="new_product_launch",
            body_values=[str(product_name), str(category)]
        )

    def test_connection(self):
        """Verify API key by sending a test message to admin."""
        if not self.api_key:
            return {"ok": False, "error": "INTERAKT_API_KEY not set"}
        
        if not self.admin_phone:
            return {"ok": False, "error": "WHATSAPP_ADMIN_NUMBER not set for testing"}

        result = self.send_admin_alert("🔧 Priority Bags: Interakt API connection test successful!")
        if result:
            return {"ok": True, "message": "Test message sent to admin"}
        return {"ok": False, "error": "Failed to send test message. Check API key and Admin phone."}


# Singleton instance
interakt_service = InteraktService()

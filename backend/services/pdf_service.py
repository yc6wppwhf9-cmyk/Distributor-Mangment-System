import logging
from datetime import datetime
from pathlib import Path


def _generate_order_pdf_bytes(order_number, user_name, user_email, dist_phone, dist_gst,
                               shipping_address, total_amount, final_items_list):
    """Generate PDF bytes for an order summary. Returns bytes or None on failure."""
    try:
        from fpdf import FPDF

        pdf = FPDF()
        pdf.add_page()

        logo_path = Path(__file__).parent.parent.parent / "frontend" / "public" / "pdf logo.png"
        if logo_path.exists():
            pdf.image(str(logo_path), 10, 8, 33)

        def clean_text(text):
            if not text:
                return ""
            return str(text).encode('latin-1', 'replace').decode('latin-1')

        pdf.set_font("Arial", 'B', 16)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(0, 10, clean_text("ORDER SUMMARY"), 0, 1, 'R')

        pdf.set_font("Arial", 'B', 10)
        pdf.set_text_color(100, 116, 139)
        pdf.cell(0, 6, clean_text("HIGH SPIRIT COMMERCIAL VENTURES PVT. LTD"), 0, 1, 'R')
        pdf.ln(15)

        pdf.set_text_color(15, 23, 42)
        pdf.set_font("Arial", 'B', 12)
        pdf.cell(95, 10, clean_text(f"Order #: {order_number}"), 0, 0)
        pdf.cell(95, 10, clean_text(f"Order Date: {datetime.now().strftime('%d/%m/%Y')}"), 0, 1, 'R')
        pdf.ln(5)

        pdf.set_font("Arial", 'B', 10)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(95, 8, clean_text("DISTRIBUTOR DETAILS"), 0, 0)
        pdf.cell(95, 8, clean_text("SHIPPING ADDRESS"), 0, 1)

        pdf.set_font("Arial", '', 9)
        pdf.set_text_color(71, 85, 105)

        details_y = pdf.get_y()
        pdf.cell(95, 6, clean_text(f"Name: {user_name}"), 0, 0)

        addr = clean_text(shipping_address.get('address', ''))
        city = clean_text(shipping_address.get('city', ''))
        state = clean_text(shipping_address.get('state', ''))
        pin = clean_text(shipping_address.get('pincode', ''))
        pdf.multi_cell(95, 6, f"{addr}, {city}, {state} {pin}")

        pdf.set_xy(10, details_y + 6)
        pdf.cell(95, 6, clean_text(f"Email: {user_email}"), 0, 1)
        pdf.cell(95, 6, clean_text(f"Phone: {dist_phone}"), 0, 1)
        pdf.cell(95, 6, clean_text(f"GSTIN: {dist_gst}"), 0, 1)
        pdf.ln(10)

        pdf.set_fill_color(15, 23, 42)
        pdf.set_text_color(255, 255, 255)
        pdf.set_font("Arial", 'B', 10)
        pdf.cell(110, 10, clean_text(" Product"), 1, 0, 'L', True)
        pdf.cell(20, 10, clean_text("Qty"), 1, 0, 'C', True)
        pdf.cell(30, 10, clean_text("Rate"), 1, 0, 'R', True)
        pdf.cell(30, 10, clean_text("Amount"), 1, 1, 'R', True)

        pdf.set_text_color(15, 23, 42)
        pdf.set_font("Arial", '', 9)
        for item_data in final_items_list:
            name = item_data['name']
            qty = item_data['quantity']
            rate = round(item_data['rate'])
            amount = round(item_data['amount'])
            pdf.cell(110, 10, clean_text(f" {str(name)[:50]}"), 1)
            pdf.cell(20, 10, clean_text(str(qty)), 1, 0, 'C')
            pdf.cell(30, 10, clean_text(f"Rs.{rate:,}"), 1, 0, 'R')
            pdf.cell(30, 10, clean_text(f"Rs.{amount:,}"), 1, 1, 'R')

        pdf.ln(5)
        pdf.set_font("Arial", 'B', 12)
        pdf.cell(190, 10, clean_text(f"TOTAL VALUE: Rs.{int(total_amount):,}"), 0, 1, 'R')

        pdf.ln(20)
        pdf.set_font("Arial", 'I', 8)
        pdf.set_text_color(100, 116, 139)
        pdf.multi_cell(190, 5, clean_text(
            "Note: This is a system generated order summary. "
            "You can cancel your order from the portal before it is confirmed."
        ), 0, 'C')

        return bytes(pdf.output())
    except Exception as e:
        logging.error(f"PDF generation failed: {e}")
        return None

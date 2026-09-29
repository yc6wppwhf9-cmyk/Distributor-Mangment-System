import io
import re
import os
import logging
from typing import List, Dict, Any, Optional, Tuple
from datetime import datetime, timezone
import pdfplumber
import pandas as pd
from ..config import COLOR_CODE_MAP, COLOR_HEX_MAP

logger = logging.getLogger(__name__)

# Normalize color strings / codes
def extract_color_from_text(text: str) -> Optional[str]:
    if not text:
        return None
    upper = text.upper()
    
    # Check multi-word colors first
    for color_name in ['TURQUOISE BLUE', 'NAVY BLUE', 'ROYAL BLUE', 'DARK GREEN', 'MINT GREEN',
                       'LIGHT PINK', 'ARCTIC BLUE', 'SKY BLUE', 'AIRPORT BLUE', 'BLUSH PINK',
                       'NEON ORANGE', 'NEON GREEN', 'LIGHT PARROT GREEN', 'LIGHT GREY', 'FUTURE DUSK',
                       'LIGHT FUTURE DUSK', 'MUD BROWN', 'DARK GREY']:
        if color_name in upper:
            return color_name.title()

    # Check color codes from COLOR_CODE_MAP (e.g. BLK, DGR, NBL, GRY, etc.)
    tokens = re.findall(r'[A-Za-z]+', upper)
    for t in reversed(tokens):
        if t in COLOR_CODE_MAP:
            return COLOR_CODE_MAP[t]
        for single in ['BLACK', 'PINK', 'RED', 'YELLOW', 'LAVENDER', 'BEIGE', 'PLUM', 'MAROON',
                       'BROWN', 'GREY', 'GRAY', 'WHITE', 'OLIVE', 'TAN', 'ORANGE', 'PURPLE', 'CREAM', 'MIX']:
            if t == single:
                return single.title() if single != 'GRAY' else 'Grey'

    return None


def clean_product_tokens(text: str) -> set:
    """Extract significant keywords/tokens from product description."""
    cleaned = re.sub(r'[^a-zA-Z0-9\s]', ' ', text.upper())
    tokens = set(cleaned.split())
    # remove noise words
    noise = {
        'PRIORITY', 'BAG', 'BAGS', 'LAPTOP', 'COLLEGE', 'BACKPACK', 'LUGGAGE',
        'PCS', 'PC', 'PCS.', 'INV', 'NO', 'MODEL', 'NEW', 'SERIES', 'MANUFACTURED',
        'GROUP', 'ITEM', 'VALUE', 'RATE', 'UOM', 'QTY', 'CODE'
    }
    meaningful = {t for t in tokens if t not in noise and len(t) > 1}
    return meaningful


def is_header_or_footer_line(line: str) -> bool:
    """Check if a line is a header, group category, or footer line that should not be appended to item description."""
    l_upper = line.strip().upper()
    if not l_upper:
        return True
    
    prefixes = [
        'TOTAL', 'GRAND', '*', 'TAX', 'CIN', 'LR', 'INVOICE', 'HSN/SAC', 'HSN',
        'EWAY', 'CHALLAN', 'BUYER', 'TERMS', 'DECLARATION', 'PAGE', 'OUTPUT',
        'BAGS MANUFACTURED', 'GROUP / ITEM', 'HIGH SPIRIT', 'KHATA NO', 'GSTIN',
        'BILL TO', 'SHIP TO', 'TRANSPORTER', 'AGENT NAME', 'IRN', 'ACK',
        'DISCOUNT', 'INTEGRATED GST', 'ROUND OFF', 'AMOUNT IN WORDS', 'TAXABLE',
        'PREPARED BY', 'CHECKED BY', 'DELIVERED BY', 'AUTHORIZED', 'PRINT DATE',
        'SO NO'
    ]
    return any(l_upper.startswith(p) for p in prefixes)


def parse_invoice_pdf(file_bytes: bytes) -> Dict[str, Any]:
    """
    Parses ERP / Tax Invoice PDF bytes and extracts metadata and line items.
    """
    metadata = {
        "invoice_no": None,
        "invoice_date": None,
        "lr_no": None,
        "eway_bill_no": None,
        "challan_no": None,
        "buyer_name": None,
        "grand_total": 0.0,
        "total_units": 0
    }
    items: List[Dict[str, Any]] = []

    with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
        all_pages_text = [p.extract_text() or '' for p in pdf.pages]
        combined_text = '\n'.join(all_pages_text)

        # 1. Metadata Extraction
        # Invoice No
        inv_no_match = re.search(r'Invoice\s*No\.?\s*:\s*([A-Za-z0-9\-\/]+)', combined_text, re.IGNORECASE)
        if inv_no_match:
            metadata["invoice_no"] = inv_no_match.group(1).strip()

        # Date
        date_match = re.search(r'Date\s*:\s*(\d{1,2}[-\/\.][A-Za-z0-9]+[-\/\.]\d{2,4})', combined_text, re.IGNORECASE)
        if not date_match:
            date_match = re.search(r'Dated?\s*:\s*(\d{1,2}[-\/\.][A-Za-z0-9]+[-\/\.]\d{2,4})', combined_text, re.IGNORECASE)
        if date_match:
            metadata["invoice_date"] = date_match.group(1).strip()

        # LR No
        lr_match = re.search(r'LR\s*No\.?\s*:\s*([A-Za-z0-9\-\/]+)', combined_text, re.IGNORECASE)
        if lr_match:
            metadata["lr_no"] = lr_match.group(1).strip()

        # E-way Bill No
        eway_match = re.search(r'e-?Way\s*Bill\s*(?:No|No\.|Number)?\s*:\s*(\d+)', combined_text, re.IGNORECASE)
        if eway_match:
            metadata["eway_bill_no"] = eway_match.group(1).strip()

        # Challan No / Delivery Note
        challan_match = re.search(r'(?:Challan|Delivery\s*Note)\s*No\.?\s*:\s*([A-Za-z0-9\-\/]+)', combined_text, re.IGNORECASE)
        if challan_match:
            metadata["challan_no"] = challan_match.group(1).strip()

        # Grand Total
        gt_match = re.search(r'Grand\s*Total\s*₹?\s*([\d,]+\.?\d*)', combined_text, re.IGNORECASE)
        if gt_match:
            try:
                metadata["grand_total"] = float(gt_match.group(1).replace(',', ''))
            except ValueError:
                pass

        # Total Units
        tot_units_match = re.search(r'Total\s+([\d,]+)\s+[\d,]+\.\d{2}', combined_text, re.IGNORECASE)
        if not tot_units_match:
            tot_units_match = re.search(r'Total\s+([\d,]+)\s+(?:PCS|Pcs|pcs)', combined_text, re.IGNORECASE)
        if tot_units_match:
            try:
                metadata["total_units"] = int(tot_units_match.group(1).replace(',', ''))
            except ValueError:
                pass

        # Buyer Name
        buyer_match = re.search(r'Bill\s*To\s*:\s*([^\n\r]+?)(?:\s+Ship\s*To|$)', combined_text, re.IGNORECASE)
        if not buyer_match:
            buyer_match = re.search(r'Buyer\s*(?:\(Bill to\))?\s*:\s*([^\n\r]+)', combined_text, re.IGNORECASE)
        if buyer_match:
            metadata["buyer_name"] = buyer_match.group(1).strip()

        # 2. Line Items Extraction
        item_pattern = re.compile(
            r'^(INV\d+|[A-Z0-9\-_]{5,20})\s+(.+?)\s+(\d{6,8})\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+(?:PCS|Pcs|PCS\.|pcs|BOX|Box|NOS|Nos|Units?)\s+([\d,]+\.?\d*)',
            re.MULTILINE | re.IGNORECASE
        )

        lines = combined_text.split('\n')
        for idx, line in enumerate(lines):
            m = item_pattern.match(line.strip())
            if m:
                inv_code, desc, hsn, qty_str, rate_str, amount_str = m.groups()
                desc_full = desc.strip()
                # Check next 1-2 lines for continuation of product description or color
                for offset in [1, 2]:
                    if idx + offset < len(lines):
                        next_l = lines[idx + offset].strip()
                        if next_l and not item_pattern.match(next_l) and not is_header_or_footer_line(next_l):
                            desc_full += ' ' + next_l
                        else:
                            break

                try:
                    qty = float(qty_str.replace(',', ''))
                    rate = float(rate_str.replace(',', ''))
                    amount = float(amount_str.replace(',', ''))
                except ValueError:
                    continue

                color = extract_color_from_text(desc_full) or 'Standard'

                items.append({
                    "code": inv_code,
                    "description": desc_full,
                    "hsn": hsn,
                    "quantity": int(qty),
                    "rate": rate,
                    "amount": amount,
                    "color": color,
                    "tokens": clean_product_tokens(desc_full)
                })

    if metadata["total_units"] == 0 and items:
        metadata["total_units"] = sum(i["quantity"] for i in items)
    if metadata["grand_total"] == 0 and items:
        metadata["grand_total"] = sum(i["amount"] for i in items)

    return {
        "metadata": metadata,
        "items": items
    }


def parse_invoice_excel(file_bytes: bytes) -> Dict[str, Any]:
    """
    Parses Excel/CSV invoices and extracts items and metadata.
    """
    metadata = {
        "invoice_no": None,
        "invoice_date": None,
        "lr_no": None,
        "eway_bill_no": None,
        "challan_no": None,
        "buyer_name": None,
        "grand_total": 0.0,
        "total_units": 0
    }
    items = []

    try:
        df = pd.read_excel(io.BytesIO(file_bytes))
    except Exception:
        df = pd.read_csv(io.BytesIO(file_bytes))

    cols = {str(c).strip().lower(): c for c in df.columns}

    # ERP item code (INV...): a "code"/"sku"/"alias" column, else any column mostly holding INV codes
    code_col = next((cols[k] for k in cols if any(x in k for x in ['code', 'sku', 'alias']) and 'hsn' not in k), None)
    if code_col is None:
        for c in df.columns:
            vals = df[c].dropna().astype(str).str.strip()
            if len(vals) and vals.str.match(r'^INV\d+$', case=False).mean() > 0.5:
                code_col = c
                break

    desc_col = next((cols[k] for k in cols if cols[k] != code_col and any(x in k for x in ['description', 'particulars', 'item', 'product', 'model'])), None)
    qty_col = next((cols[k] for k in cols if any(x in k for x in ['qty', 'quantity', 'units', 'billed qty'])), None)
    rate_col = next((cols[k] for k in cols if any(x in k for x in ['rate', 'price', 'unit price', 'mrp'])), None)
    amount_col = next((cols[k] for k in cols if any(x in k for x in ['amount', 'total', 'net amount', 'taxable'])), None)
    hsn_col = next((cols[k] for k in cols if 'hsn' in k or 'sac' in k), None)
    color_col = next((cols[k] for k in cols if 'color' in k or 'colour' in k), None)

    for _, row in df.iterrows():
        if desc_col and pd.notna(row[desc_col]):
            desc = str(row[desc_col]).strip()
            if not desc or desc.lower().startswith('total') or desc.lower().startswith('grand'):
                continue
            
            try:
                qty = int(float(str(row.get(qty_col, 1)).replace(',', ''))) if qty_col and pd.notna(row.get(qty_col)) else 1
            except:
                qty = 1

            try:
                rate = float(str(row.get(rate_col, 0)).replace(',', '')) if rate_col and pd.notna(row.get(rate_col)) else 0.0
            except:
                rate = 0.0

            try:
                amt = float(str(row.get(amount_col, rate * qty)).replace(',', '')) if amount_col and pd.notna(row.get(amount_col)) else (rate * qty)
            except:
                amt = rate * qty

            color = str(row[color_col]).strip() if (color_col and pd.notna(row.get(color_col))) else (extract_color_from_text(desc) or 'Standard')
            
            items.append({
                "code": str(row[code_col]).strip() if (code_col is not None and pd.notna(row.get(code_col))) else "",
                "description": desc,
                "hsn": str(row.get(hsn_col, '')) if hsn_col and pd.notna(row.get(hsn_col)) else '',
                "quantity": qty,
                "rate": rate,
                "amount": amt,
                "color": color,
                "tokens": clean_product_tokens(desc)
            })

    metadata["total_units"] = sum(i["quantity"] for i in items)
    metadata["grand_total"] = sum(i["amount"] for i in items)

    return {
        "metadata": metadata,
        "items": items
    }


def parse_invoice_file(file_bytes: bytes, filename: str) -> Dict[str, Any]:
    """Auto-detects file type and invokes appropriate parser."""
    fn = filename.lower()
    if fn.endswith('.pdf'):
        return parse_invoice_pdf(file_bytes)
    elif fn.endswith(('.xlsx', '.xls', '.csv')):
        return parse_invoice_excel(file_bytes)
    else:
        # Try PDF first, then Excel
        try:
            return parse_invoice_pdf(file_bytes)
        except Exception:
            return parse_invoice_excel(file_bytes)


def match_invoice_items(
    parsed_items: List[Dict[str, Any]], 
    order_items: List[Dict[str, Any]], 
    db_products: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """
    Matches parsed invoice items against order items and available DB products.
    Returns comparison list with full difference status.
    """
    comparison = []
    matched_order_indices = set()

    def norm(s):
        return " ".join(str(s or "").strip().upper().split())

    # ERP item code (INV...) -> (product, colour name), from the SKUs stored on product colours
    sku_map = {}
    for prod in db_products:
        for c in prod.get("colors") or []:
            sku = norm(c.get("sku"))
            if sku and sku not in sku_map:
                sku_map[sku] = (prod, c.get("name") or "")

    # Exact INV-code lines claim their order items before any fuzzy matching runs
    parsed_items = sorted(parsed_items, key=lambda i: norm(i.get("code")) not in sku_map)

    for inv_item in parsed_items:
        inv_desc = inv_item["description"]
        inv_tokens = inv_item["tokens"]
        inv_color = inv_item["color"]
        inv_qty = inv_item["quantity"]
        inv_rate = inv_item["rate"]
        inv_amount = inv_item["amount"]

        # 1. Exact INV code match: the code pins down the product AND colour.
        sku_hit = sku_map.get(norm(inv_item.get("code")))
        if sku_hit:
            sku_prod, sku_color = sku_hit
            code = norm(inv_item.get("code"))
            # Order lines record their colour's item code; older ones only the colour name
            idx = next((i for i, o in enumerate(order_items)
                        if i not in matched_order_indices and norm(o.get("sku")) == code), None)
            if idx is None:
                idx = next((i for i, o in enumerate(order_items)
                            if i not in matched_order_indices and not o.get("sku")
                            and o.get("product_id") == sku_prod.get("id")
                            and norm(o.get("color")) == norm(sku_color)), None)
            if idx is not None:
                matched_order_indices.add(idx)
                o_item = order_items[idx]
                o_qty = o_item.get("quantity", 0)
                comparison.append({
                    "status": "matched",
                    "product_id": o_item.get("product_id"),
                    "product_name": o_item.get("product_name") or sku_prod.get("name") or inv_desc,
                    "color": o_item.get("color") or sku_color,
                    "sku": inv_item.get("code", ""),
                    "order_qty": o_qty,
                    "invoice_qty": inv_qty,
                    "diff": inv_qty - o_qty,
                    "price": o_item.get("price", inv_rate),
                    "invoice_rate": inv_rate,
                    "invoice_amount": inv_amount,
                    "invoice_code": inv_item.get("code", ""),
                    "invoice_desc": inv_desc,
                    "order_item_index": idx
                })
            else:
                comparison.append({
                    "status": "new_from_catalog",
                    "product_id": sku_prod.get("id"),
                    "product_name": sku_prod.get("name"),
                    "color": sku_color.title() if sku_color else inv_color,
                    "sku": inv_item.get("code", ""),
                    "order_qty": 0,
                    "invoice_qty": inv_qty,
                    "diff": inv_qty,
                    "price": sku_prod.get("price", inv_rate),
                    "invoice_rate": inv_rate,
                    "invoice_amount": inv_amount,
                    "invoice_code": inv_item.get("code", ""),
                    "invoice_desc": inv_desc,
                    "order_item_index": None
                })
            continue

        # 2. Fallback: find best matching order item by name/colour/design-number similarity
        best_match_idx = None
        best_score = 0

        for idx, o_item in enumerate(order_items):
            if idx in matched_order_indices:
                continue
            
            o_name = o_item.get("product_name", "")
            o_color = o_item.get("color", "Standard")
            o_tokens = clean_product_tokens(o_name)

            # Score calculation
            common_tokens = inv_tokens.intersection(o_tokens)
            score = len(common_tokens)

            # Color bonus
            if inv_color and o_color:
                if inv_color.lower() == o_color.lower():
                    score += 4
                elif inv_color.upper() in o_name.upper():
                    score += 2

            # Number/Model code check (e.g. '029', '003', '2503', '018', '005')
            inv_numbers = set(re.findall(r'\d+', inv_desc))
            o_numbers = set(re.findall(r'\d+', o_name))
            if inv_numbers and o_numbers and inv_numbers.intersection(o_numbers):
                score += 6

            if score > best_score and score >= 2:
                best_score = score
                best_match_idx = idx

        if best_match_idx is not None:
            matched_order_indices.add(best_match_idx)
            o_item = order_items[best_match_idx]
            o_qty = o_item.get("quantity", 0)
            
            comparison.append({
                "status": "matched",
                "product_id": o_item.get("product_id"),
                "product_name": o_item.get("product_name") or inv_desc,
                "color": o_item.get("color") or inv_color,
                "sku": o_item.get("sku", ""),
                "order_qty": o_qty,
                "invoice_qty": inv_qty,
                "diff": inv_qty - o_qty,
                "price": o_item.get("price", inv_rate),
                "invoice_rate": inv_rate,
                "invoice_amount": inv_amount,
                "invoice_code": inv_item.get("code", ""),
                "invoice_desc": inv_desc,
                "order_item_index": best_match_idx
            })
        else:
            # Check if this invoice item exists in catalog products
            found_prod = None
            best_prod_score = 0
            for prod in db_products:
                p_name = prod.get("name", "")
                p_tokens = clean_product_tokens(p_name)
                common = inv_tokens.intersection(p_tokens)
                p_score = len(common)
                inv_numbers = set(re.findall(r'\d+', inv_desc))
                p_numbers = set(re.findall(r'\d+', p_name))
                if inv_numbers and p_numbers and inv_numbers.intersection(p_numbers):
                    p_score += 5
                if p_score > best_prod_score and p_score >= 2:
                    best_prod_score = p_score
                    found_prod = prod

            if found_prod:
                comparison.append({
                    "status": "new_from_catalog",
                    "product_id": found_prod.get("id"),
                    "product_name": found_prod.get("name"),
                    "color": inv_color,
                    "order_qty": 0,
                    "invoice_qty": inv_qty,
                    "diff": inv_qty,
                    "price": found_prod.get("price", inv_rate),
                    "invoice_rate": inv_rate,
                    "invoice_amount": inv_amount,
                    "invoice_code": inv_item.get("code", ""),
                    "invoice_desc": inv_desc,
                    "order_item_index": None
                })
            else:
                comparison.append({
                    "status": "unmatched",
                    "product_id": f"custom_{inv_item.get('code', 'item')}",
                    "product_name": inv_desc,
                    "color": inv_color,
                    "order_qty": 0,
                    "invoice_qty": inv_qty,
                    "diff": inv_qty,
                    "price": inv_rate,
                    "invoice_rate": inv_rate,
                    "invoice_amount": inv_amount,
                    "invoice_code": inv_item.get("code", ""),
                    "invoice_desc": inv_desc,
                    "order_item_index": None
                })

    # Also include order items that were NOT in the invoice (missing / 0 in invoice)
    for idx, o_item in enumerate(order_items):
        if idx not in matched_order_indices:
            comparison.append({
                "status": "missing_in_invoice",
                "product_id": o_item.get("product_id"),
                "product_name": o_item.get("product_name", "Unknown Product"),
                "color": o_item.get("color", "Standard"),
                "sku": o_item.get("sku", ""),
                "order_qty": o_item.get("quantity", 0),
                "invoice_qty": 0,
                "diff": -o_item.get("quantity", 0),
                "price": o_item.get("price", 0),
                "invoice_rate": 0,
                "invoice_amount": 0,
                "invoice_code": "",
                "invoice_desc": "",
                "order_item_index": idx
            })

    return comparison

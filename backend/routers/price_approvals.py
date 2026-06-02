import os
import uuid
import logging
from datetime import datetime, timezone
from typing import Optional

import resend
from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks

from ..database import db
from ..models import PriceApproval, PriceApprovalCreate, PriceApprovalDecision, User
from ..dependencies import get_management_user, get_sales_user
from ..interakt_service import interakt_service

router = APIRouter()


async def send_price_approval_email(approval: PriceApproval):
    sender_email = "Rateapproval@prioritybags.com"
    management_emails_raw = os.environ.get('MANAGEMENT_EMAIL', '')
    recipients = [e.strip() for e in management_emails_raw.split(',') if e.strip()]
    if not recipients or not resend.api_key:
        logging.warning("Price approval email skipped — no MANAGEMENT_EMAIL or RESEND_API_KEY")
        return
    discount_pct = round((1 - approval.proposed_amount / approval.original_amount) * 100, 1) if approval.original_amount else 0

    item_rows = ""
    if hasattr(approval, 'items_approval') and approval.items_approval:
        item_rows = """
        <h3 style="font-size:14px;color:#374151;margin:20px 0 10px 0;">Item Breakdown</h3>
        <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:12px;">
          <tr style="background:#f3f4f6;">
            <th style="padding:6px;border:1px solid #e5e7eb;text-align:left;">Product</th>
            <th style="padding:6px;border:1px solid #e5e7eb;text-align:right;">Qty</th>
            <th style="padding:6px;border:1px solid #e5e7eb;text-align:right;">Orig MRP</th>
            <th style="padding:6px;border:1px solid #e5e7eb;text-align:right;">New MRP</th>
          </tr>"""
        for item in approval.items_approval:
            item_rows += f"""
          <tr>
            <td style="padding:6px;border:1px solid #e5e7eb;">{item.product_name}</td>
            <td style="padding:6px;border:1px solid #e5e7eb;text-align:right;">{item.quantity}</td>
            <td style="padding:6px;border:1px solid #e5e7eb;text-align:right;">&#8377;{item.original_mrp:,.0f}</td>
            <td style="padding:6px;border:1px solid #e5e7eb;text-align:right;color:#dc2626;font-weight:bold;">&#8377;{item.proposed_mrp:,.0f}</td>
          </tr>"""
        item_rows += "</table>"

    html = f"""<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
      <h2 style="color:#1d4ed8;margin-bottom:4px;">Price Approval Request</h2>
      <p style="color:#6b7280;font-size:13px;margin-top:0;">Priority Bags Portal</p>
      <table style="width:100%;border-collapse:collapse;margin:20px 0;">
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:40%;">Salesperson</td><td style="padding:8px 12px;">{approval.salesperson_name}</td></tr>
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Order #</td><td style="padding:8px 12px;">{approval.order_number}</td></tr>
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Distributor</td><td style="padding:8px 12px;">{approval.distributor_name}</td></tr>
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Original Amount</td><td style="padding:8px 12px;">&#8377;{approval.original_amount:,.0f}</td></tr>
        <tr><td style="padding:8px 12px;background:#f3f4f6;font-weight:bold;color:#dc2626;">Proposed Amount</td><td style="padding:8px 12px;color:#dc2626;font-weight:bold;">&#8377;{approval.proposed_amount:,.0f} ({discount_pct}% discount)</td></tr>
        {'<tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Reason</td><td style="padding:8px 12px;">' + (approval.reason or '—') + '</td></tr>' if approval.reason else ''}
      </table>
      {item_rows}
      <p style="color:#6b7280;font-size:12px;">Please log in to the Management Dashboard to approve or reject this request.</p>
    </div>"""
    try:
        for recipient in recipients:
            resend.Emails.send({
                "from": sender_email,
                "to": recipient,
                "subject": f"[Approval Required] Price Change for Order #{approval.order_number} — {approval.salesperson_name}",
                "html": html
            })
        logging.info(f"Price approval email sent for order #{approval.order_number}")
    except Exception as e:
        logging.error(f"Failed to send price approval email: {e}")


async def send_price_decision_notifications(approval: dict, decision: str, decided_by: str, rejection_reason: str = None):
    """Notify salesperson via WhatsApp and email when their price request is decided."""
    salesperson_id = approval.get("salesperson_id")
    order_number = approval.get("order_number", "?")
    proposed_amount = approval.get("proposed_amount", 0)
    distributor_name = approval.get("distributor_name", "—")
    salesperson_name = approval.get("salesperson_name", "Sales Rep")

    user = await db.users.find_one({"id": salesperson_id}, {"_id": 0, "phone": 1, "email": 1, "name": 1})
    if not user:
        logging.warning(f"Price decision notification: salesperson {salesperson_id} not found")
        return

    phone = user.get("phone")
    email = user.get("email")

    if decision == "approved":
        approved_amount = approval.get("approved_amount", proposed_amount)
        wa_message = (
            f"Price Approved\n\n"
            f"Your price request for Order #{order_number} has been approved.\n"
            f"Approved Amount: Rs.{approved_amount:,.0f}\n"
            f"Approved by: {decided_by}"
        )
        email_subject = f"Price Approved — Order #{order_number}"
        status_color = "#16a34a"
        status_label = "Approved"
        decision_row = (
            f"<tr><td style='padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:40%;'>Approved Amount</td>"
            f"<td style='padding:8px 12px;color:#16a34a;font-weight:bold;'>&#8377;{proposed_amount:,.0f}</td></tr>"
        )
    else:
        reason_text = rejection_reason or "No reason provided"
        wa_message = (
            f"Price Request Rejected\n\n"
            f"Your price request for Order #{order_number} has been rejected.\n"
            f"Reason: {reason_text}\n"
            f"Decided by: {decided_by}"
        )
        email_subject = f"Price Request Rejected — Order #{order_number}"
        status_color = "#dc2626"
        status_label = "Rejected"
        decision_row = (
            f"<tr><td style='padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:40%;'>Rejection Reason</td>"
            f"<td style='padding:8px 12px;color:#dc2626;'>{reason_text}</td></tr>"
        )

    if phone:
        interakt_service.send_template_message(
            phone=phone,
            template_name="admin_alert",
            body_values=[wa_message]
        )

    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
    if email and resend.api_key and sender_email:
        html = f"""
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
          <h2 style="color:{status_color};margin-bottom:4px;">Price Request {status_label}</h2>
          <p style="color:#6b7280;font-size:13px;margin-top:0;">Priority Bags Portal</p>
          <table style="width:100%;border-collapse:collapse;margin:20px 0;">
            <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:40%;">Salesperson</td><td style="padding:8px 12px;">{salesperson_name}</td></tr>
            <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Order #</td><td style="padding:8px 12px;">{order_number}</td></tr>
            <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Distributor</td><td style="padding:8px 12px;">{distributor_name}</td></tr>
            <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Decided By</td><td style="padding:8px 12px;">{decided_by}</td></tr>
            {decision_row}
          </table>
        </div>"""
        try:
            resend.Emails.send({
                "from": sender_email,
                "to": email,
                "subject": email_subject,
                "html": html
            })
            logging.info(f"Price decision email sent to {email} for order #{order_number}")
        except Exception as e:
            logging.error(f"Failed to send price decision email: {e}")


@router.post("/price-approvals", response_model=PriceApproval)
async def request_price_approval(
    data: PriceApprovalCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_sales_user)
):
    order = await db.orders.find_one({"id": data.order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if data.proposed_amount <= 0:
        raise HTTPException(status_code=400, detail="Proposed amount must be greater than 0")
    if data.proposed_amount >= order["total_amount"]:
        raise HTTPException(status_code=400, detail="Proposed amount must be less than the original amount")

    existing = await db.price_approvals.find_one({"order_id": data.order_id, "status": "processing"})
    if existing:
        raise HTTPException(status_code=400, detail="A processing approval already exists for this order")

    order_items = order.get("items", [])
    total_quantity = sum(item.get("quantity", 0) for item in order_items)

    approval = PriceApproval(
        order_id=data.order_id,
        order_number=order["order_number"],
        distributor_id=order["user_id"],
        distributor_name=order["user_name"],
        salesperson_id=current_user.id,
        salesperson_name=current_user.name,
        salesperson_zone=getattr(current_user, "zone", None),
        original_amount=order["total_amount"],
        proposed_amount=data.proposed_amount,
        items=order_items,
        items_approval=data.items_approval,
        total_quantity=total_quantity,
        reason=data.reason
    )
    doc = approval.model_dump()
    doc["requested_at"] = doc["requested_at"].isoformat()
    await db.price_approvals.insert_one(doc)
    background_tasks.add_task(send_price_approval_email, approval)
    return approval


@router.get("/price-approvals")
async def list_price_approvals(
    status: Optional[str] = None,
    current_user: User = Depends(get_management_user)
):
    query = {}
    if status:
        query["status"] = status
    approvals = await db.price_approvals.find(query, {"_id": 0}).sort("requested_at", -1).to_list(200)
    return approvals


@router.get("/price-approvals/my")
async def my_price_approvals(current_user: User = Depends(get_sales_user)):
    approvals = await db.price_approvals.find(
        {"salesperson_id": current_user.id}, {"_id": 0}
    ).sort("requested_at", -1).to_list(100)
    return approvals


@router.post("/price-approvals/{approval_id}/approve")
async def approve_price(
    approval_id: str,
    data: Optional[PriceApprovalDecision] = None,
    background_tasks: BackgroundTasks = BackgroundTasks(),
    current_user: User = Depends(get_management_user)
):
    approval = await db.price_approvals.find_one({"id": approval_id}, {"_id": 0})
    if not approval:
        raise HTTPException(status_code=404, detail="Approval request not found")
    if approval["status"] != "processing":
        raise HTTPException(status_code=400, detail="This request has already been decided")

    now = datetime.now(timezone.utc).isoformat()
    final_amount = data.custom_amount if data and data.custom_amount else approval["proposed_amount"]

    await db.price_approvals.update_one(
        {"id": approval_id},
        {"$set": {
            "status": "approved",
            "decided_at": now,
            "decided_by": current_user.name,
            "approved_amount": final_amount  # Keep track of what was actually approved
        }}
    )
    await db.orders.update_one(
        {"id": approval["order_id"]},
        {"$set": {"total_amount": final_amount}}
    )
    background_tasks.add_task(send_price_decision_notifications, dict(approval), "approved", current_user.name)
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "price_approved",
        "target_id": approval_id,
        "order_id": approval["order_id"],
        "proposed_amount": approval["proposed_amount"],
        "approved_amount": final_amount,
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {"message": "Price approved and order updated"}


@router.post("/price-approvals/{approval_id}/reject")
async def reject_price(
    approval_id: str,
    data: PriceApprovalDecision,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_management_user)
):
    approval = await db.price_approvals.find_one({"id": approval_id}, {"_id": 0})
    if not approval:
        raise HTTPException(status_code=404, detail="Approval request not found")
    if approval["status"] != "processing":
        raise HTTPException(status_code=400, detail="This request has already been decided")

    now = datetime.now(timezone.utc).isoformat()
    await db.price_approvals.update_one(
        {"id": approval_id},
        {"$set": {"status": "rejected", "decided_at": now, "decided_by": current_user.name, "rejection_reason": data.rejection_reason}}
    )
    background_tasks.add_task(send_price_decision_notifications, dict(approval), "rejected", current_user.name, data.rejection_reason)
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "price_rejected",
        "target_id": approval_id,
        "order_id": approval["order_id"],
        "proposed_amount": approval["proposed_amount"],
        "rejection_reason": data.rejection_reason,
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {"message": "Price request rejected"}

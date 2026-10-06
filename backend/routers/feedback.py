import os
import html
import logging
from datetime import datetime, timezone

import resend
from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks
from pydantic import BaseModel, Field

from ..database import db
from ..models import Feedback, FeedbackCreate, User
from ..dependencies import get_current_user, get_admin_user

router = APIRouter()

DEFAULT_FEEDBACK_EMAIL = "mihir.patangia@hscvpl.com"


class FeedbackReply(BaseModel):
    reply_text: str = Field(min_length=1, max_length=2000)


def _feedback_recipients():
    raw = os.environ.get("FEEDBACK_EMAIL", DEFAULT_FEEDBACK_EMAIL)
    return [e.strip() for e in raw.split(",") if e.strip()]


async def send_feedback_email(feedback: Feedback, user_email: str):
    sender_email = os.environ.get("SENDER_EMAIL", "onboarding@resend.dev")
    recipients = _feedback_recipients()
    if not recipients or not resend.api_key:
        logging.warning("Feedback email skipped — no FEEDBACK_EMAIL or RESEND_API_KEY")
        return

    body = f"""<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
      <h2 style="color:#1d4ed8;margin-bottom:4px;">New Distributor Feedback</h2>
      <p style="color:#6b7280;font-size:13px;margin-top:0;">Priority Bags Portal</p>
      <table style="width:100%;border-collapse:collapse;margin:20px 0;">
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:35%;">Distributor</td><td style="padding:8px 12px;">{html.escape(feedback.user_name)}</td></tr>
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Email</td><td style="padding:8px 12px;">{html.escape(user_email or '—')}</td></tr>
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Product</td><td style="padding:8px 12px;">{html.escape(feedback.product_name)}</td></tr>
      </table>
      <div style="background:#f3f4f6;border-radius:8px;padding:16px;white-space:pre-wrap;color:#111827;">{html.escape(feedback.feedback_text)}</div>
      <p style="color:#6b7280;font-size:12px;margin-top:20px;">Reply to this email to respond directly to the distributor, or reply from the Admin Dashboard &rarr; Feedback tab.</p>
    </div>"""
    params = {
        "from": sender_email,
        "to": recipients,
        "subject": f"[Feedback] {feedback.product_name} — {feedback.user_name}",
        "html": body,
    }
    if user_email:
        params["reply_to"] = user_email
    try:
        resend.Emails.send(params)
        logging.info(f"Feedback email sent to {recipients}")
    except Exception as e:
        logging.error(f"Failed to send feedback email: {e}")


async def send_feedback_reply_email(feedback: dict, reply_text: str, replied_by: str, user_email: str):
    sender_email = os.environ.get("SENDER_EMAIL", "onboarding@resend.dev")
    if not user_email or not resend.api_key:
        logging.warning("Feedback reply email skipped — no distributor email or RESEND_API_KEY")
        return

    body = f"""<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
      <h2 style="color:#1d4ed8;margin-bottom:4px;">Reply to Your Feedback</h2>
      <p style="color:#6b7280;font-size:13px;margin-top:0;">Priority Bags Portal</p>
      <p style="color:#374151;">Hi {html.escape(feedback.get('user_name', ''))},</p>
      <p style="color:#374151;">Thank you for your feedback on <b>{html.escape(feedback.get('product_name', ''))}</b>.</p>
      <div style="background:#f9fafb;border-left:4px solid #d1d5db;padding:12px 16px;color:#6b7280;font-style:italic;white-space:pre-wrap;">{html.escape(feedback.get('feedback_text', ''))}</div>
      <div style="background:#eff6ff;border-radius:8px;padding:16px;margin-top:16px;white-space:pre-wrap;color:#111827;">{html.escape(reply_text)}</div>
      <p style="color:#6b7280;font-size:12px;margin-top:20px;">— {html.escape(replied_by)}</p>
    </div>"""
    params = {
        "from": sender_email,
        "to": user_email,
        "subject": f"Re: Your feedback on {feedback.get('product_name', 'our product')}",
        "html": body,
        "reply_to": _feedback_recipients(),
    }
    try:
        resend.Emails.send(params)
        logging.info(f"Feedback reply email sent to {user_email}")
    except Exception as e:
        logging.error(f"Failed to send feedback reply email: {e}")


async def send_distributor_followup_email(feedback: dict, reply_text: str, user_name: str, user_email: str):
    sender_email = os.environ.get("SENDER_EMAIL", "onboarding@resend.dev")
    recipients = _feedback_recipients()
    if not recipients or not resend.api_key:
        logging.warning("Feedback follow-up email skipped — no FEEDBACK_EMAIL or RESEND_API_KEY")
        return

    body = f"""<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
      <h2 style="color:#1d4ed8;margin-bottom:4px;">Distributor Replied to Feedback</h2>
      <p style="color:#6b7280;font-size:13px;margin-top:0;">Priority Bags Portal</p>
      <p style="color:#374151;"><b>{html.escape(user_name)}</b> replied on <b>{html.escape(feedback.get('product_name', ''))}</b>:</p>
      <div style="background:#f3f4f6;border-radius:8px;padding:16px;white-space:pre-wrap;color:#111827;">{html.escape(reply_text)}</div>
      <p style="color:#6b7280;font-size:12px;margin-top:16px;">Original feedback:</p>
      <div style="background:#f9fafb;border-left:4px solid #d1d5db;padding:12px 16px;color:#6b7280;font-style:italic;white-space:pre-wrap;">{html.escape(feedback.get('feedback_text', ''))}</div>
      <p style="color:#6b7280;font-size:12px;margin-top:20px;">Reply to this email or from the Admin Dashboard &rarr; Feedback tab.</p>
    </div>"""
    params = {
        "from": sender_email,
        "to": recipients,
        "subject": f"Re: [Feedback] {feedback.get('product_name', '')} — {user_name}",
        "html": body,
    }
    if user_email:
        params["reply_to"] = user_email
    try:
        resend.Emails.send(params)
        logging.info(f"Feedback follow-up email sent to {recipients}")
    except Exception as e:
        logging.error(f"Failed to send feedback follow-up email: {e}")


@router.post("/feedback")
async def create_feedback(feedback: FeedbackCreate, background_tasks: BackgroundTasks, current_user: User = Depends(get_current_user)):
    if current_user.role != "distributor" and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Only distributors can provide feedback")

    new_feedback = Feedback(
        user_id=current_user.id,
        user_name=current_user.name,
        user_email=current_user.email,
        **feedback.dict()
    )
    await db.feedbacks.insert_one(new_feedback.dict())
    background_tasks.add_task(send_feedback_email, new_feedback, current_user.email)
    return {"message": "Feedback submitted successfully"}


@router.get("/feedback/mine")
async def get_my_feedbacks(current_user: User = Depends(get_current_user)):
    feedbacks = await db.feedbacks.find({"user_id": current_user.id}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return feedbacks


@router.put("/feedback/mine/seen")
async def mark_my_feedback_replies_seen(current_user: User = Depends(get_current_user)):
    await db.feedbacks.update_many(
        {"user_id": current_user.id, "distributor_unread": True},
        {"$set": {"distributor_unread": False}}
    )
    return {"message": "Marked as seen"}


@router.post("/feedback/{feedback_id}/reply")
async def distributor_reply_to_feedback(feedback_id: str, reply: FeedbackReply, background_tasks: BackgroundTasks, current_user: User = Depends(get_current_user)):
    feedback = await db.feedbacks.find_one({"id": feedback_id, "user_id": current_user.id}, {"_id": 0})
    if not feedback:
        raise HTTPException(status_code=404, detail="Feedback not found")

    entry = {
        "text": reply.reply_text,
        "by": current_user.name,
        "role": "distributor",
        "created_at": datetime.now(timezone.utc),
    }
    await db.feedbacks.update_one(
        {"id": feedback_id},
        {"$push": {"replies": entry}, "$set": {"is_read": False}}
    )
    background_tasks.add_task(send_distributor_followup_email, feedback, reply.reply_text, current_user.name, current_user.email)
    return {"message": "Reply sent", "reply": entry}


@router.get("/admin/feedbacks")
async def get_all_feedbacks(current_user: User = Depends(get_admin_user)):
    feedbacks = await db.feedbacks.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return feedbacks


@router.put("/admin/feedbacks/{feedback_id}/read")
async def mark_feedback_read(feedback_id: str, current_user: User = Depends(get_admin_user)):
    await db.feedbacks.update_one({"id": feedback_id}, {"$set": {"is_read": True}})
    return {"message": "Marked as read"}


@router.post("/admin/feedbacks/{feedback_id}/reply")
async def reply_to_feedback(feedback_id: str, reply: FeedbackReply, background_tasks: BackgroundTasks, current_user: User = Depends(get_admin_user)):
    feedback = await db.feedbacks.find_one({"id": feedback_id}, {"_id": 0})
    if not feedback:
        raise HTTPException(status_code=404, detail="Feedback not found")

    user_email = feedback.get("user_email")
    if not user_email:
        user = await db.users.find_one({"id": feedback.get("user_id")}, {"_id": 0, "email": 1})
        user_email = user.get("email") if user else None

    entry = {
        "text": reply.reply_text,
        "by": current_user.name,
        "role": "admin",
        "created_at": datetime.now(timezone.utc),
    }
    await db.feedbacks.update_one(
        {"id": feedback_id},
        {"$push": {"replies": entry}, "$set": {"is_read": True, "distributor_unread": True}}
    )
    background_tasks.add_task(send_feedback_reply_email, feedback, reply.reply_text, current_user.name, user_email)
    return {"message": "Reply sent", "reply": entry, "emailed": bool(user_email)}

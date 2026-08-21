import uuid
import logging
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Depends

from ..database import db
from ..models import User
from ..dependencies import get_current_user

router = APIRouter()


async def create_notification(
    user_id: str,
    title: str,
    message: str,
    link: Optional[str] = None,
    n_type: str = "info",
    order_id: Optional[str] = None,
    order_number: Optional[str] = None,
):
    """Insert a single in-portal notification for a user."""
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "type": n_type,
        "title": title,
        "message": message,
        "link": link,
        "order_id": order_id,
        "order_number": order_number,
        "read": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.notifications.insert_one(doc)
    return doc


async def notify_warehouse_new_order(order_id: str, order_number: str, distributor_name: str,
                                     item_summary: str, total_amount) -> int:
    """Create an in-portal notification for every warehouse user when a new order is placed."""
    try:
        warehouse_users = await db.users.find(
            {"role": "warehouse"}, {"_id": 0, "id": 1}
        ).to_list(1000)
        title = f"New Order #{order_number}"
        message = f"{distributor_name} placed an order ({item_summary}) — ₹{total_amount}. Tap to review & confirm."
        link = f"/warehouse?order={order_id}"
        count = 0
        for u in warehouse_users:
            await create_notification(
                user_id=u["id"],
                title=title,
                message=message,
                link=link,
                n_type="order_placed",
                order_id=order_id,
                order_number=order_number,
            )
            count += 1
        logging.info(f"Created {count} in-portal warehouse notifications for Order #{order_number}")
        return count
    except Exception as e:
        logging.error(f"Failed to create warehouse notifications for Order #{order_number}: {e}")
        return 0


@router.get("/notifications")
async def get_notifications(current_user: User = Depends(get_current_user), limit: int = 50):
    docs = await db.notifications.find(
        {"user_id": current_user.id}, {"_id": 0}
    ).sort("created_at", -1).to_list(limit)
    return docs


@router.get("/notifications/unread-count")
async def get_unread_count(current_user: User = Depends(get_current_user)):
    count = await db.notifications.count_documents({"user_id": current_user.id, "read": False})
    return {"count": count}


@router.post("/notifications/{notification_id}/read")
async def mark_read(notification_id: str, current_user: User = Depends(get_current_user)):
    res = await db.notifications.update_one(
        {"id": notification_id, "user_id": current_user.id},
        {"$set": {"read": True}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"success": True}


@router.post("/notifications/read-all")
async def mark_all_read(current_user: User = Depends(get_current_user)):
    res = await db.notifications.update_many(
        {"user_id": current_user.id, "read": False},
        {"$set": {"read": True}},
    )
    return {"success": True, "updated": res.modified_count}

import os
import logging

from fastapi import APIRouter, HTTPException, Depends, BackgroundTasks, Body

from ..database import db
from ..models import InteraktBroadcast, User
from ..dependencies import get_admin_user
from ..interakt_service import interakt_service

router = APIRouter()


@router.post("/interakt/test")
async def test_interakt_connection(current_user: User = Depends(get_admin_user)):
    """Test if the Interakt API is connected and can send messages."""
    result = interakt_service.test_connection()
    if result.get("ok"):
        return {"success": True, "message": "Interakt is connected!", "details": result}
    else:
        raise HTTPException(status_code=400, detail=result.get("error", "Interakt connection failed"))


@router.post("/interakt/notify")
async def trigger_interakt_notification(data: dict = Body(...), current_user: User = Depends(get_admin_user)):
    """
    Manually trigger an Interakt notification.
    """
    message = data.get("message")
    if not message:
        raise HTTPException(status_code=400, detail="Missing 'message'")

    result = interakt_service.send_admin_alert(message)
    if result:
        return {"success": True, "message": "WhatsApp notification sent via Interakt"}
    raise HTTPException(status_code=500, detail="Failed to send Interakt notification")


@router.post("/interakt/broadcast-new-launch")
async def broadcast_new_launch(data: InteraktBroadcast, background_tasks: BackgroundTasks, current_user: User = Depends(get_admin_user)):
    """Broadcasts a new product launch via Interakt."""
    query = {"role": "distributor"}
    if data.distributor_ids:
        query["id"] = {"$in": data.distributor_ids}

    distributors = await db.users.find(query).to_list(1000)

    def send_broadcast():
        count = 0
        for dist in distributors:
            phone = dist.get('phone')
            if phone:
                interakt_service.send_new_product_launch(
                    phone=phone,
                    product_name=data.product_name,
                    category=data.category
                )
                count += 1
        logging.info(f"Broadcasted New Launch via Interakt to {count} distributors")

    background_tasks.add_task(send_broadcast)
    return {"message": f"New launch broadcast started for {len(distributors)} distributors"}


@router.post("/interakt/broadcast-offer")
async def broadcast_offer(data: InteraktBroadcast, background_tasks: BackgroundTasks, current_user: User = Depends(get_admin_user)):
    """Broadcasts a special offer via Interakt."""
    query = {"role": "distributor"}
    if data.distributor_ids:
        query["id"] = {"$in": data.distributor_ids}

    distributors = await db.users.find(query).to_list(1000)

    def send_broadcast():
        count = 0
        for dist in distributors:
            phone = dist.get('phone')
            if phone:
                interakt_service.send_template_message(
                    phone=phone,
                    template_name="special_offer",
                    body_values=[data.offer_title, data.offer_details]
                )
                count += 1
        logging.info(f"Broadcasted Offer via Interakt to {count} distributors")

    background_tasks.add_task(send_broadcast)
    return {"message": f"Offer broadcast started for {len(distributors)} distributors"}


@router.get("/interakt/status")
async def interakt_status(current_user: User = Depends(get_admin_user)):
    """Get current Interakt connection status."""
    return {"ok": bool(os.getenv("INTERAKT_API_KEY")), "admin_phone": bool(os.getenv("WHATSAPP_ADMIN_NUMBER"))}

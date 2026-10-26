import time
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Body

from ..database import db
from ..models import User
from ..dependencies import get_super_admin_user

router = APIRouter()

DEFAULT_MESSAGE = "The portal is under maintenance. Please check back soon."

# Short cache so every request doesn't hit the database
_CACHE_TTL_SECONDS = 10
_cache = {"value": None, "at": 0.0}


async def get_maintenance_state() -> dict:
    now = time.monotonic()
    if _cache["value"] is not None and now - _cache["at"] < _CACHE_TTL_SECONDS:
        return _cache["value"]
    doc = await db.settings.find_one({"key": "maintenance"}, {"_id": 0}) or {}
    value = {
        "enabled": bool(doc.get("enabled", False)),
        "message": doc.get("message") or DEFAULT_MESSAGE,
    }
    _cache["value"] = value
    _cache["at"] = now
    return value


@router.get("/maintenance/status")
async def maintenance_status():
    return await get_maintenance_state()


@router.put("/admin/maintenance")
async def set_maintenance(payload: dict = Body(...), current_user: User = Depends(get_super_admin_user)):
    enabled = bool(payload.get("enabled", False))
    message = (payload.get("message") or "").strip()[:500] or DEFAULT_MESSAGE
    await db.settings.update_one(
        {"key": "maintenance"},
        {"$set": {
            "key": "maintenance",
            "enabled": enabled,
            "message": message,
            "updated_by": current_user.name,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }},
        upsert=True,
    )
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "maintenance_on" if enabled else "maintenance_off",
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    _cache["value"] = {"enabled": enabled, "message": message}
    _cache["at"] = time.monotonic()
    return _cache["value"]

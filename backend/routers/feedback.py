from fastapi import APIRouter, HTTPException, Depends

from ..database import db
from ..models import Feedback, FeedbackCreate, User
from ..dependencies import get_current_user, get_admin_user

router = APIRouter()


@router.post("/feedback")
async def create_feedback(feedback: FeedbackCreate, current_user: User = Depends(get_current_user)):
    if current_user.role != "distributor" and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Only distributors can provide feedback")

    new_feedback = Feedback(
        user_id=current_user.id,
        user_name=current_user.name,
        **feedback.dict()
    )
    await db.feedbacks.insert_one(new_feedback.dict())
    return {"message": "Feedback submitted successfully"}


@router.get("/admin/feedbacks")
async def get_all_feedbacks(current_user: User = Depends(get_admin_user)):
    feedbacks = await db.feedbacks.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return feedbacks


@router.put("/admin/feedbacks/{feedback_id}/read")
async def mark_feedback_read(feedback_id: str, current_user: User = Depends(get_admin_user)):
    await db.feedbacks.update_one({"id": feedback_id}, {"$set": {"is_read": True}})
    return {"message": "Marked as read"}

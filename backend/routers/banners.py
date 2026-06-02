from typing import List

from fastapi import APIRouter, HTTPException, Depends

from ..database import db
from ..models import Banner, User
from ..dependencies import get_admin_user
from ..services.image_service import delete_cloudinary_image

router = APIRouter()


@router.post("/banners", response_model=Banner)
async def create_banner(banner_data: Banner, current_user: User = Depends(get_admin_user)):
    await db.banners.insert_one(banner_data.model_dump())
    return banner_data


@router.get("/banners", response_model=List[Banner])
async def get_banners():
    banners = await db.banners.find({"active": True}, {"_id": 0}).to_list(100)
    return banners


@router.get("/banners/all", response_model=List[Banner])
async def get_all_banners(current_user: User = Depends(get_admin_user)):
    banners = await db.banners.find({}, {"_id": 0}).to_list(100)
    return banners


@router.put("/banners/{banner_id}", response_model=Banner)
async def update_banner(banner_id: str, banner_data: Banner, current_user: User = Depends(get_admin_user)):
    await db.banners.update_one({"id": banner_id}, {"$set": banner_data.model_dump(exclude={"id"})})
    return banner_data


@router.delete("/banners/{banner_id}")
async def delete_banner(banner_id: str, current_user: User = Depends(get_admin_user)):
    # 1. Fetch banner to get URL
    banner = await db.banners.find_one({"id": banner_id})
    if not banner:
        raise HTTPException(status_code=404, detail="Banner not found")

    # 2. Delete from Cloudinary
    if banner.get('url'):
        delete_cloudinary_image(banner['url'])

    # 3. Delete from DB
    await db.banners.delete_one({"id": banner_id})
    return {"message": "Banner deleted"}

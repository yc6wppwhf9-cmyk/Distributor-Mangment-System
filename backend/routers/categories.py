from typing import List

from fastapi import APIRouter, HTTPException, Depends

from ..database import db
from ..models import Category, CategoryCreate, User
from ..dependencies import get_admin_user
from ..services.image_service import delete_cloudinary_image

router = APIRouter()


@router.post("/categories", response_model=Category)
async def create_category(category_data: CategoryCreate, current_user: User = Depends(get_admin_user)):
    category = Category(**category_data.model_dump())
    await db.categories.insert_one(category.model_dump())
    return category


@router.get("/categories", response_model=List[Category])
async def get_categories():
    categories = await db.categories.find({}, {"_id": 0}).to_list(100)
    return categories


@router.get("/categories/{slug}", response_model=Category)
async def get_category(slug: str):
    if slug in ['luggage', 'travelling-bag']:
        # Try both slugs to ensure we find the correct document
        category = await db.categories.find_one({"slug": {"$in": ['luggage', 'travelling-bag']}}, {"_id": 0})
    else:
        category = await db.categories.find_one({"slug": slug}, {"_id": 0})

    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
    return category


@router.put("/categories/{category_id}", response_model=Category)
async def update_category(category_id: str, category_data: Category, current_user: User = Depends(get_admin_user)):
    existing = await db.categories.find_one({"id": category_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Category not found")

    update_data = category_data.model_dump(exclude={"id"})
    await db.categories.update_one(
        {"id": category_id},
        {"$set": update_data}
    )

    updated_cat = await db.categories.find_one({"id": category_id}, {"_id": 0})
    return updated_cat


@router.delete("/categories/{category_id}")
async def delete_category(category_id: str, current_user: User = Depends(get_admin_user)):
    # 1. Fetch category to get image
    category = await db.categories.find_one({"id": category_id})
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")

    # 2. Delete from Cloudinary
    if category.get('image'):
        delete_cloudinary_image(category['image'])

    # 3. Delete from DB
    await db.categories.delete_one({"id": category_id})
    return {"message": "Category deleted"}

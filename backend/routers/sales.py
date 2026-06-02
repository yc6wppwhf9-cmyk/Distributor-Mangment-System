from typing import List

from fastapi import APIRouter, HTTPException, Depends

from ..database import db
from ..models import SecondarySale, SecondarySaleCreate, AdminSecondarySaleCreate, User
from ..dependencies import get_current_user, get_admin_user

router = APIRouter()


@router.post("/sales/secondary", response_model=SecondarySale)
async def create_secondary_sale(sale_data: SecondarySaleCreate, current_user: User = Depends(get_current_user)):
    if current_user.role != "distributor":
        raise HTTPException(status_code=403, detail="Only distributors can log secondary sales")

    sale_dict = sale_data.model_dump()
    sale_dict['distributor_id'] = current_user.id
    sale_dict['distributor_name'] = current_user.name

    sale = SecondarySale(**sale_dict)
    await db.secondary_sales.insert_one(sale.model_dump())
    return sale


@router.get("/sales/secondary", response_model=List[SecondarySale])
async def get_my_secondary_sales(current_user: User = Depends(get_current_user)):
    sales = await db.secondary_sales.find({"distributor_id": current_user.id}).sort("created_at", -1).to_list(100)
    return sales


@router.get("/admin/sales/secondary", response_model=List[SecondarySale])
async def get_all_secondary_sales(current_user: User = Depends(get_admin_user)):
    sales = await db.secondary_sales.find({}).sort("created_at", -1).to_list(200)
    return sales


@router.post("/admin/sales/secondary", response_model=SecondarySale)
async def create_admin_secondary_sale(sale_data: AdminSecondarySaleCreate, current_user: User = Depends(get_admin_user)):
    # Find distributor name
    distributor = await db.users.find_one({"id": sale_data.distributor_id})
    if not distributor:
        raise HTTPException(status_code=404, detail="Distributor not found")

    sale_dict = sale_data.model_dump()
    sale_dict['distributor_name'] = distributor['name']

    sale = SecondarySale(**sale_dict)
    await db.secondary_sales.insert_one(sale.model_dump())
    return sale

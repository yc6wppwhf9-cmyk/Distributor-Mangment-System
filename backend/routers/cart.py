import logging
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Depends

from ..database import db
from ..models import Cart, CartItem, User
from ..dependencies import get_current_user

router = APIRouter()


def get_moq_for_product(product: dict) -> int:
    # 1. Honor product-specific MOQ if it's explicitly set in the database (default is 1)
    moq = None
    p_moq = product.get('moq')
    if p_moq is not None:
        try:
            val = int(p_moq)
            if val > 1:
                moq = val
        except (ValueError, TypeError):
            pass

    if moq is None:
        # 2. Fallback to category-based defaults
        category = (product.get('category') or '').lower()
        sub_category = (product.get('sub_category') or '').lower()

        if 'laptop' in category or 'laptop' in sub_category:
            moq = 45
        elif 'luggage' in category or 'luggage' in sub_category:
            moq = 1
        else:
            moq = 60

    # 3. Clearance rule: if remaining stock can't meet the configured MOQ,
    # the only orderable quantity is the entire remaining stock (take-all-or-nothing),
    # not any smaller quantity.
    stock = product.get('stock', 0)
    if stock < moq:
        return stock

    return moq


@router.get("/cart", response_model=Cart)
async def get_cart(current_user: User = Depends(get_current_user)):
    cart = await db.carts.find_one({"user_id": current_user.id}, {"_id": 0})
    if not cart:
        cart_obj = Cart(user_id=current_user.id)
        doc = cart_obj.model_dump()
        doc['updated_at'] = doc['updated_at'].isoformat()
        await db.carts.insert_one(doc)
        return cart_obj

    # Populate items with names and images
    items = cart.get('items', [])
    for item in items:
        product = await db.products.find_one({"id": item['product_id']}, {"name": 1, "images": 1, "price": 1})
        if product:
            item['product_name'] = product.get('name', 'Unknown Product')
            imgs = product.get('images', [])
            item['product_image'] = imgs[0] if imgs else None
            # Always show today's price: the order is charged at the current product price.
            item['price'] = float(product.get('price') or 0)

    if isinstance(cart['updated_at'], str):
        cart['updated_at'] = datetime.fromisoformat(cart['updated_at'])

    return Cart(**cart)


@router.post("/cart/add")
async def add_to_cart(item: CartItem, current_user: User = Depends(get_current_user)):
    cart = await db.carts.find_one({"user_id": current_user.id}, {"_id": 0})

    # Validate against real stock and MOQ
    product = await db.products.find_one({"id": item.product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    moq = get_moq_for_product(product)
    if item.quantity < moq:
        logging.warning(f"Cart Add Blocked: Product {item.product_id} requires MOQ {moq}, but user requested {item.quantity}")
        raise HTTPException(status_code=400, detail=f"Minimum order quantity for this item is {moq} units")

    if not cart:
        cart = Cart(user_id=current_user.id, items=[item])
        doc = cart.model_dump()
        doc['updated_at'] = doc['updated_at'].isoformat()
        await db.carts.insert_one(doc)
    else:
        items = cart.get('items', [])
        found = False
        for i, existing_item in enumerate(items):
            if existing_item['product_id'] == item.product_id and existing_item['color'] == item.color:
                new_qty = items[i]['quantity'] + item.quantity
                if new_qty > product.get('stock', 0):
                    new_qty = product.get('stock', 0)
                items[i]['quantity'] = new_qty
                found = True
                break

        if not found:
            qty = item.quantity
            if qty > product.get('stock', 0):
                qty = product.get('stock', 0)
            item_data = item.model_dump()
            item_data['quantity'] = qty
            items.append(item_data)

        await db.carts.update_one(
            {"user_id": current_user.id},
            {"$set": {"items": items, "updated_at": datetime.now(timezone.utc).isoformat()}}
        )

    return {"message": "Item added to cart"}


@router.post("/cart/update")
async def update_cart_item(item: CartItem, current_user: User = Depends(get_current_user)):
    logging.info(f"Update Cart Request: User={current_user.id}, Item={item.model_dump()}")
    cart = await db.carts.find_one({"user_id": current_user.id}, {"_id": 0})
    if not cart:
        logging.warning(f"Cart not found for user {current_user.id}")
        raise HTTPException(status_code=404, detail="Cart not found")

    product = await db.products.find_one({"id": item.product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    moq = get_moq_for_product(product)
    if item.quantity < moq:
        logging.warning(f"Cart Update Blocked: Product {item.product_id} requires MOQ {moq}, but user requested {item.quantity}")
        raise HTTPException(status_code=400, detail=f"Minimum order quantity for this item is {moq} units")

    items = cart.get('items', [])
    found = False
    for i, existing_item in enumerate(items):
        if existing_item['product_id'] == item.product_id and existing_item['color'] == item.color:
            qty = item.quantity
            if qty > product.get('stock', 0):
                qty = product.get('stock', 0)
            items[i]['quantity'] = qty  # SET instead of ADD
            found = True
            break

    if not found:
        # If not found, add it (fallback)
        items.append(item.model_dump())

    logging.info(f"Saving Cart Items: Count={len(items)}")

    await db.carts.update_one(
        {"user_id": current_user.id},
        {"$set": {"items": items, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    return {"message": "Cart updated"}


@router.post("/cart/remove")
async def remove_from_cart(product_id: str, color: str, current_user: User = Depends(get_current_user)):
    cart = await db.carts.find_one({"user_id": current_user.id}, {"_id": 0})
    if not cart:
        raise HTTPException(status_code=404, detail="Cart not found")

    items = [item for item in cart.get('items', []) if not (item['product_id'] == product_id and item['color'] == color)]
    await db.carts.update_one(
        {"user_id": current_user.id},
        {"$set": {"items": items, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    return {"message": "Item removed from cart"}


@router.post("/cart/clear")
async def clear_cart(current_user: User = Depends(get_current_user)):
    await db.carts.update_one(
        {"user_id": current_user.id},
        {"$set": {"items": [], "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    return {"message": "Cart cleared"}

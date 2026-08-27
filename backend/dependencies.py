import uuid
import logging
from datetime import datetime, timezone, timedelta
from fastapi import HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from passlib.context import CryptContext
from jose import JWTError, jwt

from .config import SECRET_KEY, ALGORITHM, ACCESS_TOKEN_EXPIRE_MINUTES
from .database import db
from .models import User

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

# In-memory JWT blacklist — stores jti values of revoked tokens until their natural expiry.
# Acceptable for a single-process server; replace with Redis for multi-instance deployments.
_token_blacklist: set[str] = set()


def get_password_hash(password):
    return pwd_context.hash(password)


def verify_password(plain_password, hashed_password):
    return pwd_context.verify(plain_password, hashed_password)


def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    jti = str(uuid.uuid4())
    to_encode.update({"exp": expire, "jti": jti})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt


async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    try:
        token = credentials.credentials
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id: str = payload.get("sub")
        jti: str = payload.get("jti")
        if user_id is None:
            raise HTTPException(status_code=401, detail="Invalid authentication credentials")
        if jti and jti in _token_blacklist:
            raise HTTPException(status_code=401, detail="Token has been revoked")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid authentication credentials")

    user = await db.users.find_one({"id": user_id}, {"_id": 0})
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")

    await db.users.update_one({"id": user_id}, {"$set": {"last_active": datetime.now(timezone.utc).isoformat()}})

    return User(**user)


async def get_admin_user(current_user: User = Depends(get_current_user)):
    if current_user.role not in ["admin", "super_admin"]:
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user


async def get_super_admin_user(current_user: User = Depends(get_current_user)):
    if current_user.role != "super_admin":
        raise HTTPException(status_code=403, detail="Super Admin access required")
    return current_user


async def get_warehouse_user(current_user: User = Depends(get_current_user)):
    if current_user.role not in ["admin", "super_admin", "warehouse"]:
        raise HTTPException(status_code=403, detail="Warehouse access required")
    return current_user


async def get_ops_user(current_user: User = Depends(get_current_user)):
    """Allows admin, super_admin, warehouse, and sales roles."""
    if current_user.role not in ["admin", "super_admin", "warehouse", "sales"]:
        raise HTTPException(status_code=403, detail="Operations access required")
    return current_user


async def get_management_user(current_user: User = Depends(get_current_user)):
    if current_user.role not in ["management", "super_admin"]:
        raise HTTPException(status_code=403, detail="Management access required")
    return current_user


async def get_sales_user(current_user: User = Depends(get_current_user)):
    if current_user.role not in ["sales", "admin", "super_admin"]:
        raise HTTPException(status_code=403, detail="Sales access required")
    return current_user

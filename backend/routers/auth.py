import os
import uuid
import logging
import re
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials
from jose import JWTError, jwt
import resend

from ..config import SECRET_KEY, ALGORITHM, cipher_suite, _RESET_TOKEN_EXPIRE_MINUTES
from ..database import db
from .maintenance import get_maintenance_state
from ..models import User, UserCreate, UserLogin, PasswordChange, Token, ForgotPasswordRequest, ResetPasswordRequest
from ..dependencies import (
    get_current_user, get_admin_user, get_password_hash, verify_password,
    create_access_token, security, _token_blacklist
)

router = APIRouter()

# limiter is imported in main.py and applied there; routes here use it via decorator
from slowapi import Limiter
from slowapi.util import get_remote_address
limiter = Limiter(key_func=get_remote_address)


@router.post("/auth/register", response_model=User)
@limiter.limit("10/minute")
async def register(request: Request, user_data: UserCreate, current_user: User = Depends(get_admin_user)):
    # Only super_admin can create sales, warehouse, or management accounts
    SUPER_ADMIN_ONLY_ROLES = {"sales", "warehouse", "management"}
    if user_data.role in SUPER_ADMIN_ONLY_ROLES and current_user.role != "super_admin":
        raise HTTPException(status_code=403, detail=f"Only Super Admin can create {user_data.role} accounts")

    # Check if user exists (by email and name)
    existing_email = await db.users.find_one({"email": user_data.email}, {"_id": 0})
    if existing_email:
        raise HTTPException(status_code=400, detail="Email already registered")

    existing_name = await db.users.find_one({"name": user_data.name}, {"_id": 0})
    if existing_name:
        raise HTTPException(status_code=400, detail="Username already taken")

    # Create user
    user_dict = user_data.model_dump()
    raw_password = user_dict.pop('password')
    hashed_password = get_password_hash(raw_password)
    user_dict['hashed_password'] = hashed_password
    user_dict['encrypted_password'] = cipher_suite.encrypt(raw_password.encode()).decode()

    user_dict['is_first_login'] = True
    user_obj = User(**{k: v for k, v in user_dict.items() if k != 'hashed_password'})
    doc = user_obj.model_dump()
    doc['hashed_password'] = hashed_password
    doc['encrypted_password'] = cipher_suite.encrypt(raw_password.encode()).decode()
    doc['created_at'] = doc['created_at'].isoformat() if isinstance(doc['created_at'], datetime) else doc['created_at']

    await db.users.insert_one(doc)
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "user_created",
        "target_id": user_obj.id,
        "target_name": user_obj.name,
        "target_role": user_obj.role,
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return user_obj


@router.post("/auth/login", response_model=Token)
@limiter.limit("5/minute")
async def login(request: Request, credentials: UserLogin):
    # Final try: exact match, then case-insensitive regex
    user = await db.users.find_one({"$or": [{"name": credentials.name}, {"email": credentials.name}]}, {"_id": 0})
    if not user:
        # Try case-insensitive
        user = await db.users.find_one({
            "$or": [
                {"name": {"$regex": f"^{re.escape(credentials.name)}$", "$options": "i"}},
                {"email": {"$regex": f"^{re.escape(credentials.name)}$", "$options": "i"}}
            ]
        }, {"_id": 0})

    if not user or not verify_password(credentials.password, user['hashed_password']):
        raise HTTPException(status_code=401, detail="Invalid credentials. Please check your username/email and password.")

    if user.get('role') != 'super_admin':
        state = await get_maintenance_state()
        if state["enabled"]:
            raise HTTPException(status_code=503, detail=state["message"])

    user_obj = User(**{k: v for k, v in user.items() if k != 'hashed_password'})
    if isinstance(user_obj.created_at, str):
        user_obj.created_at = datetime.fromisoformat(user_obj.created_at)

    login_time = datetime.now(timezone.utc).isoformat()
    await db.users.update_one({"id": user_obj.id}, {"$set": {"last_login": login_time}})
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "user_login",
        "target_id": user_obj.id,
        "target_name": user_obj.name,
        "target_role": user_obj.role,
        "ip_address": request.client.host if request.client else None,
        "timestamp": login_time,
    })

    access_token = create_access_token(data={"sub": user_obj.id, "email": user_obj.email})
    return Token(access_token=access_token, token_type="bearer", user=user_obj)


@router.post("/auth/change-password")
async def change_password(data: PasswordChange, current_user: User = Depends(get_current_user)):
    user = await db.users.find_one({"id": current_user.id})
    if not user or not verify_password(data.old_password, user['hashed_password']):
        raise HTTPException(status_code=400, detail="Current password incorrect")

    hashed_new = get_password_hash(data.new_password)
    encrypted_new = cipher_suite.encrypt(data.new_password.encode()).decode()
    await db.users.update_one(
        {"id": current_user.id},
        {"$set": {
            "hashed_password": hashed_new,
            "encrypted_password": encrypted_new,
            "is_first_login": False
        }}
    )
    return {"message": "Password updated successfully"}


@router.get("/auth/me", response_model=User)
async def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.post("/auth/logout")
async def logout(credentials: HTTPAuthorizationCredentials = Depends(security)):
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        jti = payload.get("jti")
        if jti:
            _token_blacklist.add(jti)
    except JWTError:
        pass  # Already invalid — no action needed
    return {"message": "Logged out successfully"}


@router.post("/auth/forgot-password")
@limiter.limit("3/minute")
async def forgot_password(request: Request, body: ForgotPasswordRequest):
    """
    Generate a one-time password-reset link and email it to the user.
    Always returns 200 to prevent user enumeration.
    """
    identifier = body.identifier.strip()

    user = await db.users.find_one(
        {"$or": [
            {"email": {"$regex": f"^{identifier}$", "$options": "i"}},
            {"name":  {"$regex": f"^{identifier}$", "$options": "i"}},
        ]},
        {"_id": 0, "id": 1, "email": 1, "name": 1}
    )

    if not user:
        # Return success anyway — prevents enumeration
        return {"message": "If that account exists, a reset link has been sent."}

    token = str(uuid.uuid4())
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=_RESET_TOKEN_EXPIRE_MINUTES)

    await db.password_reset_tokens.insert_one({
        "token": token,
        "user_id": user["id"],
        "expires_at": expires_at,
        "used": False,
    })

    frontend_url = os.environ.get("FRONTEND_URL", "https://prioritybags.com")
    reset_link = f"{frontend_url}/reset-password?token={token}"
    sender_email = os.environ.get("NOREPLY_EMAIL") or os.environ.get("SENDER_EMAIL", "onboarding@resend.dev")

    if resend.api_key and sender_email:
        try:
            resend.Emails.send({
                "from": sender_email,
                "to": user["email"],
                "subject": "Reset your Priority Bags password",
                "html": f"""
                <html>
                <body style="font-family:'Segoe UI',sans-serif;background:#f8fafc;padding:40px 0;">
                  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,.08);">
                    <div style="background:#0f172a;padding:36px;text-align:center;">
                      <h1 style="color:#fff;margin:0;font-size:20px;font-weight:900;letter-spacing:.05em;text-transform:uppercase;">Password Reset</h1>
                      <p style="color:#94a3b8;margin:8px 0 0;font-size:14px;">Priority Bags Distributor Portal</p>
                    </div>
                    <div style="padding:40px;">
                      <p style="color:#1e293b;font-size:16px;">Hi <strong>{user['name']}</strong>,</p>
                      <p style="color:#475569;font-size:14px;line-height:1.7;">
                        We received a request to reset your password. Click the button below to set a new one.
                        This link expires in <strong>{_RESET_TOKEN_EXPIRE_MINUTES} minutes</strong>.
                      </p>
                      <div style="text-align:center;margin:32px 0;">
                        <a href="{reset_link}" style="background:#0f172a;color:#fff;text-decoration:none;padding:16px 36px;border-radius:12px;font-weight:700;font-size:15px;display:inline-block;">
                          Reset Password
                        </a>
                      </div>
                      <p style="color:#94a3b8;font-size:12px;text-align:center;">
                        If you didn't request this, you can safely ignore this email.<br>
                        Your password will not change until you click the link above.
                      </p>
                    </div>
                    <div style="background:#f8fafc;padding:24px;text-align:center;border-top:1px solid #f1f5f9;">
                      <p style="color:#94a3b8;font-size:11px;margin:0;">High Spirit Commercial Ventures Pvt. Ltd</p>
                    </div>
                  </div>
                </body>
                </html>
                """,
            })
        except Exception as e:
            logging.error(f"Password reset email failed: {e}")

    return {"message": "If that account exists, a reset link has been sent."}


@router.post("/auth/reset-password")
@limiter.limit("5/minute")
async def reset_password(request: Request, body: ResetPasswordRequest):
    record = await db.password_reset_tokens.find_one({"token": body.token})

    if not record:
        raise HTTPException(status_code=400, detail="Invalid or expired reset link.")

    if record.get("used"):
        raise HTTPException(status_code=400, detail="This reset link has already been used.")

    expires_at = record["expires_at"]
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if datetime.now(timezone.utc) > expires_at:
        raise HTTPException(status_code=400, detail="This reset link has expired. Please request a new one.")

    hashed_new = get_password_hash(body.new_password)
    await db.users.update_one(
        {"id": record["user_id"]},
        {"$set": {"hashed_password": hashed_new, "is_first_login": False}}
    )
    await db.password_reset_tokens.update_one(
        {"token": body.token},
        {"$set": {"used": True}}
    )

    return {"message": "Password updated successfully. You can now log in."}

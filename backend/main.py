import os
import io
import logging
from datetime import datetime, timezone

import pandas as pd
import imaplib
import email
import email.utils
import asyncio

from fastapi import FastAPI, APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from apscheduler.schedulers.asyncio import AsyncIOScheduler

from .config import UPLOAD_DIR
from .database import db, client, create_indexes
from .routers import auth, categories, banners, products, cart, orders, admin, sales, reports, management, interakt_router, feedback, price_approvals, activity, maintenance
from .routers.maintenance import get_maintenance_state
from .config import SECRET_KEY, ALGORITHM
from jose import jwt, JWTError

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Create the main app
limiter = Limiter(key_func=get_remote_address, default_limits=["200/minute"])
app = FastAPI()
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)


# HIGH 3 — Security headers on every response
class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        # HSTS — only activate once you have a valid TLS cert in prod
        response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
        return response


app.add_middleware(SecurityHeadersMiddleware)


# Maintenance mode — while on, only super_admin can use the API.
# Added before CORS so blocked responses still carry CORS headers.
_MAINTENANCE_OPEN_PATHS = ("/maintenance/status", "/auth/login", "/privacy")


class MaintenanceMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if request.method == "OPTIONS" or path == "/" or path.startswith(_MAINTENANCE_OPEN_PATHS):
            return await call_next(request)

        state = await get_maintenance_state()
        if not state["enabled"]:
            return await call_next(request)

        auth_header = request.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            # An expired or invalid session must still get 401 so the app logs
            # the user out and the super admin can sign in again.
            try:
                payload = jwt.decode(auth_header[7:], SECRET_KEY, algorithms=[ALGORITHM])
            except JWTError:
                return JSONResponse(status_code=401, content={"detail": "Session expired. Please log in again."})
            user = await db.users.find_one({"id": payload.get("sub")}, {"_id": 0, "role": 1})
            if not user:
                return JSONResponse(status_code=401, content={"detail": "User not found"})
            if user.get("role") == "super_admin":
                return await call_next(request)

        return JSONResponse(status_code=503, content={"detail": state["message"], "maintenance": True})


app.add_middleware(MaintenanceMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:5173,https://prioritybags.com,https://www.prioritybags.com").split(","),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Requested-With"],
)


# Scheduler Init
scheduler = AsyncIOScheduler()

# The time of the last stock email processed is stored in the database, so a restart does
# not make the job re-import an old file.
STOCK_EMAIL_STATE_KEY = "stock_email_last_processed"


def _fetch_latest_stock_email(email_user, email_pass, imap_server, subject_keyword):
    """Blocking IMAP work, run in a thread. Returns (email_datetime, xlsx_bytes, filename)
    for the newest matching email, or None."""
    mail = imaplib.IMAP4_SSL(imap_server)
    try:
        mail.login(email_user, email_pass)
        mail.select("inbox")

        today = datetime.now(timezone.utc).strftime("%d-%b-%Y")
        try:
            status, messages = mail.search(None, f'(SUBJECT "{subject_keyword}" SINCE "{today}")')
        except Exception:
            # Fallback for different IMAP implementations
            status, messages = mail.search(None, f'(SUBJECT "{subject_keyword}")')

        if not messages or not messages[0]:
            return None

        latest_email_id = messages[0].split()[-1]
        res, msg_data = mail.fetch(latest_email_id, "(RFC822)")
        for response_part in msg_data:
            if not isinstance(response_part, tuple):
                continue
            msg = email.message_from_bytes(response_part[1])
            try:
                email_dt = email.utils.parsedate_to_datetime(msg.get("Date"))
            except Exception:
                logging.warning(f"Could not parse email date: {msg.get('Date')}")
                email_dt = datetime.now(timezone.utc)
            if email_dt.tzinfo is None:
                email_dt = email_dt.replace(tzinfo=timezone.utc)

            for part in msg.walk():
                if part.get_content_maintype() == 'multipart' or part.get('Content-Disposition') is None:
                    continue
                filename = part.get_filename()
                if filename and filename.lower().endswith('.xlsx'):
                    return email_dt, part.get_payload(decode=True), filename
            return email_dt, None, None
        return None
    finally:
        try:
            mail.logout()
        except Exception:
            pass


async def fetch_and_update_stock_from_email():
    """Background task to fetch stock file from email and update DB directly."""
    email_user = os.environ.get('EMAIL_USER_STOCK')
    email_pass = os.environ.get('EMAIL_PASS_STOCK')
    imap_server = os.environ.get('EMAIL_IMAP_SERVER', 'outlook.office365.com')
    subject_keyword = os.environ.get('EMAIL_SUBJECT_KEYWORD', 'Stock Update')

    if not email_user or not email_pass:
        logging.warning("Stock Automation Skipped: Missing EMAIL_USER_STOCK or EMAIL_PASS_STOCK env vars")
        return

    try:
        logging.info("Checking for Stock Update Emails...")
        found = await asyncio.to_thread(_fetch_latest_stock_email, email_user, email_pass, imap_server, subject_keyword)
        if not found:
            logging.info("No stock emails found.")
            return
        email_dt, file_content, filename = found

        state = await db.settings.find_one({"key": STOCK_EMAIL_STATE_KEY}) or {}
        last_done = state.get("email_time")
        if last_done and email_dt.isoformat() <= last_done:
            logging.info(f"Skipping old email from {email_dt} (Last processed: {last_done})")
            return
        if not file_content:
            logging.info(f"Stock email from {email_dt} has no .xlsx attachment")
            return

        logging.info(f"Found New Stock Email from {email_dt}: {filename}")
        try:
            df = await asyncio.to_thread(pd.read_excel, io.BytesIO(file_content))
            from .routers.admin import process_stock_dataframe
            from .services.cache import invalidate_products_cache
            result = await process_stock_dataframe(df, admin_email=os.environ.get('SENDGRID_TO_EMAIL'))
            invalidate_products_cache()
            logging.info(f"Cloud Automation: {result.get('message')}")
            await db.settings.update_one(
                {"key": STOCK_EMAIL_STATE_KEY},
                {"$set": {"key": STOCK_EMAIL_STATE_KEY, "email_time": email_dt.isoformat(), "filename": filename,
                          "processed_at": datetime.now(timezone.utc).isoformat(),
                          "result": result.get("message"),
                          "zero_held_back": len(result.get("would_zero") or []) if result.get("needs_confirmation") else 0}},
                upsert=True,
            )
        except Exception as e:
            import traceback
            logging.error(f"Failed to process Excel: {e}\n{traceback.format_exc()}")

    except Exception as e:
        logging.error(f"Email Check Failed: {e}")


# Check every 5 minutes
scheduler.add_job(fetch_and_update_stock_from_email, 'interval', minutes=5)


@app.on_event("startup")
async def start_scheduler():
    await create_indexes()
    scheduler.start()
    logging.info("Background Schedulers Running!")


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
    scheduler.shutdown()


@app.get("/", operation_id="health_check_get")
@app.head("/", operation_id="health_check_head")
async def health_check():
    return {"status": "ok", "message": "Priority Bags Backend is Running"}


@app.get("/privacy", tags=["Public"])
async def privacy_policy():
    """Returns a simple HTML Privacy Policy for Meta App Verification"""
    html_content = """
    <html>
        <head><title>Privacy Policy - Priority Bags</title></head>
        <body style="font-family: Arial, sans-serif; padding: 40px; line-height: 1.6;">
            <h1>Privacy Policy for Priority Bags</h1>
            <p>Last Updated: April 08, 2026</p>
            <p>Priority Bags ("we", "our", "us") operates the Distributor Portal. This page informs you of our policies regarding the collection, use, and disclosure of personal data when you use our Service.</p>
            <h2>Information Collection and Use</h2>
            <p>We collect phone numbers and order details solely to provide automated WhatsApp notifications regarding order status updates.</p>
            <h2>Data Protection</h2>
            <p>We do not share your data with third parties except for Interakt to facilitate the delivery of service messages.</p>
            <h2>Contact Us</h2>
            <p>If you have questions about this Privacy Policy, please contact us at support@prioritybags.in</p>
        </body>
    </html>
    """
    return HTMLResponse(content=html_content, status_code=200)


# Include all routers
api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(categories.router)
api_router.include_router(banners.router)
api_router.include_router(products.router)
api_router.include_router(cart.router)
api_router.include_router(orders.router)
api_router.include_router(admin.router)
api_router.include_router(sales.router)
api_router.include_router(reports.router)
api_router.include_router(management.router)
api_router.include_router(interakt_router.router)
api_router.include_router(feedback.router)
api_router.include_router(price_approvals.router)
api_router.include_router(activity.router)
api_router.include_router(maintenance.router)

app.include_router(api_router)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

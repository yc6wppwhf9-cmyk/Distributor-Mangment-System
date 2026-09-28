from fastapi import FastAPI, APIRouter, HTTPException, Depends, status, Response, File, UploadFile, Body, BackgroundTasks, Request, Form
from starlette.middleware.base import BaseHTTPMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import StreamingResponse
import pandas as pd
import io
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import math
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import pymongo
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict, EmailStr, field_validator
from typing import List, Optional
import uuid
from datetime import datetime, timezone, timedelta
from jose import JWTError, jwt
from passlib.context import CryptContext
from cryptography.fernet import Fernet
import resend
import base64
import cloudinary.uploader
import cloudinary.api
from fpdf import FPDF
import base64
from apscheduler.schedulers.asyncio import AsyncIOScheduler
import imaplib
import email
from email.header import decode_header
import zipfile
import shutil
import asyncio
from interakt_service import interakt_service
try:
    from services.invoice_service import parse_invoice_file, match_invoice_items
except ImportError:
    from .services.invoice_service import parse_invoice_file, match_invoice_items



ROOT_DIR = Path(__file__).parent
UPLOAD_DIR = ROOT_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)
ENV_PATH = ROOT_DIR / '.env'
load_dotenv(dotenv_path=ENV_PATH)
resend.api_key = os.environ.get("RESEND_API_KEY")

# Security keys — must be set via environment variables, no insecure defaults
_fernet_key = os.environ.get("FERNET_KEY")
_secret_key = os.environ.get("SECRET_KEY")

if not _fernet_key:
    raise RuntimeError("FERNET_KEY environment variable is not set. Generate one with: python -c \"from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())\"")
if not _secret_key:
    raise RuntimeError("SECRET_KEY environment variable is not set. Generate one with: python -c \"import secrets; print(secrets.token_hex(32))\"")

FERNET_KEY = _fernet_key
SECRET_KEY = _secret_key
cipher_suite = Fernet(FERNET_KEY.encode())

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24  # 24 hours

# In-memory JWT blacklist — stores jti values of revoked tokens until their natural expiry.
# Acceptable for a single-process server; replace with Redis for multi-instance deployments.
_token_blacklist: set[str] = set()

# Cloudinary Configuration
cloudinary.config(
    cloud_name=os.environ.get('CLOUDINARY_CLOUD_NAME'),
    api_key=os.environ.get('CLOUDINARY_API_KEY'),
    api_secret=os.environ.get('CLOUDINARY_API_SECRET'),
    secure=True
)

# MongoDB connection
mongo_url = os.environ.get('MONGO_URL', 'mongodb://localhost:27017')
db_name = os.environ.get('DB_NAME', 'priority_bags')
client = AsyncIOMotorClient(
    mongo_url,
    tls=True,
    serverSelectionTimeoutMS=5000
)
db = client[db_name]

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

# Simple TTL cache for product listings (60 seconds)
_products_cache: dict = {}
_CACHE_TTL = 60  # seconds

def _cache_get(key: str):
    entry = _products_cache.get(key)
    if entry and (datetime.now(timezone.utc) - entry["ts"]).total_seconds() < _CACHE_TTL:
        return entry["data"]
    return None

def _cache_set(key: str, data):
    _products_cache[key] = {"data": data, "ts": datetime.now(timezone.utc)}

def invalidate_products_cache():
    _products_cache.clear()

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

@app.on_event("startup")
async def start_scheduler():
    await db.users.create_index("role")
    await db.orders.create_index("user_id")
    await db.orders.create_index("created_at")
    await db.orders.create_index("order_number")
    await db.orders.create_index("user_email")
    await db.orders.create_index("status")
    await db.products.create_index("id")
    await db.products.create_index("category")


@app.get("/", operation_id="health_check_get")
@app.head("/", operation_id="health_check_head")
async def health_check():
    return {"status": "ok", "message": "Priority Bags Backend is Running"}

api_router = APIRouter()

# Models
class User(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    email: EmailStr
    name: str
    role: str  # "admin" or "distributor"
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    pincode: Optional[str] = None
    phone: Optional[str] = None
    zone: Optional[str] = None
    gst_number: Optional[str] = None
    salesperson_id: Optional[str] = None
    salesperson_name: Optional[str] = None
    is_first_login: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    password_text: Optional[str] = None

def _validate_password_strength(v: str) -> str:
    if len(v) < 8:
        raise ValueError("Password must be at least 8 characters")
    if not any(c.isdigit() for c in v):
        raise ValueError("Password must contain at least one number")
    return v

class UserCreate(BaseModel):
    email: EmailStr
    name: str = Field(min_length=2, max_length=100)
    password: str
    role: str = "distributor"

    @field_validator("password")
    @classmethod
    def password_strength(cls, v):
        return _validate_password_strength(v)

    @field_validator("pincode", "gst_number", "phone", "address", "city", "state", "zone", mode="before")
    @classmethod
    def empty_str_to_none(cls, v):
        if v == "":
            return None
        return v

    address: Optional[str] = Field(default=None, max_length=300)
    city: Optional[str] = Field(default=None, max_length=100)
    state: Optional[str] = Field(default=None, max_length=100)
    pincode: Optional[str] = Field(default=None, pattern=r'^\d{6}$')
    phone: Optional[str] = Field(default=None, pattern=r'^\+?[\d\s\-]{7,15}$')
    zone: Optional[str] = Field(default=None, max_length=200)
    gst_number: Optional[str] = Field(default=None, pattern=r'^[0-9A-Z]{15}$')
    salesperson_id: Optional[str] = None
    salesperson_name: Optional[str] = None

class UserLogin(BaseModel):
    name: str
    password: str

class PasswordChange(BaseModel):
    old_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def password_strength(cls, v):
        return _validate_password_strength(v)

class Token(BaseModel):
    access_token: str
    token_type: str
    user: User

class Category(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    slug: str
    image: Optional[str] = None
    sub_categories: List[str] = []
    catalog_url: Optional[str] = None
    sub_category_catalogs: dict = {}

class CategoryCreate(BaseModel):
    name: str
    slug: str
    image: Optional[str] = None
    sub_categories: List[str] = []
    catalog_url: Optional[str] = None
    sub_category_catalogs: dict = {}


class Product(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str = "Unknown Product"
    description: str = ""
    category: str = "backpacks"
    sub_category: str = "General"
    design_group: str = "None"
    colors: List[dict] = []
    price: float = 0.0
    mrp: float = 0.0
    stock: int = 0
    images: List[str] = []
    features: List[str] = []
    liter_capacity: str = ""
    is_upcoming: bool = False
    is_featured: bool = False
    is_new: bool = False
    discount_percentage: float = 0.0
    special_discount: float = 0.0
    next_stock_date: Optional[str] = None
    moq: int = 1
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Banner(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    url: str = ""
    title: str = ""
    subtitle: str = ""
    tag: str = ""
    active: bool = True

class ProductCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: Optional[str] = Field(default="", max_length=2000)
    category: str = Field(min_length=1, max_length=100)
    sub_category: str = Field(min_length=1, max_length=100)
    design_group: str = Field(min_length=1, max_length=100)
    colors: List[dict]
    price: float = Field(ge=0)
    mrp: float = Field(default=0.0, ge=0)
    stock: int = Field(ge=0)
    images: List[str] = []
    features: List[str] = []
    liter_capacity: str = ""
    is_upcoming: bool = False
    is_featured: bool = False
    is_new: bool = False
    discount_percentage: float = Field(default=0.0, ge=0, le=100)
    special_discount: float = Field(default=0.0, ge=0, le=100)
    next_stock_date: Optional[str] = None
    moq: int = Field(default=1, ge=1)

class CartItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    product_id: Optional[str] = None
    quantity: int = Field(default=1, ge=0)
    color: Optional[str] = Field(default="Standard")
    price: float = Field(default=0.0, ge=0)
    product_name: Optional[str] = Field(default=None, max_length=200)
    product_image: Optional[str] = None

class Cart(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    items: List[CartItem] = []
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Order(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_number: Optional[str] = None
    user_id: Optional[str] = None
    user_email: Optional[str] = None
    user_name: Optional[str] = None
    items: List[CartItem] = Field(default_factory=list)
    total_amount: float = Field(default=0.0)
    status: str = "processing"  # processing, confirmed, shipped, cancelled
    is_punched: Optional[bool] = False
    shipping_address: Optional[dict] = Field(default_factory=dict)
    created_at: Optional[Any] = None
    lr_no: Optional[str] = None
    lr_document_url: Optional[str] = None
    warehouse_notes: Optional[str] = None
    shipped_at: Optional[Any] = None
    invoice_no: Optional[str] = None
    invoice_date: Optional[str] = None
    invoice_url: Optional[str] = None
    eway_bill_no: Optional[str] = None
    challan_no: Optional[str] = None
    invoice_synced_at: Optional[Any] = None
    item_edit_remarks: Optional[List[dict]] = None


class InvoiceSyncItem(BaseModel):
    product_id: Optional[str] = None
    product_name: Optional[str] = None
    color: Optional[str] = "Standard"
    quantity: int = Field(default=0, ge=0)
    price: float = Field(default=0.0, ge=0)


class InvoiceSyncRequest(BaseModel):
    file_url: Optional[str] = None
    file_name: Optional[str] = None
    invoice_no: Optional[str] = None
    invoice_date: Optional[str] = None
    lr_no: Optional[str] = None
    eway_bill_no: Optional[str] = None
    challan_no: Optional[str] = None
    items: List[InvoiceSyncItem] = []
    remark: Optional[str] = None


class OrderCreate(BaseModel):
    items: List[CartItem] = Field(min_length=1)
    total_amount: float = Field(ge=0)
    shipping_address: dict
    user_id: Optional[str] = None

class Feedback(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    user_name: str
    product_id: str
    product_name: str
    feedback_text: str
    audio_url: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    is_read: bool = False

class FeedbackCreate(BaseModel):
    product_id: str
    product_name: str = Field(min_length=1, max_length=200)
    feedback_text: str = Field(min_length=1, max_length=2000)
    audio_url: Optional[str] = None

class SecondarySaleItem(BaseModel):
    product_id: Optional[str] = None
    sub_category: str = "General"
    product_name: str = Field(min_length=1, max_length=200)
    quantity: int = Field(ge=1, le=10000)
    price: float = Field(ge=0)

class SecondarySale(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    distributor_id: str
    distributor_name: str
    customer_name: str
    customer_phone: Optional[str] = None
    customer_area: str = ""
    items: List[SecondarySaleItem]
    total_amount: float
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class SecondarySaleCreate(BaseModel):
    customer_name: str = Field(min_length=2, max_length=100)
    customer_phone: Optional[str] = Field(default=None, pattern=r'^\+?[\d\s\-]{7,15}$')
    customer_area: str = Field(min_length=1, max_length=200)
    items: List[SecondarySaleItem] = Field(min_length=1)
    total_amount: float = Field(ge=0)

class AdminSecondarySaleCreate(BaseModel):
    distributor_id: str
    customer_name: str = Field(min_length=2, max_length=100)
    customer_phone: Optional[str] = Field(default=None, pattern=r'^\+?[\d\s\-]{7,15}$')
    customer_area: str = Field(min_length=1, max_length=200)
    items: List[SecondarySaleItem] = Field(min_length=1)
    total_amount: float = Field(ge=0)

class PriceApprovalItem(BaseModel):
    product_id: str
    product_name: str
    quantity: int
    original_mrp: float
    proposed_mrp: float
    original_total: float
    proposed_total: float

class PriceApproval(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    order_number: str
    distributor_id: str
    distributor_name: str
    salesperson_id: str
    salesperson_name: str
    salesperson_zone: Optional[str] = None
    original_amount: float
    proposed_amount: float
    items: Optional[List[CartItem]] = None
    items_approval: Optional[List[PriceApprovalItem]] = None
    total_quantity: Optional[int] = None
    reason: Optional[str] = None
    status: str = "processing"  # processing, approved, rejected
    requested_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    decided_at: Optional[datetime] = None
    decided_by: Optional[str] = None
    rejection_reason: Optional[str] = None

class PriceApprovalCreate(BaseModel):
    order_id: str
    proposed_amount: float = Field(ge=0)
    items_approval: List[PriceApprovalItem] = Field(min_length=1)
    reason: Optional[str] = Field(default=None, max_length=500)

class PriceApprovalDecision(BaseModel):
    custom_amount: Optional[float] = None
    rejection_reason: Optional[str] = None

class InteraktBroadcast(BaseModel):
    product_name: Optional[str] = None
    category: Optional[str] = None
    offer_title: Optional[str] = None
    offer_details: Optional[str] = None
    distributor_ids: Optional[List[str]] = None

# Global Mappings
COLOR_CODE_MAP = {
    'PNK': 'Pink', 'TBL': 'Turquoise Blue', 'RD': 'Red', 'DGR': 'Dark Grey',
    'NBL': 'Navy Blue', 'NAV': 'Navy Blue', 'RBL': 'Royal Blue', 'YLW': 'Yellow',
    'BLK': 'Black', 'DGRN': 'Dark Green', 'MGRN': 'Mint Green', 'LPNK': 'Light Pink',
    'LVD': 'Lavender', 'BEIG': 'Beige', 'ARBL': 'Arctic Blue', 'SBL': 'Sky Blue',
    'ABL': 'Airport Blue', 'BPNK': 'Blush Pink', 'N ORNG': 'Neon Orange', 'NORNG': 'Neon Orange',
    'N GRN': 'Neon Green', 'NGRN': 'Neon Green', 'L P GRN': 'Light Parrot Green', 'LPGRN': 'Light Parrot Green',
    'LGR': 'Light Grey', 'GRY': 'Grey', 'FD': 'Future Dusk', 'L FD': 'Light Future Dusk', 'LFD': 'Light Future Dusk',
    'PLM': 'Plum', 'MRON': 'Maroon', 'BRWN': 'Brown', 'MUD BRWN': 'Mud Brown', 'MUDBRWN': 'Mud Brown',
    'ORG': 'Orange', 'ORNG': 'Orange', 'PUR': 'Purple', 'RYB': 'Royal Blue', 'MAR': 'Maroon', 'OLV': 'Olive', 'TAN': 'Tan', 'WHT': 'White', 'CRM': 'Cream',
    'MIX': 'Mix', 'DM MIX': 'Mix'
}
COLOR_MAP = COLOR_CODE_MAP # Alias for backward compatibility in stock processing
COMMON_COLORS = [c.upper() for c in set(COLOR_CODE_MAP.values())] # List of full color names for suffix matching

COLOR_HEX_MAP = {
    'PINK': '#F472B6', 'TURQUOISE BLUE': '#2DD4BF', 'TURQOISE BLUE': '#2DD4BF', 'RED': '#EF4444', 
    'DARK GREY': '#575660', 'NAVY BLUE': '#1f214c', 'ROYAL BLUE': '#1D4ED8', 'YELLOW': '#FACC15', 
    'BLACK': '#141420', 'DARK GREEN': '#184836', 'MINT GREEN': '#6EE7B7', 'LIGHT PINK': '#FBCFE8',
    'LAVENDER': '#A78BFA', 'BEIGE': '#F5F5DC', 'ARCTIC BLUE': '#93C5FD', 'SKY BLUE': '#7DD3FC',
    'AIRPORT BLUE': '#60A5FA', 'BLUSH PINK': '#F9A8D4', 'NEON ORANGE': '#FF5F1F',
    'NEON GREEN': '#39FF14', 'LIGHT PARROT GREEN': '#7FFF00', 'LIGHT GREY': '#D1D5DB',
    'FUTURE DUSK': '#483D8B', 'LIGHT FUTURE DUSK': '#9370DB', 'PLUM': '#8E4585',
    'MAROON': '#800000', 'BROWN': '#A52A2A', 'MUD BROWN': '#70543E', 'GREY': '#6B7280',
    'WHITE': '#FFFFFF', 'OLIVE': '#808000', 'TAN': '#D2B48C', 'ORANGE': '#FB923C', 'PURPLE': '#7E22CE',
    'STANDARD': '#94A3B8', 'CREAM': '#FFFDD0', 'MIX': '#94A3B8'
}

def get_color_hex(c_name):
    """Robust helper to get HEX code from any flavor of color name/code."""
    if not c_name: return "#94A3B8"
    c_name = " ".join(str(c_name).strip().upper().split())
    
    # 1. Direct match
    if c_name in COLOR_HEX_MAP: return COLOR_HEX_MAP[c_name]
    
    # 2. Try mapping from code (PNK -> PINK)
    mapped_name = str(COLOR_CODE_MAP.get(c_name, c_name)).upper()
    if mapped_name in COLOR_HEX_MAP: return COLOR_HEX_MAP[mapped_name]
    
    # 3. Multi-color fallback (BLACK-RED -> BLACK)
    for sep in ['-', '/', '&', '+', ' ']:
        if sep in c_name:
            primary = c_name.split(sep)[0].strip()
            return get_color_hex(primary)
            
    return "#94A3B8" # Default slate

# Helper Functions
async def resolve_image_path(path_str):
    """Detects if a string is a URL, local file, or local directory and returns a list of processed URLs."""
    if not path_str or not isinstance(path_str, str): return []
    
    results = []
    from pathlib import Path

    async def single_upload(content, hint):
        if os.environ.get('CLOUDINARY_API_KEY'):
            try:
                res = cloudinary.uploader.upload(content)
                return res.get("secure_url")
            except: pass
        ext = os.path.splitext(hint)[1] or ".jpg"
        fname = f"{uuid.uuid4()}{ext}"
        fpath = UPLOAD_DIR / fname
        with open(fpath, "wb") as f: f.write(content)
        return f"/uploads/{fname}"

    logging.info(f"🔍 Resolving images for: {path_str}")
    paths = [p.strip().strip("'").strip('"') for p in path_str.split(',') if p.strip()]
    
    for p in paths:
        try:
            logging.info(f"   Processing path part: {p}")
            if p.startswith('http'):
                import requests
                import re
                url_to_fetch = p
                
                # Google Drive Link Handling
                if 'drive.google.com' in p or 'docs.google.com' in p:
                    # Extract File ID
                    gd_match = re.search(r'/d/([^/]+)', p) or re.search(r'id=([^&]+)', p)
                    if gd_match:
                        file_id = gd_match.group(1)
                        url_to_fetch = f"https://drive.google.com/uc?export=download&id={file_id}"
                        logging.info(f"   🔄 Google Drive link detected, using direct URL: {url_to_fetch}")

                resp = requests.get(url_to_fetch, headers={'User-Agent': 'Mozilla/5.0'}, timeout=15)
                if resp.status_code == 200:
                    # Check if it's actually an image or just a login/HTML page
                    content_type = resp.headers.get('Content-Type', '')
                    if 'text/html' in content_type:
                        logging.warning(f"   ⚠️ [HTTP] Received HTML instead of image. Check if Google Drive file is public.")
                        continue
                        
                    url = await single_upload(resp.content, p.split('/')[-1].split('?')[0] or "downloaded_image.jpg")
                    results.append(url)
                    logging.info(f"   ✅ Fetched HTTP: {url}")
                else:
                    logging.error(f"   ❌ [HTTP] Failed to fetch {url_to_fetch}: {resp.status_code}")
            elif p.startswith('\\') or p.startswith('/') or (os.name == 'nt' and ':' in p):
                # Robust normalized path for Windows/Unix
                # For UNC paths (starts with // or \\), don't strip the first two separators
                is_unc = p.startswith('\\\\') or p.startswith('//')
                p_norm = p.replace('/', os.sep).replace('\\', os.sep)
                if is_unc and not p_norm.startswith(os.sep + os.sep):
                    p_norm = os.sep + os.sep + p_norm.lstrip(os.sep)

                local_path = Path(p_norm)
                logging.info(f"   [LOCAL] Checking: {local_path} (Raw Input: {p})")
                
                try:
                    if not local_path.exists():
                        # Try one last fallback: raw string path for network drives
                        if not os.path.exists(p_norm):
                            logging.warning(f"   ⚠️ [LOCAL] Path NOT found: {local_path}")
                            continue
                    
                    # Log accessibility
                    try:
                        local_path.lstat()
                    except PermissionError:
                        logging.error(f"   ❌ [LOCAL] Permission Denied: {local_path}")
                        continue

                    if local_path.is_file():
                        logging.info(f"   📄 [LOCAL] File detected: {local_path.name}")
                        with open(local_path, "rb") as f:
                            url = await single_upload(f.read(), local_path.name)
                            results.append(url)
                            logging.info(f"   ✅ [LOCAL] Upload successful: {url}")
                    elif local_path.is_dir():
                        logging.info(f"   📁 [LOCAL] Directory detected, scanning recursively...")
                        found_count = 0
                        valid_extensions = ('.jpg', '.jpeg', '.png', '.webp', '.avif', '.heic', '.JPG', '.JPEG', '.PNG', '.WEBP')
                        
                        for img_f in local_path.rglob('*'):
                            if img_f.is_file() and img_f.suffix.lower() in valid_extensions:
                                try:
                                    with open(img_f, "rb") as f:
                                        url = await single_upload(f.read(), img_f.name)
                                        results.append(url)
                                        found_count += 1
                                except Exception as e:
                                    logging.error(f"      ❌ Failed to read {img_f.name}: {e}")
                                    
                        logging.info(f"   ✅ [LOCAL] Total images retrieved: {found_count}")
                except Exception as access_err:
                    logging.error(f"   ❌ [LOCAL] System error accessing {p}: {access_err}")
        except Exception as e:
            logging.error(f"   ❌ Error resolving path {p}: {e}")
            import traceback
            logging.error(traceback.format_exc())
            
    return results

def delete_cloudinary_image(url: str):
    """Extracts public_id from a Cloudinary URL and deletes it from the server."""
    if not url or "cloudinary.com" not in url:
        return
    try:
        import re
        parts = url.split('/upload/')
        if len(parts) == 2:
            after_upload = parts[1]
            
            # Handle versioning (e.g., v12345/folder/image or folder/image)
            if re.match(r'^v\d+/', after_upload):
                after_upload = after_upload.split('/', 1)[1]
            
            # Remove extension to get public_id
            public_id = after_upload.rsplit('.', 1)[0]
            
            # Cloudinary Destroy
            cloudinary.uploader.destroy(public_id)
            logging.info(f"🗑️ Deleted Cloudinary image: {public_id}")
    except Exception as e:
        logging.error(f"❌ Failed to delete Cloudinary image {url}: {e}")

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

async def send_order_email(order: Order, admin_email: str, cc_email: str = None):
    logging.info(f"📧 Attempting to send order emails for Order #{order.order_number} via Resend")
    
    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')

    if not resend.api_key or not sender_email:
        logging.warning("⚠️ Resend not configured (Missing RESEND_API_KEY or SENDER_EMAIL). Email not sent.")
        return

    try:
        logging.info(f"   Using Sender: {sender_email}")
        
        # Fetch Distributor Details for more info
        distributor = await db.users.find_one({"id": order.user_id})
        dist_phone = distributor.get('phone', 'N/A') if distributor else 'N/A'
        dist_gst = distributor.get('gst_number', 'N/A') if distributor else 'N/A'

        # Consolidate items by Product ID
        consolidated_items = {}
        for item in order.items:
            pid = item.product_id
            if pid not in consolidated_items:
                prod = await db.products.find_one({"id": pid})
                p_name = prod.get('name', 'Unknown Product') if prod else pid
                consolidated_items[pid] = {
                    'name': p_name,
                    'quantity': 0,
                    'rate': getattr(item, 'price', 0),
                    'amount': 0
                }
            
            consolidated_items[pid]['quantity'] += item.quantity
            consolidated_items[pid]['amount'] += (item.quantity * getattr(item, 'price', 0))
        
        final_items_list = list(consolidated_items.values())

        # Prepare Attachments
        attachments = []
        
        # 1. PDF Attachment
        pdf_bytes = None
        try:
            pdf_bytes = _generate_order_pdf_bytes(
                order_number=order.order_number,
                user_name=order.user_name,
                user_email=order.user_email,
                dist_phone=dist_phone,
                dist_gst=dist_gst,
                shipping_address=order.shipping_address,
                total_amount=order.total_amount,
                final_items_list=final_items_list
            )
            if pdf_bytes:
                attachments.append({
                    "filename": f"Order_{order.order_number}_Summary.pdf",
                    "content": base64.b64encode(pdf_bytes).decode("utf-8")
                })
                logging.info("   ✅ PDF Summary attached")
        except Exception as pdf_err:
            logging.error(f"   ⚠️ PDF Generation Failed: {pdf_err}")

        # 2. Logo Attachment (for CID in HTML)
        logo_path = Path(__file__).parent.parent / "frontend" / "public" / "pdf logo.png"
        if logo_path.exists():
            with open(logo_path, 'rb') as f:
                logo_bytes = f.read()
                attachments.append({
                    "filename": "logo.png",
                    "content": base64.b64encode(logo_bytes).decode("utf-8"),
                    "content_id": "logo_img"
                })

        # Prepare Items HTML
        items_html = ""
        for item_data in final_items_list:
            items_html += f"""
            <tr>
                <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; color: #1e293b;">{item_data['name']}</td>
                <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; text-align: center; color: #1e293b;">{item_data['quantity']}</td>
                <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; text-align: right; color: #1e293b;">₹{round(item_data['rate']):,}</td>
                <td style="padding: 12px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: 700; color: #1e293b;">₹{round(item_data['amount']):,}</td>
            </tr>
            """

        html_content = f"""
        <html>
            <body style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #1e293b; background-color: #f8fafc; padding: 40px 0;">
                <div style="max-width: 650px; margin: 0 auto; background: #ffffff; border-radius: 24px; overflow: hidden; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);">
                    <div style="background: #0f172a; padding: 40px; text-align: center;">
                        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 900; letter-spacing: -0.025em; text-transform: uppercase;">Order Placed</h1>
                        <p style="color: #94a3b8; margin: 8px 0 0 0; font-weight: 600;">Order #{order.order_number}</p>
                    </div>
                    <div style="padding: 40px;">
                        <div style="background: #f1f5f9; padding: 24px; border-radius: 16px; margin-bottom: 32px;">
                            <h3 style="margin-top: 0; color: #0f172a; font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 16px;">Distributor Information</h3>
                            <table style="width: 100%; font-size: 14px;">
                                <tr><td style="color: #64748b; padding-bottom: 8px; width: 120px;">Name</td><td style="font-weight: 700;">{order.user_name}</td></tr>
                                <tr><td style="color: #64748b; padding-bottom: 8px;">Email</td><td style="font-weight: 700;">{order.user_email}</td></tr>
                                <tr><td style="color: #64748b; padding-bottom: 8px;">Phone</td><td style="font-weight: 700;">{dist_phone}</td></tr>
                                <tr><td style="color: #64748b; padding-bottom: 8px;">GSTIN</td><td style="font-weight: 700;">{dist_gst}</td></tr>
                            </table>
                        </div>
                        <h3 style="color: #0f172a; font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 16px;">Order Breakdown</h3>
                        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                            <thead>
                                <tr style="text-align: left; color: #64748b;">
                                    <th style="padding: 12px; border-bottom: 2px solid #f1f5f9;">Product</th>
                                    <th style="padding: 12px; border-bottom: 2px solid #f1f5f9; text-align: center;">Qty</th>
                                    <th style="padding: 12px; border-bottom: 2px solid #f1f5f9; text-align: right;">Rate</th>
                                    <th style="padding: 12px; border-bottom: 2px solid #f1f5f9; text-align: right;">Amount</th>
                                </tr>
                            </thead>
                            <tbody>{items_html}</tbody>
                        </table>
                        <div style="text-align: right; margin-top: 32px; padding: 24px; background: #0f172a; color: #ffffff; border-radius: 16px;">
                            <span style="font-size: 14px; font-weight: 600; color: #94a3b8;">Total Order Value</span>
                            <div style="font-size: 28px; font-weight: 900;">₹{int(order.total_amount):,}</div>
                        </div>
                        <div style="margin-top: 32px;">
                            <h3 style="color: #0f172a; font-size: 16px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 12px;">Shipping Details</h3>
                            <div style="color: #475569; font-size: 14px; background: #f8fafc; padding: 20px; border-radius: 16px; border: 1px solid #f1f5f9;">
                                <strong>{order.shipping_address.get('address', '')}</strong><br>
                                {order.shipping_address.get('city', '')}{', ' + order.shipping_address.get('state') if order.shipping_address.get('state') else ''} {order.shipping_address.get('pincode', '')}<br>
                                <span style="display: block; margin-top: 8px; font-weight: 600;">Phone: {order.shipping_address.get('phone', '')}</span>
                            </div>
                        </div>
                    </div>
                    <div style="background: #f8fafc; padding: 32px; text-align: center; border-top: 1px solid #f1f5f9;">
                        <img src="cid:logo_img" alt="Priority Bags" style="height: 30px; margin-bottom: 16px; filter: grayscale(1); opacity: 0.5;">
                        <p style="color: #94a3b8; font-size: 12px; margin: 0; font-weight: 600;">High Spirit Commercial Ventures Pvt. Ltd</p>
                    </div>
                </div>
            </body>
        </html>
        """

        # Send notification to salesperson (primary) with admin CC
        notif_payload = {
            "from": sender_email,
            "to": admin_email,
            "subject": f"Order Placed: #{order.order_number} from {order.user_name}",
            "html": html_content,
            "attachments": attachments
        }
        if cc_email:
            notif_payload["cc"] = [cc_email]
        resend.Emails.send(notif_payload)
        logging.info(f"   ✅ Order notification sent to {admin_email}" + (f" (CC: {cc_email})" if cc_email else ""))

        # Send Distributor Email
        resend.Emails.send({
            "from": sender_email,
            "to": order.user_email,
            "subject": f"Order Placed: #{order.order_number} - Priority Bags",
            "html": html_content,
            "attachments": attachments
        })
        logging.info(f"   ✅ Distributor notification sent to {order.user_email}")

    except Exception as global_err:
        logging.error(f"❌ Global error in send_order_email (Resend): {str(global_err)}")


def _generate_order_pdf_bytes(order_number, user_name, user_email, dist_phone, dist_gst,
                               shipping_address, total_amount, final_items_list):
    """Generate PDF bytes for an order summary. Returns bytes or None on failure."""
    try:
        from fpdf import FPDF

        pdf = FPDF()
        pdf.add_page()

        logo_path = Path(__file__).parent.parent / "frontend" / "public" / "pdf logo.png"
        if logo_path.exists():
            pdf.image(str(logo_path), 10, 8, 33)

        def clean_text(text):
            if not text:
                return ""
            return str(text).encode('latin-1', 'replace').decode('latin-1')

        pdf.set_font("Arial", 'B', 16)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(0, 10, clean_text("ORDER SUMMARY"), 0, 1, 'R')

        pdf.set_font("Arial", 'B', 10)
        pdf.set_text_color(100, 116, 139)
        pdf.cell(0, 6, clean_text("HIGH SPIRIT COMMERCIAL VENTURES PVT. LTD"), 0, 1, 'R')
        pdf.ln(15)

        pdf.set_text_color(15, 23, 42)
        pdf.set_font("Arial", 'B', 12)
        pdf.cell(95, 10, clean_text(f"Order #: {order_number}"), 0, 0)
        pdf.cell(95, 10, clean_text(f"Order Date: {datetime.now().strftime('%d/%m/%Y')}"), 0, 1, 'R')
        pdf.ln(5)

        pdf.set_font("Arial", 'B', 10)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(95, 8, clean_text("DISTRIBUTOR DETAILS"), 0, 0)
        pdf.cell(95, 8, clean_text("SHIPPING ADDRESS"), 0, 1)

        pdf.set_font("Arial", '', 9)
        pdf.set_text_color(71, 85, 105)

        details_y = pdf.get_y()
        pdf.cell(95, 6, clean_text(f"Name: {user_name}"), 0, 0)

        addr = clean_text(shipping_address.get('address', ''))
        city = clean_text(shipping_address.get('city', ''))
        state = clean_text(shipping_address.get('state', ''))
        pin = clean_text(shipping_address.get('pincode', ''))
        pdf.multi_cell(95, 6, f"{addr}, {city}, {state} {pin}")

        pdf.set_xy(10, details_y + 6)
        pdf.cell(95, 6, clean_text(f"Email: {user_email}"), 0, 1)
        pdf.cell(95, 6, clean_text(f"Phone: {dist_phone}"), 0, 1)
        pdf.cell(95, 6, clean_text(f"GSTIN: {dist_gst}"), 0, 1)
        pdf.ln(10)

        pdf.set_fill_color(15, 23, 42)
        pdf.set_text_color(255, 255, 255)
        pdf.set_font("Arial", 'B', 10)
        pdf.cell(110, 10, clean_text(" Product"), 1, 0, 'L', True)
        pdf.cell(20, 10, clean_text("Qty"), 1, 0, 'C', True)
        pdf.cell(30, 10, clean_text("Rate"), 1, 0, 'R', True)
        pdf.cell(30, 10, clean_text("Amount"), 1, 1, 'R', True)

        pdf.set_text_color(15, 23, 42)
        pdf.set_font("Arial", '', 9)
        for item_data in final_items_list:
            name = item_data['name']
            qty = item_data['quantity']
            rate = round(item_data['rate'])
            amount = round(item_data['amount'])
            pdf.cell(110, 10, clean_text(f" {str(name)[:50]}"), 1)
            pdf.cell(20, 10, clean_text(str(qty)), 1, 0, 'C')
            pdf.cell(30, 10, clean_text(f"Rs.{rate:,}"), 1, 0, 'R')
            pdf.cell(30, 10, clean_text(f"Rs.{amount:,}"), 1, 1, 'R')

        pdf.ln(5)
        pdf.set_font("Arial", 'B', 12)
        pdf.cell(190, 10, clean_text(f"TOTAL VALUE: Rs.{int(total_amount):,}"), 0, 1, 'R')

        pdf.ln(20)
        pdf.set_font("Arial", 'I', 8)
        pdf.set_text_color(100, 116, 139)
        pdf.multi_cell(190, 5, clean_text(
            "Note: This is a system generated order summary. "
            "You can cancel your order from the portal before it is confirmed."
        ), 0, 'C')

        return bytes(pdf.output())
    except Exception as e:
        logging.error(f"❌ PDF generation failed: {e}")
        return None



async def send_order_whatsapp_with_pdf(order: Order, wa_data: dict):
    """
    Combined background task: generate order PDF, upload to Cloudinary,
    then send the order confirmation WhatsApp message with the PDF attached.
    Falls back to sending the text-only confirmation if PDF upload fails.
    """
    phone = wa_data.get('user_phone')
    pdf_url = None

    # Try to generate and upload PDF
    if os.environ.get('CLOUDINARY_API_KEY') and os.environ.get('INTERAKT_API_KEY'):
        try:
            distributor = await db.users.find_one({"id": order.user_id})
            dist_phone = distributor.get('phone', 'N/A') if distributor else 'N/A'
            dist_gst = distributor.get('gst_number', 'N/A') if distributor else 'N/A'

            consolidated_items = {}
            for item in order.items:
                pid = item.product_id if hasattr(item, 'product_id') else item.get('product_id', '')
                qty = item.quantity if hasattr(item, 'quantity') else item.get('quantity', 0)
                price = item.price if hasattr(item, 'price') else item.get('price', 0)
                if pid not in consolidated_items:
                    prod = await db.products.find_one({"id": pid})
                    p_name = prod.get('name', 'Unknown Product') if prod else pid
                    consolidated_items[pid] = {'name': p_name, 'quantity': 0, 'rate': price, 'amount': 0}
                consolidated_items[pid]['quantity'] += qty
                consolidated_items[pid]['amount'] += qty * price

            pdf_bytes = _generate_order_pdf_bytes(
                order_number=order.order_number,
                user_name=order.user_name,
                user_email=order.user_email,
                dist_phone=dist_phone,
                dist_gst=dist_gst,
                shipping_address=order.shipping_address,
                total_amount=order.total_amount,
                final_items_list=list(consolidated_items.values())
            )

            if pdf_bytes:
                loop = asyncio.get_event_loop()
                def _upload():
                    import io as _io
                    return cloudinary.uploader.upload(
                        _io.BytesIO(pdf_bytes),
                        resource_type="raw",
                        folder="priority_bags_order_pdfs",
                        public_id=f"Order_{order.order_number}_Summary",
                        format="pdf"
                    )
                result = await loop.run_in_executor(None, _upload)
                pdf_url = result.get("secure_url")
                if pdf_url:
                    logging.info(f"✅ PDF uploaded: {pdf_url}")
        except Exception as e:
            logging.error(f"⚠️ PDF generation/upload failed, sending text-only confirmation: {e}")

    # Send order confirmation to distributor (with PDF if available)
    try:
        if phone:
            interakt_service.send_order_confirmation(
                phone=phone,
                customer_name=wa_data.get('user_name', 'Distributor'),
                order_id=wa_data.get('order_number'),
                item_list=wa_data.get('item_list'),
                total_qty=wa_data.get('total_qty'),
                amount=wa_data.get('amount'),
                pdf_url=pdf_url
            )

        # Admin alert (text only)
        interakt_service.send_admin_order_alert(
            user_name=wa_data.get('user_name', 'Distributor'),
            product_names=wa_data.get('product_names', wa_data.get('item_list', 'N/A')),
            total_qty=wa_data.get('total_qty'),
            amount=wa_data.get('amount'),
            phone=wa_data.get('salesperson_phone') # Will fallback to admin if None
        )
    except Exception as e:
        logging.error(f"❌ send_order_whatsapp_with_pdf notification failed: {e}")


async def send_new_product_email(product: Product):
    logging.info(f"📧 Preparing to send new product email for: {product.name} via Resend")
    
    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
    
    if not resend.api_key or not sender_email:
        logging.warning("⚠️ Resend not configured. New product email skipped.")
        return

    # 1. Fetch all distributors
    distributors = await db.users.find({"role": "distributor"}, {"email": 1, "phone": 1, "name": 1, "_id": 0}).to_list(1000)
    recipient_emails = [d['email'] for d in distributors if d.get('email')]
    
    if not recipient_emails:
        logging.info("ℹ️ No distributor emails found to notify.")
        return

    # 2. Prepare Email Content
    try:
        image_url = product.images[0] if product.images else "https://via.placeholder.com/400x300?text=No+Image"
        product_link = f"https://prioritybags.com/products/{product.id}"
        
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc;">
                <tr>
                    <td align="center" style="padding: 40px 0;">
                        <table border="0" cellpadding="0" cellspacing="0" width="600" style="background-color: #ffffff; max-width: 600px; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
                            <tr>
                                <td align="center" style="background-color: #0f172a; padding: 40px;">
                                    <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em;">New Arrival!</h1>
                                    <p style="color: #94a3b8; margin: 8px 0 0 0; font-size: 16px;">Check out our latest addition</p>
                                </td>
                            </tr>
                            <tr>
                                <td align="center" style="background-color: #ffffff; padding: 0;">
                                    <img src="{image_url}" alt="{product.name}" style="display: block; width: 100%; max-height: 400px; object-fit: cover;">
                                </td>
                            </tr>
                            <tr>
                                <td style="padding: 40px;">
                                    <h2 style="color: #0f172a; margin: 0 0 8px 0; font-size: 24px; font-weight: 700;">{product.name}</h2>
                                    <p style="color: #64748b; font-size: 14px; margin: 0 0 24px 0; text-transform: uppercase; letter-spacing: 0.05em;">{product.category} / {product.sub_category}</p>
                                    <p style="color: #334155; font-size: 16px; line-height: 1.6; margin-bottom: 24px;">{product.description[:200]}...</p>
                                    <div style="background-color: #f1f5f9; padding: 20px; border-radius: 8px; text-align: center; margin-bottom: 32px;">
                                        <p style="color: #64748b; font-size: 12px; margin: 0 0 4px 0; font-weight: 600; text-transform: uppercase;">Wholesale Price</p>
                                        <p style="color: #0f172a; font-size: 32px; margin: 0; font-weight: 900;">₹{int(product.price):,}</p>
                                    </div>
                                    <table border="0" cellpadding="0" cellspacing="0" width="100%">
                                        <tr><td align="center"><a href="{product_link}" style="display: inline-block; background-color: #2563eb; color: #ffffff; font-size: 16px; font-weight: 600; text-decoration: none; padding: 16px 32px; border-radius: 8px;">View on Portal</a></td></tr>
                                    </table>
                                </td>
                            </tr>
                            <tr>
                                <td align="center" style="background-color: #f8fafc; padding: 32px; border-top: 1px solid #f1f5f9; color: #94a3b8; font-size: 12px;">
                                    <p style="margin: 0 0 8px 0;">Priority Bags - High Spirit Commercial Ventures Pvt. Ltd</p>
                                    <p style="margin: 0;">You are receiving this email as a registered distributor.</p>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
            </table>
        </body>
        </html>
        """

        # 3. Send WhatsApp Notification to Admin via Interakt
        try:
            interakt_service.send_new_product_launch(
                phone=os.getenv("WHATSAPP_ADMIN_NUMBER"),
                product_name=product.name,
                category=product.category
            )
        except Exception as tg_err:
            logging.error(f"❌ Failed to send Interakt notification: {tg_err}")

        # 4. Send Email Notifications via Resend
        logging.info(f"📤 Sending new product email to {len(recipient_emails)} distributors via Resend...")
        for email_addr in recipient_emails:
            try:
                resend.Emails.send({
                    "from": sender_email,
                    "to": email_addr,
                    "subject": f"New Arrival: {product.name}",
                    "html": html_content
                })
            except Exception as e:
                logging.error(f"❌ Failed to email {email_addr} via Resend: {e}")
                
        logging.info("✅ New product notifications completed.")

    except Exception as e:
        logging.error(f"❌ Error in send_new_product_email (Resend): {e}")

def send_interakt_notification(notification_type: str, data: dict):
    """
    Sends WhatsApp notifications via Interakt.
    """
    try:
        phone = data.get('user_phone')
        
        if notification_type == 'order_placed':
            # 1. Send Confirmation to User
            if phone:
                interakt_service.send_order_confirmation(
                    phone=phone,
                    customer_name=data.get('user_name', 'Distributor'),
                    order_id=data.get('order_number'),
                    item_list=data.get('item_list'),
                    total_qty=data.get('total_qty'),
                    amount=data.get('amount')
                )
            
            # 2. Send Alert to Admin
            interakt_service.send_admin_order_alert(
                user_name=data.get('user_name', 'Distributor'),
                product_names=data.get('product_names', data.get('item_list', 'N/A')),
                total_qty=data.get('total_qty'),
                amount=data.get('amount')
            )

        elif notification_type == 'status_update':
            # Only send to distributor, not admin
            if not phone:
                logging.warning("⚠️ No distributor phone for status update. Skipping WhatsApp.")
                return
            interakt_service.send_order_status_update(
                phone=phone,
                order_number=data.get('order_number'),
                status=data.get('status', 'Updated')
            )

        elif notification_type == 'new_launch':
            interakt_service.send_new_product_launch(
                phone=phone,
                product_name=data.get('product_name'),
                category=data.get('category')
            )

        elif notification_type == 'offer':
            # Interakt uses template for offers too
            interakt_service.send_template_message(
                phone=phone,
                template_name="special_offer",
                body_values=[data.get('offer_title', 'Offer'), data.get('offer_details', '')]
            )
    except Exception as e:
        logging.error(f"❌ Interakt Service Error: {e}")

async def notify_registered_distributors_restock(product_id: str, product_name: str, stock_qty: int, price: float):
    """Send restock WhatsApp only to distributors who clicked Notify Me for this product."""
    try:
        registrations = await db.stock_notifications.find(
            {"product_id": product_id},
            {"_id": 0, "user_id": 1, "phone": 1, "name": 1}
        ).to_list(None)

        if not registrations:
            logging.info(f"📭 No restock registrations for product {product_id} ({product_name})")
            return

        for reg in registrations:
            phone = reg.get('phone')
            if phone:
                interakt_service.send_restock(
                    phone=phone,
                    customer_name=reg.get('name', 'Distributor'),
                    product_name=product_name,
                    stock_qty=stock_qty,
                    price=price
                )

        await db.stock_notifications.delete_many({"product_id": product_id})
        logging.info(f"✅ Restock alerts sent to {len(registrations)} distributors for: {product_name}")
    except Exception as e:
        logging.error(f"❌ Restock notification failed: {e}")


@api_router.post("/products/{product_id}/notify-me")
async def toggle_notify_me(product_id: str, current_user: User = Depends(get_current_user)):
    """Register or unregister the current distributor for a restock notification."""
    existing = await db.stock_notifications.find_one({"product_id": product_id, "user_id": current_user.id})
    if existing:
        await db.stock_notifications.delete_one({"product_id": product_id, "user_id": current_user.id})
        return {"registered": False}
    product = await db.products.find_one({"id": product_id}, {"_id": 0, "stock": 1})
    if product and product.get("stock", 0) > 0:
        raise HTTPException(status_code=400, detail="Product is already in stock")
    await db.stock_notifications.insert_one({
        "product_id": product_id,
        "user_id": current_user.id,
        "phone": current_user.phone,
        "name": current_user.name,
        "created_at": datetime.utcnow()
    })
    return {"registered": True}


@api_router.get("/products/notify-me/my-registrations")
async def get_my_notify_registrations(current_user: User = Depends(get_current_user)):
    """Return list of product IDs the current user is registered to be notified for."""
    registrations = await db.stock_notifications.find(
        {"user_id": current_user.id},
        {"_id": 0, "product_id": 1}
    ).to_list(None)
    return [r["product_id"] for r in registrations]


@api_router.get("/products/{product_id}/notify-me/status")
async def get_notify_me_status(product_id: str, current_user: User = Depends(get_current_user)):
    """Check if the current user is registered for a restock notification on this product."""
    existing = await db.stock_notifications.find_one({"product_id": product_id, "user_id": current_user.id})
    return {"registered": bool(existing)}

# Auth Routes
@api_router.post("/auth/register", response_model=User)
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

@api_router.post("/auth/login", response_model=Token)
@limiter.limit("5/minute")
async def login(request: Request, credentials: UserLogin):
    # Final try: exact match, then case-insensitive regex
    import re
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

    user_obj = User(**{k: v for k, v in user.items() if k != 'hashed_password'})
    if isinstance(user_obj.created_at, str):
        user_obj.created_at = datetime.fromisoformat(user_obj.created_at)

    access_token = create_access_token(data={"sub": user_obj.id, "email": user_obj.email})
    return Token(access_token=access_token, token_type="bearer", user=user_obj)

@api_router.post("/auth/change-password")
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

@api_router.get("/auth/me", response_model=User)
async def get_me(current_user: User = Depends(get_current_user)):
    return current_user

@api_router.post("/auth/logout")
async def logout(credentials: HTTPAuthorizationCredentials = Depends(security)):
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        jti = payload.get("jti")
        if jti:
            _token_blacklist.add(jti)
    except JWTError:
        pass  # Already invalid — no action needed
    return {"message": "Logged out successfully"}


class ForgotPasswordRequest(BaseModel):
    identifier: str  # email or username


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def password_strength(cls, v):
        return _validate_password_strength(v)


_RESET_TOKEN_EXPIRE_MINUTES = 30


@api_router.post("/auth/forgot-password")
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
            logging.error(f"❌ Password reset email failed: {e}")

    return {"message": "If that account exists, a reset link has been sent."}


@api_router.post("/auth/reset-password")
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

# Category Routes
@api_router.post("/categories", response_model=Category)
async def create_category(category_data: CategoryCreate, current_user: User = Depends(get_admin_user)):
    category = Category(**category_data.model_dump())
    await db.categories.insert_one(category.model_dump())
    return category

@api_router.get("/categories", response_model=List[Category])
async def get_categories():
    categories = await db.categories.find({}, {"_id": 0}).to_list(100)
    return categories

@api_router.get("/categories/{slug}", response_model=Category)
async def get_category(slug: str):
    slug_to_query = slug
    if slug in ['luggage', 'travelling-bag']:
        # Try both slugs to ensure we find the correct document
        category = await db.categories.find_one({"slug": {"$in": ['luggage', 'travelling-bag']}}, {"_id": 0})
    else:
        category = await db.categories.find_one({"slug": slug}, {"_id": 0})
        
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
    return category

@api_router.put("/categories/{category_id}", response_model=Category)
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

@api_router.delete("/categories/{category_id}")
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

# Secondary Sales Routes
@api_router.post("/sales/secondary", response_model=SecondarySale)
async def create_secondary_sale(sale_data: SecondarySaleCreate, current_user: User = Depends(get_current_user)):
    if current_user.role != "distributor":
        raise HTTPException(status_code=403, detail="Only distributors can log secondary sales")
    
    sale_dict = sale_data.model_dump()
    sale_dict['distributor_id'] = current_user.id
    sale_dict['distributor_name'] = current_user.name
    
    sale = SecondarySale(**sale_dict)
    await db.secondary_sales.insert_one(sale.model_dump())
    return sale

@api_router.get("/sales/secondary", response_model=List[SecondarySale])
async def get_my_secondary_sales(current_user: User = Depends(get_current_user)):
    sales = await db.secondary_sales.find({"distributor_id": current_user.id}).sort("created_at", -1).to_list(100)
    return sales

@api_router.get("/admin/sales/secondary", response_model=List[SecondarySale])
async def get_all_secondary_sales(current_user: User = Depends(get_admin_user)):
    sales = await db.secondary_sales.find({}).sort("created_at", -1).to_list(200)
    return sales

@api_router.post("/admin/sales/secondary", response_model=SecondarySale)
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

# Banner Routes
@api_router.post("/banners", response_model=Banner)
async def create_banner(banner_data: Banner, current_user: User = Depends(get_admin_user)):
    await db.banners.insert_one(banner_data.model_dump())
    return banner_data

@api_router.get("/banners", response_model=List[Banner])
async def get_banners():
    banners = await db.banners.find({"active": True}, {"_id": 0}).to_list(100)
    return banners

@api_router.get("/banners/all", response_model=List[Banner])
async def get_all_banners(current_user: User = Depends(get_admin_user)):
    banners = await db.banners.find({}, {"_id": 0}).to_list(100)
    return banners

@api_router.put("/banners/{banner_id}", response_model=Banner)
async def update_banner(banner_id: str, banner_data: Banner, current_user: User = Depends(get_admin_user)):
    await db.banners.update_one({"id": banner_id}, {"$set": banner_data.model_dump(exclude={"id"})})
    return banner_data

@api_router.delete("/banners/{banner_id}")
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

# Product Routes
@api_router.post("/products", response_model=Product)
async def create_product(
    product_data: ProductCreate, 
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_admin_user)
):
    data = product_data.model_dump()

    # Auto-distribute stock across colors
    total_stock = data.get('stock', 0)
    colors = data.get('colors', [])
    if colors and total_stock > 0:
        n = len(colors)
        base = total_stock // n
        rem = total_stock % n
        for idx, c in enumerate(colors):
            c['stock'] = base + (1 if idx < rem else 0)

    product = Product(**data)
    doc = product.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    await db.products.insert_one(doc)
    invalidate_products_cache()

    # Trigger Email Notification in Background
    background_tasks.add_task(send_new_product_email, product)

    return product

@api_router.get("/products/emergency-cleanup-v5")
async def emergency_cleanup_v5(current_user: User = Depends(get_super_admin_user)):
    """
    Smart Inventory Cleanup V5:
    1. Replaces shorthands (Bpnk, Lpnk, PNK) with full names (BLUSH PINK, LIGHT PINK, PINK).
    2. Merges stock if duplicates exist.
    3. Removes "Standard" colors.
    4. Recalculates total product stock.
    """
    logging.info("🚀 SMART CLEANUP V5 TRIGGERED")
    
    # Mapping for merging
    SHORTHAND_MAP = {
        "BPNK": "BLUSH PINK", "LPNK": "LIGHT PINK", "PNK": "PINK",
        "GRY": "GREY", "NBL": "NAVY BLUE", "RBL": "ROYAL BLUE", 
        "RD": "RED", "BLK": "BLACK", "YLW": "YELLOW", "DGR": "DARK GREY"
    }
    
    products = await db.products.find({}).to_list(length=None)
    cleaned_count = 0
    merged_total = 0
    
    for p in products:
        colors = p.get('colors', [])
        if not colors: continue
        
        new_colors_dict = {} # Target Name -> Color Object
        changed = False
        
        for c in colors:
            raw_name = str(c.get('name', '')).strip()
            up_name = raw_name.upper()
            
            # 1. Skip Standard/Empty
            if up_name in ["STANDARD", ""]:
                changed = True
                continue
                
            # 2. Determine proper name
            target_name = SHORTHAND_MAP.get(up_name, up_name)
            target_name = " ".join(target_name.upper().split())
            
            if target_name not in new_colors_dict:
                # First time seeing this target name
                c['name'] = target_name # Ensure it uses the full name
                new_colors_dict[target_name] = c
                if target_name != raw_name: changed = True
            else:
                # Duplicate! Merge stock
                existing = new_colors_dict[target_name]
                old_stock = int(existing.get('stock', 0))
                add_stock = int(c.get('stock', 0))
                
                # Logic: If the current color being merged is a SHORTHAND, 
                # we don't necessarily want to SUM them if the Full Name 
                # already accounts for the total.
                # However, to be safe and avoid data loss, we sum. 
                # (User can always re-sync from Excel to get perfectly clean numbers).
                existing['stock'] = old_stock + add_stock
                changed = True
                merged_total += 1

        if changed:
            final_colors = list(new_colors_dict.values())
            # Recalculate total stock from colors
            total_stock = sum(int(c.get('stock', 0)) for c in final_colors)
            
            await db.products.update_one(
                {"id": p['id']},
                {"$set": {"colors": final_colors, "stock": total_stock}}
            )
            cleaned_count += 1
            
    msg = f"✅ Smart Cleanup Complete! Processed {len(products)} products. Fixed {cleaned_count} products and merged {merged_total} duplicates."
    logging.info(msg)
    return {"success": True, "message": msg}

@api_router.get("/products/emergency-cleanup-v4")
async def emergency_cleanup_v4(current_user: User = Depends(get_super_admin_user)):
    return await emergency_cleanup_v5(current_user)

@api_router.get("/products")
async def get_products(
    category: Optional[str] = None,
    sub_category: Optional[str] = None,
    is_upcoming: Optional[bool] = None,
    is_featured: Optional[bool] = None,
    is_new: Optional[bool] = None,
    search: Optional[str] = None,
    include_out_of_stock: Optional[bool] = False
):
    cache_key = f"{category}|{sub_category}|{is_upcoming}|{is_featured}|{is_new}|{search}|{include_out_of_stock}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    try:
        from typing import Any
        query: dict[str, Any] = {}
        if category:
            if str(category).lower() in ['luggage', 'travelling-bag']:
                query['category'] = {"$in": ['luggage', 'travelling-bag']}
            else:
                query['category'] = category
        if sub_category: query['sub_category'] = sub_category
        if is_upcoming is not None:
            if is_upcoming: query['is_upcoming'] = True
            else: query['is_upcoming'] = {"$ne": True}

        if is_featured is not None:
            if is_featured: query['is_featured'] = True
            else: query['is_featured'] = {"$ne": True}

        if is_new is not None:
            if is_new: query['is_new'] = True
            else: query['is_new'] = {"$ne": True}

        if not include_out_of_stock:
            query['stock'] = {"$gt": 0}

        if search:
            import re
            search_regex = {"$regex": re.escape(search), "$options": "i"}
            or_conditions = [
                {"name": search_regex},
                {"category": search_regex},
                {"sub_category": search_regex},
                {"sku": search_regex}
            ]
            
            # Map search term 'Luggage' to internal slug too
            if 'luggage' in str(search).lower():
                or_conditions.append({"category": "travelling-bag"})
            
            query["$or"] = or_conditions

        # Get products from DB
        raw_products = await db.products.find(query, {"_id": 0}).to_list(2000)

        cleaned_products = []
        for p in raw_products:
            try:
                # Ensure basic fields exist to prevent frontend crashes
                p['id'] = p.get('id', str(uuid.uuid4()))
                p['name'] = p.get('name', 'Unnamed Product')

                # Robust type casting for price and stock
                try: p['price'] = float(p.get('price', 0))
                except (ValueError, TypeError): p['price'] = 0.0

                try: p['stock'] = int(p.get('stock', 0))
                except (ValueError, TypeError): p['stock'] = 0

                p['images'] = p.get('images', [])
                if not isinstance(p['images'], list): p['images'] = []

                # Handle created_at carefully
                c_at = p.get('created_at')
                if isinstance(c_at, str):
                    try: p['created_at'] = datetime.fromisoformat(c_at.replace('Z', '+00:00'))
                    except: p['created_at'] = datetime.now(timezone.utc)
                elif not isinstance(c_at, datetime):
                    p['created_at'] = datetime.now(timezone.utc)

                # Ensure colors is a list
                if 'colors' not in p or not isinstance(p['colors'], list):
                    p['colors'] = []

                cleaned_products.append(p)
            except Exception as item_err:
                logging.warning(f"Skipping a messy product: {item_err}")
                continue

        # Custom Sorting: Products with images FIRST, then by stock level
        cleaned_products.sort(
            key=lambda x: (
                len(x.get('images', [])) > 0,
                x.get('stock', 0)
            ),
            reverse=True
        )

        _cache_set(cache_key, cleaned_products)
        return cleaned_products
    except Exception as e:
        logging.error(f"Global products error: {e}")
        return []

@api_router.get("/products/{product_id}", response_model=Product)
async def get_product(product_id: str):
    product = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    if isinstance(product['created_at'], str):
        product['created_at'] = datetime.fromisoformat(product['created_at'])
    return product

@api_router.put("/products/{product_id}", response_model=Product)
async def update_product(product_id: str, product_data: ProductCreate, background_tasks: BackgroundTasks, current_user: User = Depends(get_admin_user)):
    existing = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Product not found")

    update_data = product_data.model_dump()

    # Auto-distribute stock across colors on update
    total_stock = update_data.get('stock', 0)
    colors = update_data.get('colors', [])
    if colors and total_stock > 0:
        n = len(colors)
        base = total_stock // n
        rem = total_stock % n
        for idx, c in enumerate(colors):
            c['stock'] = base + (1 if idx < rem else 0)

    # Detect removed images and wipe from Cloudinary
    existing_images = existing.get('images', [])
    new_images = update_data.get('images', [])
    removed_images = [img for img in existing_images if img not in new_images]
    for img in removed_images:
        delete_cloudinary_image(img)

    old_stock = int(existing.get('stock', 0))
    new_stock = int(update_data.get('stock', 0))

    await db.products.update_one({"id": product_id}, {"$set": update_data})
    invalidate_products_cache()

    # Notify registered distributors if product was out of stock and is now restocked
    if old_stock == 0 and new_stock > 0:
        background_tasks.add_task(
            notify_registered_distributors_restock,
            product_id,
            update_data.get('name', existing.get('name', 'Product')),
            new_stock,
            update_data.get('price', existing.get('price', 0))
        )

    updated = await db.products.find_one({"id": product_id}, {"_id": 0})
    if isinstance(updated['created_at'], str):
        updated['created_at'] = datetime.fromisoformat(updated['created_at'])
    return Product(**updated)

@api_router.post("/products/stock-update")
async def bulk_update_stock(
    file: UploadFile = File(...),
    dry_run: bool = False,
    scope: Optional[str] = None,
    current_user: User = Depends(get_admin_user)
):
    try:
        contents = await file.read()
        _validate_upload(contents, _ALLOWED_EXCEL_TYPES, _MAX_EXCEL_SIZE, file.content_type or "")
        
        # Read Excel using Pandas
        try:
            df = pd.read_excel(io.BytesIO(contents))
        except Exception as e:
            raise HTTPException(status_code=400, detail="Invalid Excel file. Please upload .xlsx")
            
        logging.info(f"📂 Manual Stock Update via API by {current_user.email}")
        
        # Use simple, robust shared logic
        result = await process_stock_dataframe(df, admin_email=current_user.email, dry_run=dry_run, scope=scope)
        if not dry_run:
            invalidate_products_cache()
        return result

    except HTTPException as he:
        raise he
    except Exception as e:
        import traceback
        logging.error(f"❌ Manual Stock Update Failed: {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Stock Update Failed: {str(e)}")

@api_router.post("/products/price-update")
async def bulk_update_prices(
    file: UploadFile = File(...),
    current_user: User = Depends(get_super_admin_user)
):
    try:
        contents = await file.read()
        _validate_upload(contents, _ALLOWED_EXCEL_TYPES, _MAX_EXCEL_SIZE, file.content_type or "")
        df = pd.read_excel(io.BytesIO(contents))
        
        def normalize(s):
            return str(s).strip().upper().replace(' ', '').replace('_', '').replace('-', '')
            
        cols = {normalize(c): c for c in df.columns}
        
        def get_col(options):
            for opt in options:
                n_opt = normalize(opt)
                if n_opt in cols: return cols[n_opt]
            return None

        # Headers logic based on user's manual price list format
        group_col = get_col(['NAME', 'PRODUCT NAME', 'PRODUCT', 'DESIGN GROUP', 'DESIGNGROUP', 'DESIGN', 'GROUP', 'MODEL', 'PARTICULARS'])
        cat_col = get_col(['CATEGORY', 'CAT', 'NAME_OF_GROUP'])
        sub_cat_col = get_col(['SUB CATEGORY', 'SUB_CATEGORY', 'SUBCATEGORY', 'SUB CAT'])
        mrp_col = get_col(['MRP', 'M.R.P', 'PRICE', 'RATE', 'PRINT MRP', 'MRP PRICE'])
        net_price_col = get_col(['NEW PRICE', 'NET PRICE', 'DISTRIBUTOR PRICE', 'DEALER PRICE', 'RATE', 'PRICE'])

        if not group_col or (not mrp_col and not net_price_col):
            raise HTTPException(status_code=400, detail="Excel must have columns for 'Product Name'/'Design Group' and either 'MRP' or 'New Price'.")

        updated_count = 0
        records = df.to_dict('records')
        logging.info(f"📊 Processing {len(records)} rows for Bulk Price Update")
        import re
        for row in records:
            group = str(row.get(group_col) or '').strip()
            if not group or group.upper() == 'NAN': continue
            
            try:
                raw_mrp = str(row.get(mrp_col) or '0')
                clean_mrp = re.sub(r'[^0-9.]', '', raw_mrp)
                new_mrp = float(clean_mrp) if clean_mrp else 0
            except: 
                new_mrp = 0

            try:
                raw_net = str(row.get(net_price_col) or '0')
                clean_net = re.sub(r'[^0-9.]', '', raw_net)
                new_price = float(clean_net) if clean_net else 0
            except:
                new_price = 0

            # If net price is not provided, calculate it from MRP (67.75% discount)
            if new_price <= 0 and new_mrp > 0:
                new_price = round(new_mrp * (1 - 67.75/100))
            
            # If MRP is not provided, but net price is, we might just set MRP to Net or leave it
            # Usually MRP is always there in their lists.
            
            if new_price <= 0 and new_mrp <= 0: continue

            # Query construction
            # Match by design_group OR name (partial match to catch "Stellar 001" in "Stellar 001 Blue")
            # Support multiple products in one row if separated by /, +, or ,
            search_terms = re.split(r'[/+,]', group)
            search_regex = "|".join([re.escape(t.strip()) for t in search_terms if t.strip()])
            
            if not search_regex: continue

            query = {
                "$or": [
                    {"design_group": {"$regex": search_regex, "$options": "i"}},
                    {"name": {"$regex": search_regex, "$options": "i"}}
                ]
            }
            
            # Optional refinement by category/sub-category if columns are found
            cat = str(row.get(cat_col) or '').strip()
            if cat and cat.upper() != 'NAN':
                # Map common names to DB slugs
                if cat.upper() in ['BACKPACK', 'BACKPACKS']: query['category'] = 'backpacks'
                elif cat.upper() in ['LUGGAGE', 'TRAVELLING BAG', 'TRAVEL', 'TRAVEL BAGS', 'TRAVELLING-BAG']: 
                    query['category'] = 'travelling-bag'
                elif cat.upper() in ['ACCESSORIES', 'ACCESSORY']: query['category'] = 'accessories'
            
            sub_cat = str(row.get(sub_cat_col) or '').strip()
            if sub_cat and sub_cat.upper() != 'NAN':
                query['sub_category'] = {"$regex": f"^{re.escape(sub_cat)}$", "$options": "i"}

            logging.info(f"🔍 Price Update Query: {query} -> New MRP: {new_mrp}, New Price: {new_price}")
            res = await db.products.update_many(query, {"$set": {"mrp": new_mrp, "price": new_price}})
            updated_count += res.modified_count
            if res.modified_count > 0:
                logging.info(f"   ✅ Updated {res.modified_count} products for group '{group}'")
            else:
                logging.warning(f"   ⚠️ No products matched for group '{group}' with query {query}")

        logging.info(f"✅ Bulk Price Update Finished. Total updated: {updated_count}")
        return {"message": f"Successfully updated prices for {updated_count} products across matching design groups."}

    except HTTPException as he: raise he
    except Exception as e:
        import traceback
        logging.info(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Price Update Failed: {str(e)}")

@api_router.delete("/products/reset")
async def reset_products(current_user: User = Depends(get_admin_user)):
    try:
        # 1. Delete all images in the 'priority_bags_products' folder
        try:
            # This deletes all resources with the prefix (folder included)
            cloudinary.api.delete_resources_by_prefix("priority_bags_products")
            logging.info("🗑️ Wiped all Cloudinary images in 'priority_bags_products'")
        except Exception as c_err:
            logging.error(f"Failed to wipe Cloudinary folder: {c_err}")

        # 2. Delete DB records
        await db.products.delete_many({})
        return {"message": "All products and remote images deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Reset failed: {str(e)}")

@api_router.delete("/products/{product_id}")
async def delete_product(product_id: str, current_user: User = Depends(get_admin_user)):
    # 1. Fetch the product to get image URLs
    product = await db.products.find_one({"id": product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    # 2. Delete images from Cloudinary
    images = product.get('images', [])
    if images:
        for img_url in images:
            delete_cloudinary_image(img_url)

    # 3. Delete from Database
    await db.products.delete_one({"id": product_id})
    invalidate_products_cache()
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "product_deleted",
        "target_id": product_id,
        "target_name": product.get("name", ""),
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {"message": "Product and associated images deleted successfully"}

@api_router.post("/products/bulk-delete")
async def bulk_delete_products(product_ids: List[str], current_user: User = Depends(get_admin_user)):
    if not product_ids:
        return {"message": "No products selected"}
    
    # 1. Fetch all products to get their image URLs
    cursor = db.products.find({"id": {"$in": product_ids}})
    found_products = await cursor.to_list(length=len(product_ids))
    
    # 2. Delete all images from Cloudinary
    for product in found_products:
        images = product.get('images', [])
        if images:
            for img_url in images:
                delete_cloudinary_image(img_url)
    
    # 3. Delete from Database
    result = await db.products.delete_many({"id": {"$in": product_ids}})
    invalidate_products_cache()
    return {"message": f"Successfully deleted {result.deleted_count} products"}

@api_router.delete("/products/{product_id}/image")
async def delete_product_image(product_id: str, image_url: str, current_user: User = Depends(get_admin_user)):
    product = await db.products.find_one({"id": product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    
    # 1. Remove from DB list
    images = product.get('images', [])
    if image_url in images:
        await db.products.update_one(
            {"id": product_id},
            {"$pull": {"images": image_url}}
        )
        # 2. Delete from Cloudinary
        delete_cloudinary_image(image_url)
        return {"message": "Image deleted from product and Cloudinary"}
    
    raise HTTPException(status_code=400, detail="Image not found in product")

@api_router.delete("/orders/reset")
async def reset_orders(current_user: User = Depends(get_admin_user)):
    try:
        await db.orders.delete_many({})
        # Also maybe reset sequential order numbers if they are stored elsewhere,
        # but usually it's just deleting the documents.
        return {"message": "All orders deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Reset failed: {str(e)}")

@api_router.delete("/admin/users/reset")
async def reset_users_by_role(role: str = "distributor", current_user: User = Depends(get_admin_user)):
    try:
        await db.users.delete_many({"role": role})
        return {"message": f"All users with role '{role}' deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Reset failed: {str(e)}")

async def background_process_bulk_upload(zip_path, extract_path, original_filename=None):
    try:
        # 1. Extract — guard against Zip Slip path traversal
        try:
            abs_extract = os.path.abspath(extract_path)
            with zipfile.ZipFile(zip_path, 'r') as zip_ref:
                for member in zip_ref.infolist():
                    dest = os.path.abspath(os.path.join(abs_extract, member.filename))
                    if not dest.startswith(abs_extract + os.sep) and dest != abs_extract:
                        logging.error(f"❌ Zip Slip attempt blocked: {member.filename}")
                        raise ValueError(f"Unsafe zip entry: {member.filename}")
                zip_ref.extractall(extract_path)
        except zipfile.BadZipFile:
            logging.error("❌ Invalid Zip File in Background Task")
            return
        except ValueError:
            logging.error("❌ Zip extraction aborted due to path traversal attempt")
            return

        # 2. Process Folders
        updated_count = 0
        errors = []
        
        # Pre-fetch all products for matching
        all_products = await db.products.find({}, {"name": 1, "sku": 1, "id": 1, "images": 1}).to_list(5000)

        # Semaphore for concurrent uploads
        upload_sem = asyncio.Semaphore(10)
        
        async def upload_helper(img_path):
            async with upload_sem:
                loop = asyncio.get_event_loop()
                def _do_upload():
                    return cloudinary.uploader.upload(img_path, folder="priority_bags_products")
                
                try:
                    resp = await loop.run_in_executor(None, _do_upload)
                    return resp.get("secure_url")
                except Exception as e:
                    logging.error(f"Upload failed: {e}")
                    raise e

        # Iterate all directories recursively
        for root, dirs, files in os.walk(extract_path):
            folder_name = os.path.basename(root)
            
            # Determine match target
            clean_folder = folder_name.strip().upper()
            
            # Special Handling for Root Directory (Use Zip Filename)
            if root == str(extract_path):
                if original_filename:
                    clean_folder = Path(original_filename).stem.strip().upper()
                else:
                    continue # Skip root if no filename context
            
            # Match Logic
            matched_product = None
            longest_match_len = 0
            
            for p in all_products:
                p_name = p.get('name', '').strip().upper()
                p_sku = p.get('sku', '').strip().upper()
                
                # Check Name Match (Prefix)
                if p_name and clean_folder.startswith(p_name):
                    if len(p_name) > longest_match_len:
                        matched_product = p
                        longest_match_len = len(p_name)
                
                # Check SKU Match (Prefix or Exact)
                if p_sku and clean_folder.startswith(p_sku):
                    matched_product = p
                    break
            
            if matched_product:
                # OPTIMIZATION: If product already has images, SKIP this folder.
                if matched_product.get('images') and len(matched_product['images']) > 0:
                    logging.info(f"⏭️ Skipping '{folder_name}' - Product '{matched_product.get('name')}' already has images.")
                    continue

                logging.info(f"📂 Matched '{clean_folder}' -> Product '{matched_product.get('name')}'")
                
                # Gather all image upload tasks for this folder
                tasks = []
                for img_file in files:
                    if img_file.lower().endswith(('.png', '.jpg', '.jpeg', '.webp')):
                        img_path = os.path.join(root, img_file)
                        tasks.append(upload_helper(img_path))
                
                if tasks:
                    results = await asyncio.gather(*tasks, return_exceptions=True)
                    new_images = []
                    for res in results:
                        if isinstance(res, Exception):
                            errors.append(f"Failed image in {folder_name}: {res}")
                        elif res:
                            new_images.append(res)

                    if new_images:
                        await db.products.update_one(
                            {"id": matched_product['id']},
                            {"$addToSet": {"images": {"$each": new_images}}}
                        )
                        # Mark in-memory product as having images so we don't process other folders for it
                        matched_product['images'] = new_images
                        updated_count += 1
            else:
                pass

        # Send WhatsApp Notification to Admin via Interakt
        try:
            interakt_service.send_admin_alert(
                f"✅ Bulk Asset Upload Complete!\nSource: {original_filename or 'Zip'}\nUpdated: {updated_count}\nErrors: {len(errors)}"
            )
        except Exception as e:
            logging.error(f"Failed to send Interakt notification: {e}")

    except Exception as e:
        logging.error(f"❌ Bulk Upload Failed: {e}")
    finally:
        # Cleanup Validation
        if os.path.exists(zip_path):
            try: os.remove(zip_path)
            except: pass
        if os.path.exists(extract_path):
            try: shutil.rmtree(extract_path)
            except: pass

_ALLOWED_ZIP_TYPES = {"application/zip", "application/x-zip-compressed", "application/octet-stream"}
_ALLOWED_EXCEL_TYPES = {
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    "application/octet-stream",
}

@api_router.post("/products/bulk-image-upload")
async def bulk_image_upload(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    current_user: User = Depends(get_admin_user)
):
    # Temp Paths
    file_id = str(uuid.uuid4())
    zip_path = UPLOAD_DIR / f"{file_id}.zip"
    extract_path = UPLOAD_DIR / file_id

    try:
        # Validate before saving to disk
        content = await file.read()
        _validate_upload(content, _ALLOWED_ZIP_TYPES, _MAX_ZIP_SIZE, file.content_type or "")

        # 1. Save Zip Locally Temp
        with open(zip_path, "wb") as f:
            f.write(content)
            
        # 2. Add to Background Tasks
        background_tasks.add_task(background_process_bulk_upload, zip_path, extract_path, file.filename)

        return {
            "message": "Bulk Upload Started. You will receive a WhatsApp notification when complete.",
            "errors": []
        }

    except Exception as e:
        # Cleanup on immediate fail
        if os.path.exists(zip_path): os.remove(zip_path)
        raise HTTPException(status_code=500, detail=str(e))

# Local Folder Sync (Alternative to Zip Upload)
class SyncFolderRequest(BaseModel):
    folder_path: str

async def background_sync_local_folder(folder_path):
    try:
        logging.info(f"🔄 Starting Local Sync for: {folder_path}")
        if not os.path.exists(folder_path):
            logging.error(f"❌ Path not found: {folder_path}")
            return

        updated_count = 0
        errors = []
        
        # Pre-fetch products
        all_products = await db.products.find({}, {"name": 1, "sku": 1, "id": 1, "images": 1}).to_list(None)
        
        # Concurrency
        upload_sem = asyncio.Semaphore(10)
        
        async def upload_helper(img_path):
            async with upload_sem:
                loop = asyncio.get_event_loop()
                def _do_upload():
                    return cloudinary.uploader.upload(img_path, folder="priority_bags_products")
                try:
                    res = await loop.run_in_executor(None, _do_upload)
                    return res.get("secure_url")
                except Exception as e:
                    return e

        # Iterate
        for root, dirs, files in os.walk(folder_path):
            folder_name = os.path.basename(root)
            clean_folder = folder_name.strip().upper()
            
            # Match Logic
            matched_product = None
            longest_match_len = 0
            
            for p in all_products:
                p_name = p.get('name', '').strip().upper()
                p_sku = p.get('sku', '').strip().upper()
                
                # Check Name Match (Prefix)
                if p_name and clean_folder.startswith(p_name):
                    if len(p_name) > longest_match_len:
                        matched_product = p
                        longest_match_len = len(p_name)
                
                # Check SKU Match
                if p_sku and clean_folder.startswith(p_sku):
                    matched_product = p
                    break
            
            if matched_product:
                # Skip if already has images
                if matched_product.get('images') and len(matched_product['images']) > 0:
                    logging.info(f"⏭️ Skipping '{folder_name}' - Product already has images.")
                    continue

                logging.info(f"📂 Matched '{clean_folder}' -> Product '{matched_product.get('name')}'")
                
                tasks = []
                for img_file in files:
                    if img_file.lower().endswith(('.png', '.jpg', '.jpeg', '.webp')):
                        img_path = os.path.join(root, img_file)
                        tasks.append(upload_helper(img_path))
                
                if tasks:
                    results = await asyncio.gather(*tasks, return_exceptions=True)
                    new_images = []
                    for res in results:
                        if isinstance(res, Exception):
                            errors.append(f"Failed image in {folder_name}: {res}")
                        elif res:
                            new_images.append(res)

                    if new_images:
                        await db.products.update_one(
                            {"id": matched_product['id']},
                            {"$addToSet": {"images": {"$each": new_images}}}
                        )
                        matched_product['images'] = new_images
                        updated_count += 1
        
        # WhatsApp Notification
        try:
            interakt_service.send_admin_alert(
                f"🔄 Local Sync Complete!\nPath: {folder_path}\nUpdated: {updated_count}\nErrors: {len(errors)}"
            )
        except Exception as e:
            logging.error(f"Failed to send Interakt notification: {e}")

    except Exception as e:
        logging.error(f"Local Sync Error: {e}")

@api_router.post("/products/sync-local-images")
async def sync_local_images(req: SyncFolderRequest, background_tasks: BackgroundTasks, current_user: User = Depends(get_admin_user)):
    # Robust Cleaning
    raw_path = req.folder_path
    # 1. Strip whitespace
    s1 = raw_path.strip()
    # 2. Strip surrounding quotes (both types)
    s2 = s1.strip('"').strip("'")
    # 3. Strip whitespace again (in case quotes had spaces inside)
    clean_path = s2.strip()
    
    # 4. Normalize slashes for Windows
    clean_path = os.path.normpath(clean_path)
    
    logging.info(f"📂 Sync Request | Raw: '{raw_path}' | Final: '{clean_path}'")
    
    if not os.path.exists(clean_path):
        logging.error(f"❌ Path check failed for: {repr(clean_path)}")
        
        # Debug: List parent directory to see what IS there
        parent = os.path.dirname(clean_path)
        base = os.path.basename(clean_path)
        suggestions = []
        msg_extra = ""
        
        if os.path.exists(parent):
            try:
                available = os.listdir(parent)
                # Find close matches
                from difflib import get_close_matches
                matches = get_close_matches(base, available, n=3, cutoff=0.6)
                if matches:
                    suggestions = matches
                    msg_extra = f"\nDid you mean: {', '.join(matches)}?"
                else:
                    msg_extra = f"\nParent '{os.path.basename(parent)}' contents: {available[:5]}..."
            except: pass
        
        raise HTTPException(
            status_code=400, 
            detail=f"Path not found on server:\n'{clean_path}'\n(Raw: {len(raw_path)} chars){msg_extra}"
        )
    
    background_tasks.add_task(background_sync_local_folder, clean_path)
    return {"message": f"Sync started for {clean_path}. Check WhatsApp for completion."}

# Cart Routes
def get_moq_for_product(product: dict) -> int:
    # 1. Honor product-specific MOQ if it's explicitly set in the database (default is 1)
    p_moq = product.get('moq')
    if p_moq is not None:
        try:
            val = int(p_moq)
            if val > 1:
                return val
        except (ValueError, TypeError):
            pass

    # 2. Fallback to category-based defaults
    category = (product.get('category') or '').lower()
    sub_category = (product.get('sub_category') or '').lower()
    
    if 'laptop' in category or 'laptop' in sub_category:
        return 45
    if 'luggage' in category or 'luggage' in sub_category:
        return 1
    return 60

@api_router.get("/cart", response_model=Cart)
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
        product = await db.products.find_one({"id": item['product_id']}, {"name": 1, "images": 1})
        if product:
            item['product_name'] = product.get('name', 'Unknown Product')
            imgs = product.get('images', [])
            item['product_image'] = imgs[0] if imgs else None
    
    if isinstance(cart['updated_at'], str):
        cart['updated_at'] = datetime.fromisoformat(cart['updated_at'])
    
    return Cart(**cart)

@api_router.post("/cart/add")
async def add_to_cart(item: CartItem, current_user: User = Depends(get_current_user)):
    cart = await db.carts.find_one({"user_id": current_user.id}, {"_id": 0})

    # Validate against real stock and MOQ
    product = await db.products.find_one({"id": item.product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    
    moq = get_moq_for_product(product)
    if item.quantity < moq:
        logging.warning(f"⚠️ Cart Add Blocked: Product {item.product_id} requires MOQ {moq}, but user requested {item.quantity}")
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

@api_router.post("/cart/update")
async def update_cart_item(item: CartItem, current_user: User = Depends(get_current_user)):
    logging.info(f"🛒 Update Cart Request: User={current_user.id}, Item={item.model_dump()}")
    cart = await db.carts.find_one({"user_id": current_user.id}, {"_id": 0})
    if not cart:
        logging.warning(f"❌ Cart not found for user {current_user.id}")
        raise HTTPException(status_code=404, detail="Cart not found")

    product = await db.products.find_one({"id": item.product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    moq = get_moq_for_product(product)
    if item.quantity < moq:
         logging.warning(f"⚠️ Cart Update Blocked: Product {item.product_id} requires MOQ {moq}, but user requested {item.quantity}")
         raise HTTPException(status_code=400, detail=f"Minimum order quantity for this item is {moq} units")

    items = cart.get('items', [])
    found = False
    for i, existing_item in enumerate(items):
        if existing_item['product_id'] == item.product_id and existing_item['color'] == item.color:
            qty = item.quantity
            if qty > product.get('stock', 0):
                qty = product.get('stock', 0)
            items[i]['quantity'] = qty # SET instead of ADD
            found = True
            break

    if not found:
        # If not found, add it (fallback)
        items.append(item.model_dump())

    logging.info(f"💾 Saving Cart Items: Count={len(items)}")

    await db.carts.update_one(
        {"user_id": current_user.id},
        {"$set": {"items": items, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    return {"message": "Cart updated"}

@api_router.post("/cart/remove")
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

@api_router.post("/cart/clear")
async def clear_cart(current_user: User = Depends(get_current_user)):
    await db.carts.update_one(
        {"user_id": current_user.id},
        {"$set": {"items": [], "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    return {"message": "Cart cleared"}

@api_router.post("/orders", response_model=Order)
async def create_order(
    order_data: OrderCreate, 
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user)
):
    # 1. Verification Phase: Check all stock levels and MOQ first
    for item in order_data.items:
        product = await db.products.find_one({"id": item.product_id})
        if not product:
            raise HTTPException(status_code=404, detail=f"Product {item.product_id} not found")

        # MOQ Check
        moq = get_moq_for_product(product)
        if item.quantity < moq:
             logging.warning(f"⚠️ Checkout Blocked: Product {product.get('id')} requires MOQ {moq}, but user requested {item.quantity}")
             raise HTTPException(status_code=400, detail=f"Minimum order for {product.get('name')} is {moq} units")

        if product.get('stock', 0) < item.quantity:
            raise HTTPException(
                status_code=400, 
                detail=f"Insufficient stock for {product.get('name', 'Product')}. Available: {product.get('stock')}, Requested: {item.quantity}"
            )

    # 2. Execution Phase
    order_count = await db.orders.count_documents({}) + 1
    # Calculate Financial Year (FY)
    now = datetime.now(timezone.utc)
    # FY starts in April. If month is 1-3, year is (current-1 to current). Else (current to current+1)
    if now.month <= 3:
        fy = f"{str(now.year-1)[-2:]}-{str(now.year)[-2:]}"
    else:
        fy = f"{str(now.year)[-2:]}-{str(now.year+1)[-2:]}"
        
    order_number = f"HS/{order_count:06d}/{fy}"
    total_amount = round(order_data.total_amount)

    final_items = []

    for item in order_data.items:
        # Fetch fresh product data again to be sure
        product = await db.products.find_one({"id": item.product_id})

        # Handle NO COLORS (Simple Product)
        if not product or not product.get('colors'):
            result = await db.products.update_one(
                {"id": item.product_id, "stock": {"$gte": item.quantity}},
                {"$inc": {"stock": -item.quantity}}
            )

            if result.modified_count == 0:
                raise HTTPException(status_code=400, detail=f"Failed to secure stock for {product.get('name')}. Please try again.")

            item_dump = item.model_dump()
            # If color was generic 'Standard', ensure it's recorded
            if not item_dump.get('color'): item_dump['color'] = 'Standard'
            final_items.append(item_dump)
            continue

        # Handle COLORS (Balanced Assortment Logic)
        colors = product.get('colors', [])
        n_colors = len(colors)
        if n_colors == 0: # Should not happen if check passed
            continue

        base_qty = item.quantity // n_colors
        remainder = item.quantity % n_colors

        for idx, col in enumerate(colors):
            qty_to_take = base_qty + (1 if idx < remainder else 0)
            if qty_to_take == 0: continue

            # Atomic Update with Condition
            try:
                result = await db.products.update_one(
                    {"id": item.product_id, "stock": {"$gte": qty_to_take}},
                    {
                        "$inc": {
                            "stock": -qty_to_take,
                            "colors.$[elem].stock": -qty_to_take
                        }
                    },
                    array_filters=[{"elem.name": col['name']}]
                )

                if result.modified_count == 0:
                    # Critical failure - stock changed mid-process
                    logging.error(f"Race condition hit for {product.get('name')} color {col['name']}")
                    raise HTTPException(status_code=400, detail=f"Stock updated while processing. Please retry order.")

                final_items.append({
                    "product_id": item.product_id,
                    "quantity": qty_to_take,
                    "color": col['name'],
                    "price": item.price
                })

            except Exception as e:
                logging.error(f"Stock update failed: {e}")
                raise HTTPException(status_code=500, detail="Order processing failed due to system error.")

    # 3. Finalize Order
    target_user = current_user
    if order_data.user_id and current_user.role in ["admin", "sales"]:
        # Proxy user logic
        proxy_user = await db.users.find_one({"id": order_data.user_id})
        if proxy_user:
            target_user_dict = proxy_user
            # Create a temporary User object for the order
            target_user = User(**target_user_dict)
        else:
            logging.warning(f"Proxy user {order_data.user_id} not found, falling back to current user")

    order = Order(
        order_number=order_number,
        user_id=target_user.id,
        user_email=target_user.email,
        user_name=target_user.name,
        total_amount=total_amount,
        shipping_address=order_data.shipping_address,
        items=final_items,
        is_punched=False,
        created_at=datetime.now(timezone.utc)
    )

    doc = order.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    await db.orders.insert_one(doc)

    # Clear cart
    await db.carts.update_one(
        {"user_id": current_user.id},
        {"$set": {"items": [], "updated_at": datetime.now(timezone.utc).isoformat()}}
    )

    # 1. Email notification
    salesperson_email = None
    salesperson_phone = None

    # Look up assigned salesperson via salesperson_id on the distributor record
    dist_record = await db.users.find_one({"id": target_user.id})
    sp_id = dist_record.get('salesperson_id') if dist_record else None
    if sp_id:
        sp = await db.users.find_one({"id": sp_id, "role": "sales"})
        if sp:
            salesperson_email = sp.get('email')
            salesperson_phone = sp.get('phone')

    admin_email = os.environ.get('ADMIN_EMAIL') or os.environ.get('SENDGRID_TO_EMAIL')
    # Primary: assigned salesperson; always CC admin so nothing is missed
    primary_notif_email = salesperson_email or admin_email
    cc_email = admin_email if salesperson_email and salesperson_email != admin_email else None
    background_tasks.add_task(send_order_email, order, primary_notif_email, cc_email)

    # Gather data needed for WhatsApp notification
    dist_phone = order_data.shipping_address.get('phone')
    if not dist_phone:
        dist_user = await db.users.find_one({"id": current_user.id})
        if dist_user: dist_phone = dist_user.get('phone')

    try:
        item_list = "\n".join([f"• {item.product_name} (Qty: {item.quantity})" for item in order_data.items])
        total_qty = sum([item.quantity for item in order_data.items])
    except:
        item_list = "• Priority Bags Order"
        total_qty = "Multiple"

    try:
        product_names = ", ".join([item.product_name for item in order_data.items])
    except:
        product_names = "Priority Bags Order"

    wa_data = {
        'order_number': order_number,
        'amount': total_amount,
        'user_name': current_user.name,
        'user_phone': dist_phone,
        'item_list': item_list,
        'product_names': product_names,
        'total_qty': total_qty,
        'salesperson_phone': salesperson_phone
    }
    # Single background task: generate PDF → upload → send confirmation with PDF attached
    background_tasks.add_task(send_order_whatsapp_with_pdf, order, wa_data)

    return order

@api_router.get("/orders", response_model=List[Order])
async def get_orders(
    current_user: User = Depends(get_current_user),
    status: Optional[str] = None,
    search: Optional[str] = None,
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
    page: int = 1,
    limit: int = 500
):
    query = {}
    if current_user.role == "distributor":
        query['user_id'] = current_user.id
    elif current_user.role == "sales":
        my_distributors = await db.users.find(
            {"role": "distributor", "salesperson_id": current_user.id},
            {"_id": 0, "id": 1}
        ).to_list(1000)
        dist_ids = [d["id"] for d in my_distributors]
        query['user_id'] = {"$in": dist_ids}

    if status and status != 'all':
        query['status'] = status

    if from_date or to_date:
        query['created_at'] = {}
        if from_date:
            query['created_at']['$gte'] = from_date
        if to_date:
            query['created_at']['$lte'] = f"{to_date}T23:59:59.999999"

    if search:
        import re as _re
        if len(search) > 100:
            raise HTTPException(status_code=400, detail="Search query too long")
        safe_search = _re.escape(search)
        query["$or"] = [
            {"order_number": {"$regex": safe_search, "$options": "i"}},
            {"user_name": {"$regex": safe_search, "$options": "i"}},
            {"user_email": {"$regex": safe_search, "$options": "i"}},
            {"lr_no": {"$regex": safe_search, "$options": "i"}}
        ]

    skip = (page - 1) * limit
    orders = await db.orders.find(query, {"_id": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    for order in orders:
        if 'created_at' in order and order['created_at'] is not None:
            if isinstance(order['created_at'], str):
                try:
                    order['created_at'] = datetime.fromisoformat(order['created_at'].replace('Z', '+00:00'))
                except Exception:
                    pass
        if 'shipped_at' in order and order['shipped_at'] is not None:
            if isinstance(order['shipped_at'], str):
                try:
                    order['shipped_at'] = datetime.fromisoformat(order['shipped_at'].replace('Z', '+00:00'))
                except Exception:
                    pass
        if not order.get('shipping_address') or not isinstance(order.get('shipping_address'), dict):
            order['shipping_address'] = {}
        if not order.get('items') or not isinstance(order.get('items'), list):
            order['items'] = []
        else:
            for itm in order['items']:
                if isinstance(itm, dict):
                    if not itm.get('color'):
                        itm['color'] = 'Standard'
                    if not itm.get('quantity'):
                        itm['quantity'] = 1
                    if itm.get('price') is None:
                        itm['price'] = 0.0
    return orders

@api_router.get("/orders/{order_id}", response_model=Order)
async def get_order(order_id: str, current_user: User = Depends(get_current_user)):
    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if current_user.role == "distributor" and order['user_id'] != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    if 'created_at' in order and order['created_at'] is not None:
        if isinstance(order['created_at'], str):
            try:
                order['created_at'] = datetime.fromisoformat(order['created_at'].replace('Z', '+00:00'))
            except Exception:
                pass
    if 'shipped_at' in order and order['shipped_at'] is not None:
        if isinstance(order['shipped_at'], str):
            try:
                order['shipped_at'] = datetime.fromisoformat(order['shipped_at'].replace('Z', '+00:00'))
            except Exception:
                pass
    if not order.get('shipping_address') or not isinstance(order.get('shipping_address'), dict):
        order['shipping_address'] = {}
    return Order(**order)

@api_router.put("/orders/{order_id}/status")
async def update_order_status(
    order_id: str,
    background_tasks: BackgroundTasks,
    status: Optional[str] = None,
    total_amount: Optional[float] = None,
    current_user: User = Depends(get_ops_user)
):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # Warehouse: can only ship confirmed orders
    WAREHOUSE_ALLOWED_STATUSES = {"shipped"}
    if current_user.role == "warehouse":
        if status and status not in WAREHOUSE_ALLOWED_STATUSES:
            raise HTTPException(status_code=403, detail=f"Warehouse can only set status to: {', '.join(WAREHOUSE_ALLOWED_STATUSES)}")
        if total_amount is not None:
            raise HTTPException(status_code=403, detail="Warehouse cannot modify order amount")
        if order.get('status') != 'confirmed':
            raise HTTPException(status_code=403, detail="Warehouse can only ship confirmed orders")

    # Sales: can only confirm processing orders
    SALES_ALLOWED_STATUSES = {"confirmed"}
    if current_user.role == "sales":
        if status and status not in SALES_ALLOWED_STATUSES:
            raise HTTPException(status_code=403, detail="Sales can only confirm orders")
        if total_amount is not None:
            raise HTTPException(status_code=403, detail="Sales cannot modify order amount")
        if order.get('status') != 'processing':
            raise HTTPException(status_code=403, detail="Sales can only confirm processing orders")

    old_status = order.get('status')
    update_data = {}
    if status:
        if status == "confirmed":
            pending_approval = await db.price_approvals.find_one({"order_id": order_id, "status": "processing"})
            if pending_approval:
                raise HTTPException(status_code=400, detail="Order cannot be confirmed while a price approval is pending.")
        update_data['status'] = status
    if total_amount is not None:
        update_data['total_amount'] = round(total_amount)

    if not update_data:
        return {"message": "No changes requested"}

    # AUTO-PUNCH: confirmed = entering ERP pipeline, shipped = definitely in ERP
    # Both statuses remove the order from transit deduction automatically.
    if status in ('confirmed', 'shipped'):
        update_data['is_punched'] = True

    await db.orders.update_one({"id": order_id}, {"$set": update_data})

    # If cancelled, restore stock
    if status == 'cancelled' and old_status != 'cancelled':
        for item in order.get('items', []):
            await db.products.update_one(
                {"id": item['product_id']},
                {
                    "$inc": {
                        "stock": item['quantity'],
                        "colors.$[elem].stock": item['quantity']
                    }
                },
                array_filters=[{"elem.name": item['color']}]
            )

    # Send status update notifications to distributor (non-blocking)
    if status and status != old_status:
        background_tasks.add_task(send_status_update_email, order, status)

        distributor = await db.users.find_one({"id": order['user_id']})
        dist_phone = (distributor.get('phone') if distributor else None) \
                     or order.get('shipping_address', {}).get('phone')
        order_number = order['order_number']

        def try_send_status_wa():
            try:
                if not dist_phone:
                    logging.warning(f"⚠️ No phone found for distributor on Order #{order_number} — WhatsApp status skipped")
                    return
                send_interakt_notification('status_update', {
                    'user_phone': dist_phone,
                    'order_number': order_number,
                    'status': status
                })
                logging.info(f"📲 Interakt status update sent for Order #{order_number}")
            except Exception as e:
                logging.error(f"❌ Failed to send WhatsApp status notification: {e}")

        background_tasks.add_task(try_send_status_wa)

        if status == 'confirmed':
            def try_send_warehouse_wa():
                try:
                    items = order.get('items', [])
                    item_summary = ', '.join(
                        f"{i.get('product_name', 'Item')} ×{i.get('quantity', 0)}"
                        for i in items[:3]
                    )
                    if len(items) > 3:
                        item_summary += f" +{len(items) - 3} more"
                    interakt_service.send_warehouse_alert(
                        order_number=order_number,
                        distributor_name=order.get('user_name', 'Distributor'),
                        item_summary=item_summary,
                        total_amount=f"{round(order.get('total_amount', 0)):,}"
                    )
                    logging.info(f"📦 Warehouse WhatsApp alert sent for Order #{order_number}")
                except Exception as e:
                    logging.error(f"❌ Failed to send warehouse WhatsApp alert: {e}")

            background_tasks.add_task(try_send_warehouse_wa)

    return {"message": f"Order updated successfully. Status: {status or old_status}"}


@api_router.post("/orders/{order_id}/ship")
async def ship_order_with_lr(
    order_id: str,
    background_tasks: BackgroundTasks,
    lr_no: str = Form(...),
    notes: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    current_user: User = Depends(get_ops_user)
):
    if current_user.role not in ["warehouse", "admin", "super_admin"]:
        raise HTTPException(status_code=403, detail="Only warehouse can ship orders")

    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if current_user.role == "warehouse" and order.get("status") != "confirmed":
        raise HTTPException(status_code=403, detail="Warehouse can only ship confirmed orders")

    lr_document_url = None
    if file and file.filename:
        content = await file.read()
        if os.environ.get('CLOUDINARY_API_KEY'):
            try:
                loop = asyncio.get_event_loop()
                def _upload_lr():
                    return cloudinary.uploader.upload(
                        content,
                        folder="priority_bags_lr",
                        resource_type="auto"
                    )
                result = await loop.run_in_executor(None, _upload_lr)
                lr_document_url = result.get("secure_url")
            except Exception as e:
                logging.error(f"LR upload to Cloudinary failed: {e}")

        if not lr_document_url:
            ext = os.path.splitext(file.filename)[1] or ".pdf"
            fname = f"{uuid.uuid4()}{ext}"
            fpath = UPLOAD_DIR / fname
            with open(fpath, "wb") as fw:
                fw.write(content)
            lr_document_url = f"/uploads/{fname}"

    update_data = {
        "status": "shipped",
        "lr_no": lr_no,
        "shipped_at": datetime.now(timezone.utc),
    }
    if notes:
        update_data["warehouse_notes"] = notes
    if lr_document_url:
        update_data["lr_document_url"] = lr_document_url

    old_status = order.get("status")
    await db.orders.update_one({"id": order_id}, {"$set": update_data})

    if old_status != "shipped":
        background_tasks.add_task(send_status_update_email, order, "shipped")
        distributor = await db.users.find_one({"id": order["user_id"]})
        dist_phone = (distributor.get("phone") if distributor else None) \
                     or order.get("shipping_address", {}).get("phone")
        order_number = order["order_number"]

        async def try_send_ship_notif():
            try:
                # 1. WhatsApp to distributor
                logging.info(f"🚚 Starting WhatsApp shipment alerts for Order #{order_number}")
                if dist_phone:
                    interakt_service.send_shipment_with_lr(dist_phone, order_number, lr_no, "distributor")

                # 2. Notify assigned salesperson via salesperson_id
                sp_id = distributor.get("salesperson_id") if distributor else None
                sr = await db.users.find_one({"id": sp_id, "role": "sales"}) if sp_id else None
                if sr:
                    if sr.get("phone"):
                        interakt_service.send_shipment_with_lr(sr["phone"], order_number, lr_no, "sales")
                    if sr.get("email"):
                        background_tasks.add_task(send_shipment_email_with_lr, order, lr_no, sr["email"])
                else:
                    logging.warning(f"⚠️ No assigned salesperson for Order #{order_number} — skipping sales alerts")

                # 3. Email to distributor with LR
                if order.get("user_email"):
                    background_tasks.add_task(send_shipment_email_with_lr, order, lr_no, order["user_email"])

            except Exception as e:
                logging.error(f"❌ Shipment notifications failed: {e}", exc_info=True)

        background_tasks.add_task(try_send_ship_notif)

    return {"message": "Order shipped", "lr_no": lr_no, "lr_document_url": lr_document_url}


@api_router.put("/orders/{order_id}/notes")
async def update_order_notes(
    order_id: str,
    notes: str = Body(..., embed=True),
    current_user: User = Depends(get_ops_user)
):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    await db.orders.update_one({"id": order_id}, {"$set": {"warehouse_notes": notes}})
    return {"message": "Notes updated"}


@api_router.put("/orders/{order_id}/items/quantity")
async def update_order_item_qty(
    order_id: str,
    product_id: str = Body(...),
    color: Optional[str] = Body(None),
    quantity: Optional[int] = Body(None),
    color_breakdown: Optional[dict] = Body(None),
    remark: Optional[str] = Body(None),
    background_tasks: BackgroundTasks = BackgroundTasks(),
    current_user: User = Depends(get_ops_user)
):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if current_user.role == "warehouse" and order.get("status") not in ["confirmed", "processing"]:
        raise HTTPException(status_code=403, detail="Warehouse can only edit confirmed or new processing orders")

    items = order.get('items', [])
    if not items:
        raise HTTPException(status_code=404, detail="No items found in this order")

    # Find all items matching this product_id
    matching_items = [i for i in items if i.get('product_id') == product_id]
    if not matching_items:
        matching_items = [i for i in items if i.get('product_name') == product_id]

    if not matching_items:
        raise HTTPException(status_code=404, detail=f"Product {product_id} not found in this order")

    updated = False
    old_qty = 0
    new_qty = 0
    diff = 0
    color_diffs = {}

    # Case A: Detailed color breakdown provided
    if color_breakdown and isinstance(color_breakdown, dict):
        old_qty = sum(i.get('quantity', 0) for i in matching_items)
        for col_name, target_qty in color_breakdown.items():
            t_qty = max(0, int(target_qty))
            m_item = next((i for i in matching_items if (i.get('color') or '').strip().lower() == str(col_name).strip().lower()), None)
            if m_item:
                old_c = m_item.get('quantity', 0)
                c_diff = t_qty - old_c
                m_item['quantity'] = t_qty
                color_diffs[m_item.get('color') or col_name] = c_diff
            else:
                new_item = {
                    "product_id": product_id,
                    "color": col_name,
                    "quantity": t_qty,
                    "price": matching_items[0].get('price', 0),
                    "product_name": matching_items[0].get('product_name')
                }
                items.append(new_item)
                matching_items.append(new_item)
                color_diffs[col_name] = t_qty
        new_qty = sum(i.get('quantity', 0) for i in matching_items)
        diff = new_qty - old_qty
        updated = True

    # Case B: Specific single color provided
    elif color and color.strip().lower() not in ["all", "total", "standard", ""]:
        for item in matching_items:
            item_color = (item.get('color') or '').strip().lower()
            if item_color == color.strip().lower():
                old_qty = item.get('quantity', 0)
                target_q = max(0, int(quantity if quantity is not None else old_qty))
                diff = target_q - old_qty
                item['quantity'] = target_q
                color_diffs[item.get('color') or color] = diff
                new_qty = target_q
                updated = True
                break

    # Case C: Product-level total quantity edit
    if not updated:
        old_qty = sum(i.get('quantity', 0) for i in matching_items)
        target_q = max(0, int(quantity if quantity is not None else old_qty))
        new_qty = target_q
        diff = target_q - old_qty
        n_items = len(matching_items)

        if n_items == 1:
            matching_items[0]['quantity'] = target_q
            c_name = matching_items[0].get('color')
            color_diffs[c_name] = diff
        else:
            base_q = target_q // n_items
            rem_q = target_q % n_items
            for idx, m_item in enumerate(matching_items):
                new_c_qty = base_q + (1 if idx < rem_q else 0)
                c_diff = new_c_qty - m_item.get('quantity', 0)
                m_item['quantity'] = new_c_qty
                c_name = m_item.get('color')
                color_diffs[c_name] = c_diff

        updated = True

    new_total = sum(i.get('price', 0) * i.get('quantity', 0) for i in items)
    update_payload: dict = {"items": items, "total_amount": round(new_total)}

    remark_text = remark or f"Quantity adjusted from {old_qty} to {new_qty}"
    remark_entry = {
        "text": remark_text,
        "by": current_user.name,
        "at": datetime.now(timezone.utc).isoformat(),
        "product_id": product_id,
        "color": color or "Total",
        "old_qty": old_qty,
        "new_qty": new_qty,
    }
    update_payload["$push"] = {"item_edit_remarks": remark_entry}  # type: ignore


    set_payload = {k: v for k, v in update_payload.items() if k != "$push"}
    push_payload = update_payload.get("$push")

    mongo_update: dict = {"$set": set_payload}
    if push_payload:
        mongo_update["$push"] = push_payload  # type: ignore

    await db.orders.update_one({"id": order_id}, mongo_update)

    # Adjust live stock in products collection safely
    if order.get('status') not in ['cancelled', 'delivered']:
        try:
            if diff != 0:
                await db.products.update_one(
                    {"id": product_id},
                    {"$inc": {"stock": -diff}}
                )
            for c_name, c_diff in color_diffs.items():
                if c_name and c_diff != 0 and c_name.lower() != 'standard':
                    try:
                        await db.products.update_one(
                            {
                                "id": product_id,
                                "colors.name": {"$regex": f"^{re.escape(c_name)}$", "$options": "i"}
                            },
                            {"$inc": {"colors.$.stock": -c_diff}}
                        )
                    except Exception as col_err:
                        logging.warning(f"Could not update color stock for {product_id} color {c_name}: {col_err}")
        except Exception as stock_err:
            logging.error(f"Stock adjustment error during quantity edit: {stock_err}")

    # WhatsApp Notifications (non-blocking)
    if remark:
        async def try_send_remarks():
            try:
                user = await db.users.find_one({"id": order.get("user_id")})
                if user and user.get("phone"):
                    interakt_service.send_order_edit_remark(
                        phone=user["phone"],
                        order_number=order.get("order_number", order_id),
                        remark=remark,
                        editor_role=current_user.role
                    )
                if user and user.get("email"):
                    background_tasks.add_task(send_order_edit_email, order, remark, current_user.role, user["email"])
            except Exception as e:
                logging.error(f"Failed to send remark notifications: {e}")

        background_tasks.add_task(try_send_remarks)

    return {"message": "Quantity updated successfully", "new_total": new_total}


@api_router.post("/orders/{order_id}/invoice/upload")
async def upload_and_parse_invoice(
    order_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_ops_user)
):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    content = await file.read()
    if not content or len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    file_url = None
    if os.environ.get('CLOUDINARY_API_KEY'):
        try:
            loop = asyncio.get_event_loop()
            def _upload():
                return cloudinary.uploader.upload(
                    content,
                    folder="priority_bags_invoices",
                    resource_type="auto"
                )
            result = await loop.run_in_executor(None, _upload)
            file_url = result.get("secure_url")
        except Exception as e:
            logging.error(f"Invoice upload to Cloudinary failed: {e}")

    if not file_url:
        invoices_dir = UPLOAD_DIR / "invoices"
        invoices_dir.mkdir(exist_ok=True)
        ext = os.path.splitext(file.filename or "")[1] or ".pdf"
        clean_name = re.sub(r'[^a-zA-Z0-9_\-\.]', '_', file.filename or "invoice")
        fname = f"{order_id}_{uuid.uuid4().hex[:6]}_{clean_name}"
        fpath = invoices_dir / fname
        with open(fpath, "wb") as fw:
            fw.write(content)
        file_url = f"/uploads/invoices/{fname}"

    try:
        parsed_data = parse_invoice_file(content, file.filename or "invoice.pdf")
    except Exception as parse_err:
        logging.error(f"Invoice parsing failed: {parse_err}")
        raise HTTPException(status_code=422, detail=f"Failed to parse invoice: {str(parse_err)}")

    db_products = await db.products.find({}, {"_id": 0, "id": 1, "name": 1, "price": 1, "colors": 1}).to_list(1000)

    order_items = order.get("items", []) or []
    prod_name_map = {p["id"]: p.get("name") for p in db_products}
    for item in order_items:
        if not item.get("product_name") and item.get("product_id"):
            item["product_name"] = prod_name_map.get(item["product_id"], "Product")

    comparison = match_invoice_items(parsed_data["items"], order_items, db_products)

    order_total_qty = sum(int(i.get("quantity", 0)) for i in order_items)
    invoice_total_qty = parsed_data["metadata"].get("total_units") or sum(int(i.get("quantity", 0)) for i in parsed_data["items"])

    return {
        "file_url": file_url,
        "file_name": file.filename,
        "metadata": parsed_data["metadata"],
        "comparison": comparison,
        "summary": {
            "order_total_qty": order_total_qty,
            "invoice_total_qty": invoice_total_qty,
            "qty_diff": invoice_total_qty - order_total_qty,
            "order_total_amount": round(order.get("total_amount", 0)),
            "invoice_grand_total": round(parsed_data["metadata"].get("grand_total", 0)),
            "total_items_in_order": len(order_items),
            "total_items_in_invoice": len(parsed_data["items"])
        }
    }


@api_router.post("/orders/{order_id}/invoice/apply-sync")
async def apply_invoice_sync(
    order_id: str,
    payload: InvoiceSyncRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_ops_user)
):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    old_items = order.get("items", []) or []
    
    old_qty_map = {}
    for it in old_items:
        key = (it.get("product_id"), (it.get("color") or "Standard").strip().title())
        old_qty_map[key] = old_qty_map.get(key, 0) + int(it.get("quantity", 0))

    new_items_list = []
    new_qty_map = {}
    total_amount = 0.0

    for it in payload.items:
        qty = int(it.quantity)
        if qty <= 0:
            continue
        p_id = it.product_id or str(uuid.uuid4())
        c_name = (it.color or "Standard").strip().title()
        price = float(it.price or 0.0)
        
        new_items_list.append({
            "product_id": p_id,
            "product_name": it.product_name or "Product",
            "color": c_name,
            "quantity": qty,
            "price": price
        })
        key = (p_id, c_name)
        new_qty_map[key] = new_qty_map.get(key, 0) + qty
        total_amount += qty * price

    all_keys = set(old_qty_map.keys()).union(set(new_qty_map.keys()))
    if order.get("status") not in ["cancelled", "delivered"]:
        for (p_id, c_name) in all_keys:
            if not p_id or p_id.startswith("custom_"):
                continue
            o_q = old_qty_map.get((p_id, c_name), 0)
            n_q = new_qty_map.get((p_id, c_name), 0)
            diff = n_q - o_q
            if diff != 0:
                try:
                    await db.products.update_one(
                        {"id": p_id},
                        {"$inc": {"stock": -diff}}
                    )
                    if c_name and c_name.lower() != "standard":
                        await db.products.update_one(
                            {
                                "id": p_id,
                                "colors.name": {"$regex": f"^{re.escape(c_name)}$", "$options": "i"}
                            },
                            {"$inc": {"colors.$.stock": -diff}}
                        )
                except Exception as stock_err:
                    logging.warning(f"Stock sync warning for {p_id} ({c_name}): {stock_err}")

    now_iso = datetime.now(timezone.utc).isoformat()
    update_fields: dict = {
        "items": new_items_list,
        "total_amount": round(total_amount),
        "invoice_synced_at": now_iso
    }
    if payload.invoice_no:
        update_fields["invoice_no"] = payload.invoice_no
    if payload.invoice_date:
        update_fields["invoice_date"] = payload.invoice_date
    if payload.lr_no:
        update_fields["lr_no"] = payload.lr_no
    if payload.eway_bill_no:
        update_fields["eway_bill_no"] = payload.eway_bill_no
    if payload.challan_no:
        update_fields["challan_no"] = payload.challan_no
    if payload.file_url:
        update_fields["invoice_url"] = payload.file_url

    remark_text = payload.remark or f"Invoice #{payload.invoice_no or ''} synced with {len(new_items_list)} items"
    remark_entry = {
        "text": remark_text,
        "by": current_user.name,
        "at": now_iso,
        "invoice_no": payload.invoice_no,
        "lr_no": payload.lr_no,
        "type": "invoice_sync"
    }

    await db.orders.update_one(
        {"id": order_id},
        {
            "$set": update_fields,
            "$push": {"item_edit_remarks": remark_entry}
        }
    )

    refreshed_order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    return {
        "message": "Invoice quantities and details synced successfully",
        "order": refreshed_order
    }


@api_router.put("/orders/{order_id}/punch")
async def toggle_order_punch(
    order_id: str,
    is_punched: bool = Body(embed=True),
    current_user: User = Depends(get_admin_user)
):
    result = await db.orders.update_one(
        {"id": order_id},
        {"$set": {"is_punched": is_punched}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Order not found")
    return {"message": "Order punch status updated", "is_punched": is_punched}

@api_router.put("/orders/{order_id}/cancel")
async def cancel_order(order_id: str, current_user: User = Depends(get_current_user)):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    
    if current_user.role not in ["admin", "super_admin", "sales"] and order['user_id'] != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    
    if order.get('status') == 'shipped':
        raise HTTPException(status_code=400, detail="Shipped orders cannot be cancelled")
    
    if current_user.role in ["sales", "distributor"] and order.get('status') != 'processing':
        raise HTTPException(status_code=400, detail="Only processing orders can be cancelled")
    
    if order.get('status') == 'cancelled':
        return {"message": "Order already cancelled"}
    
    # Restore stock
    for item in order.get('items', []):
        await db.products.update_one(
            {"id": item['product_id']},
            {
                "$inc": {
                    "stock": item['quantity'],
                    "colors.$[elem].stock": item['quantity']
                }
            },
            array_filters=[{"elem.name": item['color']}]
        )
    
    await db.orders.update_one({"id": order_id}, {"$set": {"status": "cancelled"}})
    return {"message": "Order cancelled successfully"}

@api_router.get("/orders/export")
@api_router.get("/reports/orders/excel")
async def export_orders_excel(
    start: Optional[str] = None,
    end: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    try:
        query = {}
        if current_user.role == "distributor":
            query['user_id'] = current_user.id
        
        # Date Filter Logic
        if start or end:
            date_query = {}
            if start:
                try:
                    start_dt = datetime.fromisoformat(start)
                    date_query["$gte"] = start_dt
                except:
                    # Fallback for simple date strings
                    date_query["$gte"] = start
            if end:
                try:
                    end_dt = datetime.fromisoformat(end)
                    # If it's just a date, make it end of day
                    if len(end) <= 10:
                         end_dt = end_dt.replace(hour=23, minute=59, second=59)
                    date_query["$lte"] = end_dt
                except:
                    date_query["$lte"] = end
            
            if date_query:
                query["created_at"] = date_query

        orders = await db.orders.find(query, {"_id": 0}).sort("created_at", -1).to_list(2000)
        
        # Pre-fetch products for name lookup
        products = await db.products.find({}, {"id": 1, "name": 1}).to_list(10000)
        product_map = {p['id']: p.get('name', 'Unknown') for p in products}
        
        export_data = []
        for order in orders:
            # Aggregation: The user doesn't want Color or Design Group in the Excel.
            # So we aggregate items by Product ID within the order.
            aggregated_items = {}
            for item in order.get('items', []):
                pid = item.get('product_id')
                if not pid: continue
                
                if pid not in aggregated_items:
                    aggregated_items[pid] = {
                        "name": product_map.get(pid, item.get('product_name', 'Unknown Article')),
                        "quantity": 0,
                        "total_amount": 0
                    }
                
                aggregated_items[pid]["quantity"] += item.get('quantity', 0)
                aggregated_items[pid]["total_amount"] += (item.get('price', 0) * item.get('quantity', 0))

            for pid, i_data in aggregated_items.items():
                # Date Formatting Fix
                order_date = order.get('created_at')
                if isinstance(order_date, datetime):
                    date_str = order_date.strftime('%d-%m-%Y')
                elif isinstance(order_date, str):
                    date_str = order_date.split('T')[0]
                else:
                    date_str = str(order_date)

                export_data.append({
                    "Order Number": order.get('order_number'),
                    "Date": date_str,
                    "Distributor Name": order.get('user_name'),
                    "Product Name": i_data["name"],
                    "Qty": i_data["quantity"],
                    "Total Amount": round(i_data["total_amount"]),
                    "Status": order.get('status', 'processing').upper()
                })
                
        if not export_data:
            # Create a blank row if no data
            export_data.append({
                "Order Number": "No data", "Date": "-", "Distributor Name": "-", 
                "Product Name": "-", "Qty": 0, "Total Amount": 0, "Status": "-"
            })

        df = pd.DataFrame(export_data)
        output = io.BytesIO()
        with pd.ExcelWriter(output, engine='openpyxl') as writer:
            df.to_excel(writer, index=False, sheet_name='Orders')
        
        output.seek(0)
        filename = f"Priority_Orders_{datetime.now().strftime('%Y%m%d')}.xlsx"
        
        return StreamingResponse(
            output,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f"attachment; filename={filename}"}
        )
    except Exception as e:
        import traceback
        logging.error(f"Export Error: {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=str(e))

async def send_order_edit_email(order, remark, editor_role, recipient_email):
    """Sends an email when an order is modified (e.g., by Warehouse)."""
    if not resend.api_key:
        return
    
    sender_email = "Rateapproval@prioritybags.com"
    order_number = order.get('order_number')
    distributor_name = order.get('user_name', 'Valued Distributor')

    html_content = f"""
    <html>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #f59e0b; color: #fff; padding: 20px; text-align: center;">
                <h1 style="margin: 0; font-size: 24px;">Order Modification Alert</h1>
            </div>
            <div style="padding: 30px;">
                <p>Hello {distributor_name},</p>
                <p>Please note that items in your order <strong>#{order_number}</strong> have been modified by the <strong>{editor_role} team</strong> due to stock availability.</p>
                
                <div style="background-color: #fffbeb; border: 1px solid #fde68a; padding: 15px; border-radius: 6px; margin: 20px 0;">
                    <p style="margin: 0; font-size: 14px; color: #b45309; font-weight: bold;">Warehouse Remark:</p>
                    <p style="margin: 5px 0 0 0; font-size: 16px; color: #92400e;">{remark}</p>
                </div>

                <p>This change was made to ensure the rest of your shipment is dispatched without delay. If you have any concerns regarding this modification, please contact your sales representative.</p>
                
                <p style="margin-top: 30px;">Best regards,<br><strong>Priority Bags Team</strong></p>
            </div>
        </div>
    </body>
    </html>
    """

    try:
        resend.Emails.send({
            "from": sender_email,
            "to": recipient_email,
            "subject": f"Order Update #{order_number} - Priority Bags",
            "html": html_content
        })
        logging.info(f"✅ Order edit email sent to {recipient_email}")
    except Exception as e:
        logging.error(f"❌ Failed to send order edit email to {recipient_email}: {e}")

async def send_shipment_email_with_lr(order, lr_no, recipient_email):
    """Sends a detailed shipment email including LR number."""
    if not resend.api_key:
        return
    
    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
    order_number = order.get('order_number')
    distributor_name = order.get('user_name', 'Valued Distributor')

    html_content = f"""
    <html>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
            <div style="background-color: #000; color: #fff; padding: 20px; text-align: center;">
                <h1 style="margin: 0; font-size: 24px;">Order Dispatched!</h1>
            </div>
            <div style="padding: 30px;">
                <p>Hello {distributor_name},</p>
                <p>Great news! Your order <strong>#{order_number}</strong> has been dispatched from our warehouse.</p>
                
                <div style="background-color: #f8fafc; border: 1px dashed #cbd5e1; padding: 15px; border-radius: 6px; margin: 20px 0;">
                    <p style="margin: 0; font-size: 14px; color: #64748b;">Tracking Information:</p>
                    <p style="margin: 5px 0 0 0; font-size: 18px; font-weight: bold; color: #0f172a;">LR Number: {lr_no}</p>
                </div>

                <p>If you have any questions, please contact your sales representative.</p>
                
                <p style="margin-top: 30px;">Thank you for your business!<br><strong>Priority Bags Team</strong></p>
            </div>
        </div>
    </body>
    </html>
    """

    try:
        resend.Emails.send({
            "from": sender_email,
            "to": recipient_email,
            "subject": f"Dispatch Alert: Order #{order_number} (LR: {lr_no})",
            "html": html_content
        })
        logging.info(f"✅ Shipment email sent to {recipient_email}")
    except Exception as e:
        logging.error(f"❌ Failed to send shipment email to {recipient_email}: {e}")

async def send_status_update_email(order, new_status):
    logging.info(f"📧 Attempting to send status update email for Order #{order.get('order_number')} via Resend")
    
    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
    
    if not resend.api_key:
        logging.warning("⚠️ Resend not configured (Missing RESEND_API_KEY). Status email not sent.")
        return

    try:
        status_msg = {
            'confirmed': 'Your order has been confirmed and is being processed by our team.',
            'shipped': 'Great news! Your order has been dispatched and is on its way to you.',
            'delivered': 'Your order has been successfully delivered. Thank you for choosing Priority Bags!',
            'cancelled': 'Your order has been cancelled as per request or system update.'
        }.get(new_status, f"Your order status has been updated to: {new_status}")

        html_content = f"""
        <html>
        <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: sans-serif;">
            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc;">
                <tr>
                    <td align="center" style="padding: 40px 0;">
                        <table border="0" cellpadding="0" cellspacing="0" width="600" style="background-color: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden;">
                            <tr>
                                <td align="center" style="background-color: #0f172a; padding: 40px;">
                                    <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 900; text-transform: uppercase;">Order Update</h1>
                                    <p style="color: #94a3b8; margin: 8px 0 0 0; font-weight: 600;">Order #{order.get('order_number')}</p>
                                </td>
                            </tr>
                            <tr>
                                <td style="padding: 40px;">
                                    <h2 style="color: #0f172a;">Hi {order.get('user_name')},</h2>
                                    <p style="color: #475569; font-size: 16px; line-height: 1.6;">{status_msg}</p>
                                    <div style="margin-top: 32px; background-color: #f1f5f9; padding: 24px; border-radius: 8px;">
                                        <p style="margin: 0; color: #64748b; font-size: 12px; font-weight: 700; text-transform: uppercase;">Current Status</p>
                                        <p style="margin: 4px 0 0 0; color: #0f172a; font-size: 20px; font-weight: 800; text-transform: uppercase;">{new_status}</p>
                                    </div>
                                    <p style="color: #64748b; font-size: 14px; margin-top: 32px; font-style: italic;">You can view your history in the dashboard.</p>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
            </table>
        </body>
        </html>
        """

        resend.Emails.send({
            "from": sender_email,
            "to": order.get('user_email'),
            "subject": f"Update for Order #{order.get('order_number')} - Priority Bags",
            "html": html_content
        })
        logging.info(f"   ✅ Status update email sent to {order.get('user_email')} via Resend")
    except Exception as e:
        logging.error(f"   ❌ Resend Error for status update: {e}")

# User Management (Admin only)
@api_router.get("/admin/users", response_model=List[User])
async def get_users_by_role(role: str = "distributor", current_user: User = Depends(get_admin_user)):
    users = await db.users.find({"role": role}, {"_id": 0, "hashed_password": 0}).to_list(1000)
    processed = []
    for u in users:
        if isinstance(u.get('created_at'), str):
            u['created_at'] = datetime.fromisoformat(u['created_at'])
            
        if 'encrypted_password' in u:
            try:
                u['password_text'] = cipher_suite.decrypt(u['encrypted_password'].encode()).decode()
            except Exception:
                u['password_text'] = "***"
                
        processed.append(User(**u))
    return processed

@api_router.get("/distributors", response_model=List[User])
async def get_distributors(current_user: User = Depends(get_admin_user)):
    # Keep this for backward compatibility or refactor to use get_users_by_role
    return await get_users_by_role(role="distributor", current_user=current_user)

@api_router.delete("/admin/users/{user_id}")
async def delete_user(user_id: str, current_user: User = Depends(get_admin_user)):
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    await db.users.delete_one({"id": user_id})
    return {"message": "User deleted successfully"}

@api_router.delete("/distributors/{user_id}")
async def delete_distributor(user_id: str, current_user: User = Depends(get_admin_user)):
    # Backward compatibility
    return await delete_user(user_id, current_user)
@api_router.put("/distributor-update/{user_id}")
async def update_distributor(user_id: str, user_data: dict = Body(...), current_user: User = Depends(get_admin_user)):
    try:
        existing = await db.users.find_one({"id": user_id})
        if not existing:
            raise HTTPException(status_code=404, detail="Distributor not found")

        # Extract data from the dict more carefully
        update_fields = {
            "name": user_data.get("name"),
            "email": user_data.get("email"),
            "phone": user_data.get("phone"),
            "address": user_data.get("address"),
            "city": user_data.get("city"),
            "state": user_data.get("state"),
            "pincode": user_data.get("pincode"),
            "zone": user_data.get("zone"),
            "gst_number": user_data.get("gst_number"),
            "salesperson_id": user_data.get("salesperson_id"),
            "salesperson_name": user_data.get("salesperson_name"),
        }

        # Remove None values so we don't overwrite with null
        update_fields = {k: v for k, v in update_fields.items() if v is not None}

        # Handle password separately
        password = user_data.get('password')
        if password:
            update_fields['hashed_password'] = pwd_context.hash(password)
            update_fields['encrypted_password'] = cipher_suite.encrypt(password.encode()).decode()
            update_fields['is_first_login'] = True

        await db.users.update_one({"id": user_id}, {"$set": update_fields})
        return {"message": "Distributor updated successfully"}
    except Exception as e:
        import logging
        logging.error(f"Update failed for user {user_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Update failed: {str(e)}")


@api_router.post("/distributors/import")
async def import_distributors_excel(file: UploadFile = File(...), current_user: User = Depends(get_admin_user)):
    try:
        content = await file.read()
        df = pd.read_excel(io.BytesIO(content))

        # Flexibly find column names — strips spaces before comparing
        cols = {str(c).strip().upper().replace(' ', ''): c for c in df.columns}
        def get_col(options, default=None):
            for opt in options:
                key = opt.upper().replace(' ', '')
                if key in cols:
                    return cols[key]
            return default

        name_col = get_col(['PARTY', 'PARTYNAME', 'NAME', 'FULLNAME', 'DISTRIBUTORNAME'])
        email_col = get_col(['EMAIL', 'EMAILADDRESS', 'CONTACTEMAIL'])
        pass_col  = get_col(['PASSWORD', 'INITIALPASSWORD', 'LOGINPASSWORD'])
        addr_col  = get_col(['ADDRESS', 'SHIPPINGADDRESS', 'STREET'])
        city_col  = get_col(['LOCATION', 'CITY'])
        state_col = get_col(['STATE'])
        pin_col   = get_col(['PINCODE', 'ZIP', 'POSTALCODE', 'PIN'])
        phone_col = get_col(['WHATSAPPNUMBER', 'WHATSAPP', 'PHONE', 'MOBILE', 'CONTACT'])
        zone_col  = get_col(['ZONE', 'REGION'])
        gst_col   = get_col(['GST', 'GSTNUMBER', 'GSTIN'])
        sp_col    = get_col(['SALESREPRESENTATIVE', 'SALESREPRESENTATIVE', 'SALESPERSON', 'SALESREP', 'REPRESENTATIVE'])

        if not name_col or not email_col:
            raise HTTPException(status_code=400, detail="Excel must have 'Party' and 'Email' columns.")

        # Load all salespersons once for fuzzy matching
        all_sales = await db.users.find({"role": "sales"}, {"_id": 0, "id": 1, "name": 1}).to_list(200)

        def fuzzy_match_sp(query: str):
            """Match a salesperson by partial name, first-word, any-word, initials, or first+last initial."""
            q = query.strip().lower()
            if not q:
                return None
            for strategy in ['exact', 'starts_with', 'first_word', 'any_word', 'initials', 'first_last']:
                for sp in all_sales:
                    n = sp.get('name', '').lower()
                    words = n.split()
                    if not words:
                        continue
                    if strategy == 'exact' and n == q:
                        return sp
                    elif strategy == 'starts_with' and n.startswith(q):
                        return sp
                    elif strategy == 'first_word' and words[0].startswith(q):
                        return sp
                    elif strategy == 'any_word' and any(w.startswith(q) for w in words):
                        return sp
                    elif strategy == 'initials':
                        initials = ''.join(w[0] for w in words)
                        if initials == q:
                            return sp
                    elif strategy == 'first_last' and len(q) >= 2 and len(words) >= 2:
                        # e.g. "tkt" → first char=t matches Tarakant, last char=t matches Tiwari
                        if q[0] == words[0][0] and q[-1] == words[-1][0]:
                            return sp
            return None

        success_count = 0
        errors = []

        pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

        for _, row in df.iterrows():
            email = str(row.get(email_col, '')).strip().lower()
            if not email or '@' not in email:
                continue

            existing = await db.users.find_one({"email": email})
            if existing:
                errors.append(f"Email {email} already exists")
                continue

            name = str(row.get(name_col, 'Distributor')).strip()
            password = str(row.get(pass_col, 'Priority@123')).strip()
            address  = str(row.get(addr_col,  '')).strip() if addr_col  else ''
            city     = str(row.get(city_col,  '')).strip() if city_col  else ''
            state    = str(row.get(state_col, '')).strip() if state_col else ''
            pincode  = str(row.get(pin_col,   '')).strip() if pin_col   else ''
            phone    = str(row.get(phone_col, '')).strip() if phone_col else ''
            zone     = str(row.get(zone_col,  '')).strip() if zone_col  else ''
            gst_number = str(row.get(gst_col, '')).strip() if gst_col  else ''

            # Fuzzy-resolve salesperson
            sp_raw  = str(row.get(sp_col, '')).strip() if sp_col else ''
            sp_match = fuzzy_match_sp(sp_raw)
            sp_id   = sp_match.get('id', '')   if sp_match else ''
            sp_name = sp_match.get('name', sp_raw) if sp_match else sp_raw

            new_user = {
                "id": str(uuid.uuid4()),
                "name": name,
                "email": email,
                "hashed_password": pwd_context.hash(password),
                "encrypted_password": cipher_suite.encrypt(password.encode()).decode(),
                "password_text": password,
                "role": "distributor",
                "address": address,
                "city": city,
                "state": state,
                "pincode": pincode,
                "phone": phone,
                "zone": zone,
                "gst_number": gst_number,
                "salesperson_id": sp_id,
                "salesperson_name": sp_name,
                "is_active": True,
                "is_first_login": True,
                "created_at": datetime.now(timezone.utc).isoformat()
            }

            await db.users.insert_one(new_user)
            success_count += 1

        return {"message": f"Successfully imported {success_count} distributors", "errors": errors}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Import failed: {str(e)}")

# Advanced Analytics Engine
@api_router.get("/admin/advanced-analytics")
async def get_advanced_analytics(
    current_user: User = Depends(get_admin_user),
    start: Optional[str] = None,
    end: Optional[str] = None
):
    now = datetime.now(timezone.utc)
    
    # Range handling
    if start:
        range_start = datetime.fromisoformat(start.replace('Z', '+00:00'))
    else:
        range_start = now - timedelta(days=30)
        
    if end:
        range_end = datetime.fromisoformat(end.replace('Z', '+00:00'))
        if range_end.hour == 0 and range_end.minute == 0:
            range_end = range_end + timedelta(hours=23, minutes=59, seconds=59)
    else:
        range_end = now

    days_diff = (range_end - range_start).days
    if days_diff < 1: days_diff = 1

    # 1. Sales Velocity
    pipeline_daily = [
        {"$addFields": {
            "created_at_date": {"$dateFromString": {"dateString": "$created_at"}}
        }},
        {"$match": {
            "status": {"$in": ["confirmed", "shipped"]},
            "created_at_date": {"$gte": range_start, "$lte": range_end}
        }},
        {"$group": {
            "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at_date"}},
            "sales": {"$sum": "$total_amount"},
            "count": {"$sum": 1}
        }},
        {"$sort": {"_id": 1}}
    ]
    daily_sales_raw = await db.orders.aggregate(pipeline_daily).to_list(100)
    
    # Fill gaps
    daily_sales = []
    for i in range(days_diff + 1):
        d_obj = range_start + timedelta(days=i)
        d = d_obj.strftime("%Y-%m-%d")
        if d_obj > range_end: continue
        match = next((item for item in daily_sales_raw if item["_id"] == d), None)
        daily_sales.append({
            "date": d,
            "sales": math.ceil(match["sales"]) if match else 0,
            "count": match["count"] if match else 0
        })

    # 2. Growth Indicators (Comparing current range vs previous period of same length)
    prev_range_start = range_start - (range_end - range_start)
    
    current_range_pipeline = [
        {"$addFields": {
            "created_at_date": {"$dateFromString": {"dateString": "$created_at"}}
        }},
        {"$match": {
            "status": {"$in": ["confirmed", "shipped"]},
            "created_at_date": {"$gte": range_start, "$lte": range_end}
        }},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}}
    ]
    prev_range_pipeline = [
        {"$addFields": {
            "created_at_date": {"$dateFromString": {"dateString": "$created_at"}}
        }},
        {"$match": {
            "status": {"$in": ["confirmed", "shipped"]},
            "created_at_date": {"$gte": prev_range_start, "$lt": range_start}
        }},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}}
    ]
    
    curr_res = await db.orders.aggregate(current_range_pipeline).to_list(1)
    prev_res = await db.orders.aggregate(prev_range_pipeline).to_list(1)
    
    curr_total = curr_res[0]['total'] if curr_res else 0
    prev_total = prev_res[0]['total'] if prev_res else 0
    
    growth_rate = round(((curr_total - prev_total) / prev_total * 100), 1) if prev_total > 0 else 0

    # 3. Demand Forecasting Heuristic
    pipeline_top_products = [
        {"$addFields": {
            "created_at_date": {"$dateFromString": {"dateString": "$created_at"}}
        }},
        {"$match": {
            "status": {"$in": ["confirmed", "shipped"]},
            "created_at_date": {"$gte": range_start, "$lte": range_end}
        }},
        {"$unwind": "$items"},
        {"$group": {
            "_id": "$items.product_id",
            "units_sold": {"$sum": "$items.quantity"},
            "revenue": {"$sum": {"$multiply": ["$items.quantity", "$items.price"]}}
        }},
        {"$sort": {"units_sold": -1}},
        {"$limit": 10}
    ]
    top_products_stat = await db.orders.aggregate(pipeline_top_products).to_list(10)
    
    forecasts = []
    for p in top_products_stat:
        prod = await db.products.find_one({"id": p["_id"]})
        if prod:
            # Velocity over selected period
            daily_velocity = p["units_sold"] / days_diff
            stock = prod.get("stock", 0)
            days_of_stock_left = stock / daily_velocity if daily_velocity > 0 else 999
            forecasts.append({
                "product_id": p["_id"],
                "name": prod.get("name", "Unknown"),
                "sku": prod.get("sku", "N/A"),
                "current_stock": stock,
                "velocity": round(daily_velocity, 2),
                "forecasted_30d": round(daily_velocity * 30),
                "stock_out_days": round(days_of_stock_left)
            })

    # 4. Distributor Health Scores
    distributors = await db.users.find({"role": "distributor"}).to_list(100)
    health_scores = []
    
    for dist in distributors:
        # volume: total confirmed sales
        volume_pipeline = [
            {"$match": {"user_id": dist["id"], "status": {"$in": ["confirmed", "shipped"]}}},
            {"$group": {"_id": None, "total": {"$sum": "$total_amount"}, "count": {"$sum": 1}}}
        ]
        vol_res = await db.orders.aggregate(volume_pipeline).to_list(1)
        total_vol = vol_res[0]["total"] if vol_res else 0
        order_count = vol_res[0]["count"] if vol_res else 0

        # Get actual last order date
        last_order_res = await db.orders.find_one(
            {"user_id": dist["id"]},
            sort=[("created_at", -1)],
            projection={"created_at": 1}
        )
        last_order_date = last_order_res["created_at"] if last_order_res else None

        vol_score = min(35, (total_vol / 500000) * 35)
        freq_score = min(35, (order_count / 10) * 35)
        const_score = 30 if order_count > 2 else 10

        total_score = round(vol_score + freq_score + const_score)

        health_scores.append({
            "id": dist["id"],
            "name": dist["name"],
            "score": total_score,
            "category": "Elite" if total_score > 75 else "Stable" if total_score > 40 else "At Risk",
            "revenue": total_vol,
            "last_order": last_order_date
        })

    return {
        "sales_velocity": daily_sales,
        "growth_rate": round(growth_rate, 1),
        "demand_forecast": forecasts,
        "distributor_health": sorted(health_scores, key=lambda x: x['score'], reverse=True)
    }

# Stats for dashboard
@api_router.get("/stats")
async def get_stats(current_user: User = Depends(get_current_user)):
    if current_user.role in ["admin", "super_admin"]:
        total_orders = await db.orders.count_documents({})
        total_products = await db.products.count_documents({})
        total_distributors = await db.users.count_documents({"role": "distributor"})
        processing_orders = await db.orders.count_documents({"status": "processing"})
        confirmed_orders = await db.orders.count_documents({"status": "confirmed"})
        shipped_orders = await db.orders.count_documents({"status": "shipped"})
        cancelled_orders = await db.orders.count_documents({"status": "cancelled"})

        # Calculate total revenue (Confirmed, Shipped) using Aggregation
        pipeline = [
            {"$match": {"status": {"$in": ["confirmed", "shipped"]}}},
            {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}}
        ]
        revenue_result = await db.orders.aggregate(pipeline).to_list(1)
        total_revenue = revenue_result[0]['total'] if revenue_result else 0

        return {
            "total_orders": total_orders,
            "total_products": total_products,
            "total_distributors": total_distributors,
            "processing_orders": processing_orders,
            "confirmed_orders": confirmed_orders,
            "shipped_orders": shipped_orders,
            "cancelled_orders": cancelled_orders,
            "total_revenue": total_revenue
        }
    else:
        total_orders = await db.orders.count_documents({"user_id": current_user.id})
        processing_orders = await db.orders.count_documents({"user_id": current_user.id, "status": "processing"})
        confirmed_orders = await db.orders.count_documents({"user_id": current_user.id, "status": "confirmed"})
        shipped_orders = await db.orders.count_documents({"user_id": current_user.id, "status": "shipped"})
        cancelled_orders = await db.orders.count_documents({"user_id": current_user.id, "status": "cancelled"})

        orders = await db.orders.find({"user_id": current_user.id, "status": {"$ne": "cancelled"}}, {"_id": 0, "total_amount": 1, "items": 1}).to_list(10000)
        total_spent = sum(order.get('total_amount', 0) for order in orders)
        total_items = sum(sum(item.get('quantity', 0) for item in order.get('items', [])) for order in orders)

        return {
            "total_orders": total_orders,
            "processing_orders": processing_orders,
            "confirmed_orders": confirmed_orders,
            "shipped_orders": shipped_orders,
            "cancelled_orders": cancelled_orders,
            "total_spent": total_spent,
            "total_items": total_items
        }

# Shared Logic for Stock Processing
async def process_stock_dataframe(df, admin_email=None, dry_run=False, scope=None):
    try:
        # Normalize columns robustly
        def normalize(s):
            return str(s).strip().upper().replace(' ', '').replace('_', '').replace('-', '')
            
        cols = {normalize(c): c for c in df.columns}
        
        def get_col(options):
            for opt in options:
                n_opt = normalize(opt)
                if n_opt in cols: return cols[n_opt]
            return None

        # Identification Columns
        name_col = get_col(['ITEM_NAME', 'ITEM NAME', 'PRODUCT NAME', 'NAME', 'MODEL', 'DESIGN', 'DESIGN GROUP', 'PARTICULARS', 'BILL ITM ALIAS'])
        id_col = get_col(['ID', 'PRODUCT ID', '_ID'])
        group_col = get_col(['NAME_OF_GROUP', 'GROUP', 'DESIGN GROUP'])
        color_col = get_col(['COLORS', 'COLOR', 'COLOUR', 'SHADE', 'VARIANT', 'COLOR_NAME', 'COLOR NAME'])
        
        # Data Columns
        stock_col = get_col(['CLOSING QTY', 'CLOSING_QTY', 'CLOSING Q', 'CLOSING', 'STOCK', 'QTY', 'QUANTITY', 'CURRENT STOCK', 'BALANCE', 'CLOSING BALANCE', 'NET QTY', 'NET QUANTITY'])
        price_col = get_col(['PRICE', 'RATE', 'MRP', 'NEW PRICE', 'UNIT PRICE'])
        
        if not (name_col or id_col):
            raise Exception("Excel must have a 'Product Name' or 'ID' column.")
        
        if not stock_col and not price_col:
            raise Exception("Excel must have a 'Stock' or 'Price' column.")

        # Shared color lookup logic removed (now using global get_color_hex)

        COMMON_COLORS = [
            'PINK', 'TURQUOISE BLUE', 'TURQOISE BLUE', 'RED', 'DARK GREY', 'NAVY BLUE', 'ROYAL BLUE', 
            'YELLOW', 'BLACK', 'DARK GREEN', 'MINT GREEN', 'LIGHT PINK', 'LAVENDER', 
            'BEIGE', 'ARCTIC BLUE', 'SKY BLUE', 'AIRPORT BLUE', 'BLUSH PINK', 
            'NEON ORANGE', 'NEON GREEN', 'LIGHT PARROT GREEN', 'LIGHT GREY', 
            'FUTURE DUSK', 'LIGHT FUTURE DUSK', 'PLUM', 'MAROON', 'BROWN', 
            'MUD BROWN', 'GREY', 'WHITE', 'OLIVE', 'TAN', 'ORANGE', 'PURPLE',
            'CREAM', 'STANDARD', 'BLK', 'DGRN', 'NBL', 'RBL', 'GRY', 'RD', 'PNK', 'LPNK', 'BPNK'
        ]

        async def send_low_stock_email(items, target_email):
            if not items or not target_email: return
            try:
                sender = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
                if not resend.api_key: return

                rows = ""
                for i in items:
                    rows += f"<tr><td style='padding:8px;border:1px solid #ddd;'>{i['name']}</td><td style='padding:8px;border:1px solid #ddd;color:red;font-weight:bold;'>{i['stock']}</td></tr>"

                html = f"""
                <div style="font-family: Arial, sans-serif; padding: 20px;">
                    <h2 style="color: #d9534f;">Low Stock Alert</h2>
                    <p>The following items have dropped below 100 units during the latest update:</p>
                    <table style="border-collapse: collapse; width: 100%; max-width: 600px;">
                        <tr style="background:#f8f9fa;">
                            <th style="padding:10px;border:1px solid #ddd;">Product</th>
                            <th style="padding:10px;border:1px solid #ddd;">Stock</th>
                        </tr>
                        {rows}
                    </table>
                </div>
                """
                resend.Emails.send({
                    "from": sender,
                    "to": target_email,
                    "subject": f"⚠️ Low Stock Alert: {len(items)} Items",
                    "html": html
                })
                logging.info(f"✅ Low stock alert sent to {target_email} via Resend")
            except Exception as e:
                logging.error(f"Failed to send low stock alert (Resend): {e}")

        # 1. Fetch All Products
        all_products = await db.products.find({}, {"_id": 0, "id": 1, "name": 1, "design_group": 1, "colors": 1, "erp_stock": 1}).to_list(length=None)
        products_by_id = {p['id']: p for p in all_products}
        products_by_name = {}
        products_by_group = {} 
        
        for p in all_products:
            # Normalize Name: Upper, Strip, Single Space
            raw_name = str(p.get('name', ''))
            name_key = " ".join(raw_name.strip().upper().split())
            if name_key: products_by_name[name_key] = p
            
            group_key = str(p.get('design_group', '')).strip().upper()
            if group_key:
                if group_key not in products_by_group: products_by_group[group_key] = []
                products_by_group[group_key].append(p)

        bulk_ops = []
        updated_count = 0
        not_found = []
        low_stock_items = []

        # 1.5 Fetch Transit Stock — orders in processing/confirmed are not yet in ERP
        # Shipped orders are always in ERP by the time warehouse dispatches
        transit_orders = await db.orders.find({
            "status": {"$in": ["processing", "confirmed"]},
            "is_punched": {"$ne": True}  # Only deduct orders NOT yet marked as punched/in-ERP
        }).to_list(None)
        
        transit_stock = {} # { product_id: { color_name: total_qty } }
        for o in transit_orders:
            for item in o.get('items', []):
                pid = item.get('product_id')
                if not pid: continue
                color = " ".join(str(item.get('color', 'Standard')).strip().upper().split())
                if pid not in transit_stock: transit_stock[pid] = {}
                transit_stock[pid][color] = transit_stock[pid].get(color, 0) + item.get('quantity', 0)

        # 2. Process Rows & Aggregate Data (To handle multiple rows for same product/color)
        # Structure: { product_id: { 'product': p, 'colors': { color_name: qty }, 'main_stock': qty } }
        aggregated_updates = {}
        last_targets = []
        
        logging.info(f"🚀 Starting Stock Sync processing {len(df)} rows...")

        for idx, row in df.iterrows():
            targets = []
            
            # Robustly check for ID/Name (handle NaN, None, empty strings)
            raw_id = str(row.get(id_col) or '').strip() if id_col else ''
            raw_name = str(row.get(name_col) or '').strip() if name_col else ''
            
            has_id = bool(raw_id)
            has_name = bool(raw_name)
            
            # Forward Fill: Use previous product if current row has NO ID/Name but HAS Stock
            if not has_id and not has_name and last_targets:
                # Check if this looks like a data row (has stock)
                if stock_col and pd.notnull(row.get(stock_col)):
                    logging.info(f"🔄 Forward Fill: Row {idx} (Stock={row.get(stock_col)}) assigned to previous product.")
                    targets = last_targets
            
            # Find Targets (only if we didn't fill forward)
            if not targets:
                if has_id:
                    if raw_id in products_by_id:
                        targets.append((products_by_id[raw_id], None))
                elif has_name:
                    import re
                    # Replace hyphens and underscores with spaces to normalize "Priority-Stellar" -> "Priority Stellar"
                    clean_raw = str(raw_name).replace('-', ' ').replace('_', ' ')
                    val = " ".join(clean_raw.upper().split())
                    
                    # Helper to check if name exists
                    def check_name(n):
                        if n in products_by_name: return products_by_name[n]
                        return None

                    # 1. Exact Match
                    if check_name(val):
                        targets.append((products_by_name[val], None))
                    
                    # 2. Strip Prefixes (e.g. "PRIORITY BAG" -> "BAG")
                    no_prefix_val = val
                    for prefix in ['PRIORITY', 'LEVEL NXT', 'TRAWORLD']:
                        if val.startswith(prefix):
                            no_prefix_val = val.replace(prefix, '', 1).strip()
                            break
                    
                    if not targets and no_prefix_val != val:
                        if check_name(no_prefix_val):
                            targets.append((products_by_name[no_prefix_val], None))
                    
                    # 2.2 Add Prefix (Reverse match: user gives "STELLAR 001", DB has "PRIORITY STELLAR 001")
                    if not targets:
                        for prefix in ['PRIORITY', 'LEVEL NXT', 'TRAWORLD']:
                            if check_name(f"{prefix} {val}"):
                                targets.append((products_by_name[f"{prefix} {val}"], None))
                                break

                    # 2.5 USER REQUEST - Assorted/Numbered mapping (e.g. "FUSE 001" -> "FUSE" or "FUSE ASSORTED")
                    if not targets:
                        # Attempt to strip out category words to find the base name (e.g. "PRIORITY COMMANDO 001 TREKKING BAG" -> "PRIORITY COMMANDO 001")
                        no_category_val = re.sub(r'\b(COLLEGE BAG|LAPTOP BACKPACK|LAPTOP BAG|SCHOOL BAG|DUFFLE BAG|DUFFEL BAG|GYM BAG|BACKPACK|TREKKING BAG|TREKKING|TRAVELLING BAG|SHOPPING BAG|COLLECTION BAG|POUCH BAG|TIFFIN BAG LARGE|TIFFIN BAG|LUNCH BAG LARGE|LUNCH BAG BIG|LUNCH BAG SMALL|LUNCH BAG|SLING BAG|DAYPACK|FOAM FILE BAG|FILE BAG|BAG)\b', '', val).strip()
                        no_category_val = " ".join(no_category_val.split())
                        if no_category_val != val and check_name(no_category_val):
                            targets.append((products_by_name[no_category_val], None))
                            logging.info(f"🧩 Mapped category-stripped variant '{val}' to master '{no_category_val}'")

                        # Numbered variant -> ASSORTED/COMBO ASSORTED routing
                        if not targets:
                            has_combo = bool(re.search(r'\bCOMBO\b', val))
                            num_match = re.match(r'^(.*?)\s*\d{3,}.*$', no_category_val)
                            if num_match:
                                base_guess = num_match.group(1).strip()
                                if has_combo:
                                    for combo_cand in [f"{base_guess} COMBO ASSORTED", f"PRIORITY {base_guess} COMBO ASSORTED"]:
                                        if check_name(combo_cand):
                                            targets.append((products_by_name[combo_cand], None))
                                            logging.info(f"🧩 Mapped COMBO variant '{val}' to '{combo_cand}'")
                                            break
                                if not targets:
                                    for cand in [base_guess, f"{base_guess} ASSORTED", f"PRIORITY {base_guess} ASSORTED"]:
                                        if check_name(cand):
                                            targets.append((products_by_name[cand], None))
                                            logging.info(f"🧩 Mapped numbered variant '{val}' to '{cand}'")
                                            break

                    # 3. Strip Color Suffix (Try on BOTH original and no_prefix versions)
                    if not targets:
                        # Also build variants with DM/material markers stripped
                        # e.g. "MISCHIEF 013 SCHOOL BAG DM LPNK" -> also try without "DM"
                        MATERIAL_MARKERS = ['DM', 'SM', 'FM', 'PM']  # Dual/Single/Full/Premium Material
                        dm_stripped_val = val
                        for marker in MATERIAL_MARKERS:
                            pattern = re.compile(r'\b' + marker + r'\b')
                            if pattern.search(val):
                                dm_stripped_val = pattern.sub('', val).strip()
                                dm_stripped_val = " ".join(dm_stripped_val.split())  # collapse spaces
                                break

                        def advanced_check_name(b):
                            if check_name(b): return products_by_name[b]
                            no_pref = b
                            for prefix in ['PRIORITY', 'LEVEL NXT', 'TRAWORLD']:
                                if b.startswith(prefix):
                                    no_pref = b.replace(prefix, '', 1).strip()
                                    break
                            if no_pref != b and check_name(no_pref): return products_by_name[no_pref]

                            for tb in [b, no_pref]:
                                # Try removing the number token but keeping what follows (e.g., "DRIFT 003 COMBO" -> "DRIFT COMBO")
                                tb_no_num = re.sub(r'\s*\d{3,}\s*', ' ', tb).strip()
                                tb_no_num = " ".join(tb_no_num.split())
                                if tb_no_num != tb:
                                    if check_name(tb_no_num): return products_by_name[tb_no_num]
                                    if check_name(f"{tb_no_num} ASSORTED"): return products_by_name[f"{tb_no_num} ASSORTED"]
                                    if check_name(f"PRIORITY {tb_no_num} ASSORTED"): return products_by_name[f"PRIORITY {tb_no_num} ASSORTED"]

                                # Fallback: truncate at number in case of garbage after the number
                                m = re.match(r'^(.*?)\s*\d{3,}.*$', tb)
                                if m:
                                    bg = m.group(1).strip()
                                    if check_name(bg): return products_by_name[bg]
                                    if check_name(f"{bg} ASSORTED"): return products_by_name[f"{bg} ASSORTED"]
                                    if check_name(f"PRIORITY {bg} ASSORTED"): return products_by_name[f"PRIORITY {bg} ASSORTED"]
                                    # Compact form: "DAY LITE" -> "DAYLITE" for ERP/portal spelling differences
                                    bg_compact = bg.replace(' ', '')
                                    if bg_compact != bg:
                                        if check_name(bg_compact): return products_by_name[bg_compact]
                                        if check_name(f"{bg_compact} ASSORTED"): return products_by_name[f"{bg_compact} ASSORTED"]
                                        if check_name(f"PRIORITY {bg_compact} ASSORTED"): return products_by_name[f"PRIORITY {bg_compact} ASSORTED"]
                            return None

                        # Strip ERP-specific variant/channel keywords not present in portal product names
                        # e.g. "INCREDIBLE 013 COLLEGE BAG REL DGR" -> "INCREDIBLE 013 COLLEGE BAG DGR"
                        # e.g. "POLAR 001 LAPTOP BACKPACK LEVELNXT BLACK" -> "POLAR 001 LAPTOP BACKPACK BLACK"
                        variant_stripped_val = dm_stripped_val
                        for vkw in ['REL', 'GT', 'PLN', 'PRNT', 'VMM', 'READY', 'ECOMM']:
                            variant_stripped_val = re.sub(r'\b' + vkw + r'\b', '', variant_stripped_val)
                        variant_stripped_val = re.sub(r'\bSTYLE BAZAAR\b|\bLEVELNXT\b|\bDM READY\b', '', variant_stripped_val)
                        variant_stripped_val = " ".join(variant_stripped_val.split())

                        candidates = list(dict.fromkeys([val, no_prefix_val, dm_stripped_val, variant_stripped_val, no_category_val]))  # unique, ordered
                        
                        for candidate in candidates:
                            color_found = False
                            # A. Standard Colors (Suffix) — try stripping one color at a time
                            for c_name in sorted(COMMON_COLORS, key=len, reverse=True):
                                if candidate.endswith(f" {c_name}"):
                                    base = candidate[:-len(c_name)].strip()
                                    matched_prod = advanced_check_name(base)
                                    if matched_prod:
                                        c_final = str(COLOR_MAP.get(c_name, c_name)).upper()
                                        targets.append((matched_prod, c_final))
                                        color_found = True
                                        logging.info(f"🎨 Color Suffix Match (Std): '{candidate}' -> Product: '{base}', Color: '{c_final}'")
                                        break
                                    else:
                                        # Try stripping another color from the new base (dual-color suffix case)
                                        # e.g. "MISCHIEF 019 SCHOOL BAG BLK DGR" -> strip DGR -> "MISCHIEF 019 SCHOOL BAG BLK" -> strip BLK -> "MISCHIEF 019 SCHOOL BAG" ✅
                                        for c_name2 in sorted(COMMON_COLORS, key=len, reverse=True):
                                            if base.endswith(f" {c_name2}"):
                                                base2 = base[:-len(c_name2)].strip()
                                                matched_prod2 = advanced_check_name(base2)
                                                if matched_prod2:
                                                    c_final = f"{COLOR_MAP.get(c_name2, c_name2).upper()}+{COLOR_MAP.get(c_name, c_name).upper()}"
                                                    targets.append((matched_prod2, c_final))
                                                    color_found = True
                                                    logging.info(f"🎨 Dual-Color Suffix Match: '{candidate}' -> Product: '{base2}', Colors: '{c_final}'")
                                                    break
                                        if color_found: break
                                        # Also try stripping a color CODE from new base
                                        base_parts = base.split()
                                        if base_parts and base_parts[-1] in COLOR_MAP:
                                            base2 = " ".join(base_parts[:-1]).strip()
                                            matched_prod2 = advanced_check_name(base2)
                                            if matched_prod2:
                                                c_final = f"{COLOR_MAP.get(base_parts[-1], base_parts[-1])}+{COLOR_MAP.get(c_name, c_name)}".upper()
                                                targets.append((matched_prod2, c_final))
                                                color_found = True
                                                logging.info(f"🎨 Dual-Color (Code+Std) Match: '{candidate}' -> Product: '{base2}', Colors: '{c_final}'")
                                                break
                            if color_found: break
                            
                            # B. Color Codes (Suffix) — iterative stripping
                            if not color_found:
                                parts = candidate.split()
                                # Try stripping up to 2 color codes from the right
                                for strip_count in [1, 2]:
                                    if len(parts) > strip_count:
                                        suffix_tokens = parts[-strip_count:]
                                        base = " ".join(parts[:-strip_count]).strip()
                                        matched_prod = advanced_check_name(base) if all(t in COLOR_MAP for t in suffix_tokens) else None
                                        if matched_prod:
                                            c_combined = "+".join([COLOR_MAP.get(t, t).upper() for t in suffix_tokens])
                                            targets.append((matched_prod, c_combined))  # Use mapped full names like DARK GREY+BLACK
                                            color_found = True
                                            logging.info(f"🎨 Color Code Suffix Match ({strip_count} tokens): '{candidate}' -> Product: '{base}', Color: '{c_combined}'")
                                            break
                                        elif strip_count == 1 and len(parts) > 1 and parts[-1] in COLOR_MAP:
                                            # Single code — base not found, continue to next candidate
                                            break
                            if color_found: break
                            
                    # 3.5 Fallback for Numbered Elements without colors
                    if not targets:
                        for test_val in [val, no_prefix_val, no_category_val]:
                            match = re.match(r'^(.*?)\s*\d{3,}.*$', test_val)
                            if match:
                                bg = match.group(1).strip()
                                matched_prod = advanced_check_name(bg)
                                if matched_prod:
                                    targets.append((matched_prod, None))
                                    logging.info(f"🧩 Mapped numbered variant without colors '{val}' to master '{matched_prod['name']}'")
                                    break

            # 4. Family Mapping: ONLY triggers when the product name explicitly contains "ASSORTED" or its variants.
            # Rows without ASSORTED in the name will NEVER trigger family mapping — they go to Not Found instead.
            if not targets:
                assorted_match = re.search(r'\b(ASSORTED|ASRTD|A/S|ASSORTTED|AAROTEED)\b', val)
                
                if assorted_match:
                    # Strip assorted keyword + bag category words to extract the family/design name
                    base_assorted = re.sub(r'\b(ASSORTED|ASRTD|A/S|ASSORTTED|AAROTEED|COLLEGE BAG|LAPTOP BACKPACK|LAPTOP BAG|SCHOOL BAG|DUFFLE BAG|DUFFEL BAG|GYM BAG|BACKPACK|TREKKING BAG|TREKKING|TRAVELLING BAG|SHOPPING BAG|COLLECTION BAG|POUCH BAG|TIFFIN BAG LARGE|TIFFIN BAG|LUNCH BAG LARGE|LUNCH BAG BIG|LUNCH BAG SMALL|LUNCH BAG|SLING BAG|DAYPACK|FOAM FILE BAG|FILE BAG|BAG)\b', '', val).strip()
                    base_assorted = " ".join(base_assorted.strip().upper().split())
                    
                    group_targets = []
                    if base_assorted in products_by_group:
                        group_targets = products_by_group[base_assorted]
                    else:
                        for prefix in ['PRIORITY', 'LEVEL NXT', 'TRAWORLD']:
                            p_no = " ".join(base_assorted.replace(prefix, '', 1).strip().split())
                            p_yes = f"{prefix} {base_assorted}"
                            if p_no in products_by_group:
                                group_targets = products_by_group[p_no]
                                break
                            if p_yes in products_by_group:
                                group_targets = products_by_group[p_yes]
                                break
                    
                    if group_targets:
                        for p in group_targets:
                            targets.append((p, None))
                        logging.info(f"👨‍👩‍👧‍👦 Family Mapping applied for '{val}': matched {len(group_targets)} products in family '{base_assorted}'.")
                    else:
                        logging.warning(f"⚠️ ASSORTED row '{val}' found no family group '{base_assorted}' in portal.")
                # else: no ASSORTED keyword → skip family mapping entirely, row goes to Not Found


            if not targets and last_targets:
                # Check if the name looks like just a color variant of the previous item
                clean_val = " ".join(raw_name.upper().split())
                c_raw = COLOR_MAP.get(clean_val, clean_val if clean_val in COMMON_COLORS else None)
                
                if c_raw:
                    c_val = str(c_raw).upper()
                    # Use previous product but with NEW color
                    prev_metrics = last_targets[0] 
                    targets.append((prev_metrics[0], c_val))
                    logging.info(f"🎨 Standalone Color Row: '{clean_val}' -> Product: '{prev_metrics[0].get('name')}', Color: '{c_val}'")

            if not targets:
                if has_name: 
                    logging.warning(f"❌ No Match Found for: '{raw_name}' (Group: {row.get(group_col)})")
                    not_found.append(str(row.get(name_col) or 'Unknown'))
                continue
            
            # Save for next iteration (Forward Fill)
            last_targets = targets

            # Deduplicate targets for this row to prevent double-counting
            unique_rows_targets = {}
            for tp, col in targets:
                tp_id = tp['id']
                if tp_id not in unique_rows_targets: unique_rows_targets[tp_id] = (tp, col)
            
            for target_product, name_extracted_color in unique_rows_targets.values():
                p_id = target_product['id']
                if p_id not in aggregated_updates:
                    aggregated_updates[p_id] = {'product': target_product, 'colors': {}, 'main_stock': 0, 'has_main_stock': False, 'mrp': None}
                
                # Extract Price if available
                if price_col and pd.notnull(row.get(price_col)):
                    try:
                        pval = str(row.get(price_col) or '')
                        import re
                        clean_pval = re.sub(r'[^0-9.]', '', pval)
                        if clean_pval:
                            aggregated_updates[p_id]['mrp'] = float(clean_pval)
                    except: pass

                # Determine Color
                target_color_val = None
                if color_col and pd.notnull(row.get(color_col)):
                    raw_c = str(row.get(color_col)).strip().upper()
                    # Normalize separators: DGR-BLK -> DARK GREY+BLACK to match portal format
                    # Note: We preserve spaces here (don't replace with +) to avoid breaking codes like 'N ORNG'
                    raw_c = raw_c.replace('-', '+').replace('/', '+')
                    mapped_parts = [str(COLOR_CODE_MAP.get(p.strip(), p.strip())).upper() for p in raw_c.split('+')]
                    target_color_val = "+".join(mapped_parts)
                elif name_extracted_color:
                    target_color_val = name_extracted_color

                qty = 0
                if stock_col and pd.notnull(row.get(stock_col)):
                    try:
                        val = str(row.get(stock_col) or '')
                        import re
                        clean_val = re.sub(r'[^0-9.]', '', val)
                        if clean_val:
                            qty = int(float(clean_val))
                    except Exception as e:
                        logging.warning(f"⚠️ Stock Parse Failed: '{row.get(name_col)}' val='{val}' error={e}")
                
                if target_color_val:
                    # Accumulate Color Stock
                    current_qty = aggregated_updates[p_id]['colors'].get(target_color_val, 0)
                    aggregated_updates[p_id]['colors'][target_color_val] = current_qty + qty
                else:
                    # Accumulate Main Stock (No Color Specified)
                    aggregated_updates[p_id]['main_stock'] += qty
                    aggregated_updates[p_id]['has_main_stock'] = True

        # 3. Generate Bulk Ops from Aggregated Data
        for p_id, data in aggregated_updates.items():
            target_product = data['product']
            updates = {}
            
            # --- Replacement & Deduplication Strategy (STOCK ONLY) ---
            if stock_col:
                unique_colors_dict = {} # Name -> Color Object
                
                # 1. Initialize from existing colors (Zero default)
                for c in target_product.get('colors', []):
                    c_name = " ".join(str(c.get('name', '')).strip().upper().split())
                    if not c_name: continue
                    
                    if c_name not in unique_colors_dict:
                        new_c = c.copy()
                        new_c['name'] = c_name
                        new_c['stock'] = 0 
                        unique_colors_dict[c_name] = new_c
                    else:
                        if c.get('images'):
                            unique_colors_dict[c_name]['images'] = list(set((unique_colors_dict[c_name].get('images', []) or []) + c.get('images', [])))
                
                # 2. Apply Excel Updates — ERP is always trusted after ship is billed
                for color_name, qty in data['colors'].items():
                    # Better Logic: Fuzzy Color Matching
                    t_qty = 0
                    for t_name, t_val in transit_stock.get(p_id, {}).items():
                        # Match "NAVY BLUE" with "NAVY" or "BLUE" or "NAVY BLUE"
                        if t_name.upper() in color_name.upper() or color_name.upper() in t_name.upper():
                            t_qty += t_val
                    
                    net_qty = max(0, qty - t_qty)

                    if color_name in unique_colors_dict:
                        unique_colors_dict[color_name]['stock'] = net_qty
                        if unique_colors_dict[color_name].get('hex') in ['#000000', '#94A3B8', None]:
                            unique_colors_dict[color_name]['hex'] = get_color_hex(color_name)
                    else:
                        unique_colors_dict[color_name] = {
                            "name": color_name,
                            "stock": net_qty,
                            "hex": get_color_hex(color_name),
                            "images": []
                        }

                # Final calculation of total stock
                final_colors = list(unique_colors_dict.values())
                new_total_stock = sum(c.get('stock', 0) for c in final_colors)

                if data['has_main_stock']:
                    t_total = sum(transit_stock.get(p_id, {}).values())
                    net_main = max(0, data['main_stock'] - t_total)
                    
                    if not data['colors']:
                        new_total_stock = net_main
                    else:
                        new_total_stock += net_main

                erp_raw = data['main_stock'] if data['has_main_stock'] else sum(data['colors'].values())
                transit_raw = sum(transit_stock.get(p_id, {}).values())
                updates.update({
                    "colors": final_colors,
                    "stock": new_total_stock,
                    "erp_stock": erp_raw,        # raw number from ERP before transit deduction
                    "transit_qty": transit_raw,  # portal orders not yet reflected in ERP
                    "availability": "In Stock" if new_total_stock > 0 else "Out of Stock",
                    "last_stock_sync": datetime.now(timezone.utc).isoformat()
                })
                
                if new_total_stock < 100: 
                    low_stock_items.append({"name": target_product['name'], "stock": new_total_stock})

            # --- Price Update Logic ---
            if data['mrp'] is not None:
                updates['mrp'] = data['mrp']
                discount = target_product.get('discount_percentage', 0)
                updates['price'] = round(data['mrp'] - (data['mrp'] * discount / 100))

            # --- Description Cleanup Logic ---
            desc = target_product.get('description', '')
            if desc and desc.lower().startswith('high-quality'):
                updates['description'] = ""
                logging.info(f"🧹 Cleaned up auto-generated description for '{target_product.get('name')}'")

            if not updates:
                continue

            logging.info(f"🔄 Syncing '{target_product.get('name')}' (ID: {p_id}): Updates={list(updates.keys())}")
            bulk_ops.append(pymongo.UpdateOne({"id": p_id}, {"$set": updates}))
            updated_count += 1

        # Calculate unique products touched by Excel (matched products)
        found_ids = set(aggregated_updates.keys())

        # USER REQUEST: "Match Exact Stock" 
        # Identify products in DB that were NOT in the Excel file and set them to 0.
        if scope:
            all_db_ids = set(p['id'] for p in all_products if p.get('category') == scope or p.get('sub_category') == scope)
        else:
            all_db_ids = set(p['id'] for p in all_products)
        untouched_ids = all_db_ids - found_ids
        
        if dry_run:
            msg = f"✅ Dry Run: {len(untouched_ids)} missing products WOULD BE ZEROED."
            return {"success": True, "message": msg, "would_zero": list(untouched_ids), "not_found": not_found}

        if untouched_ids:
            logging.info(f"⚠️ 'Match Exact Stock' Mode: Setting {len(untouched_ids)} products missing from Excel to 0 stock.")
            for p_id in untouched_ids:
                p_obj = products_by_id[p_id]
                # Reset all color stocks to 0 for consistency
                reset_colors = []
                for c in p_obj.get('colors', []):
                    c_reset = c.copy()
                    c_reset['stock'] = 0
                    reset_colors.append(c_reset)
                
                bulk_ops.append(pymongo.UpdateOne(
                    {"id": p_id},
                    {"$set": {
                        "stock": 0,
                        "colors": reset_colors,
                        "availability": "Out of Stock",
                        "last_stock_sync": datetime.now(timezone.utc).isoformat()
                    }}
                ))

        if bulk_ops:
            await db.products.bulk_write(bulk_ops)
            
        if low_stock_items and admin_email:
            unique_low_stock = {i['name']: i for i in low_stock_items}.values()
            await send_low_stock_email(list(unique_low_stock), admin_email)
        
        msg = f"✅ Stock Match Complete. Processed {len(df)} rows. Matched {len(found_ids)} products from Excel. Set {len(untouched_ids)} missing products to 0."
        if not_found: msg += f" ⚠️ {len(not_found)} rows had no match."
        return {"success": True, "message": msg, "not_found": not_found}


    except Exception as e:
        import traceback
        logging.error(f"Stock Process Error: {e}\n{traceback.format_exc()}")
        raise e


# Deleted duplicate stock update route




# Bulk Import Products
@api_router.post("/products/import")
async def import_products_excel(file: UploadFile = File(...), current_user: User = Depends(get_admin_user)):
    try:
        content = await file.read()
        df = pd.read_excel(io.BytesIO(content))

        # Flexibly find column names
        cols = {str(c).strip().upper(): c for c in df.columns}
        def get_col(options, default=None):
            for opt in options:
                # Normalize: remove space, underscore, hyphen
                clean_opt = opt.upper().replace(' ', '').replace('_', '').replace('-', '')
                for k, original in cols.items():
                    clean_k = k.replace(' ', '').replace('_', '').replace('-', '')
                    if clean_opt == clean_k: return original
            return default

        # Priotitize DESIGN or PRODUCT NAME for grouping
        model_col = get_col(['PRODUCT NAME', 'ITEM NAME', 'PARTICULARS', 'PRODUCT MODEL', 'MODEL', 'ITEM CODE'])
        # Also look specifically for DESIGN column for design_group field
        design_col_explicit = get_col(['DESIGN', 'DESIGN NAME', 'SERIES', 'FASHION NAME'])

        if not model_col:
            # If still not found, try any column that might contain names
            potential_cols = [c for c in df.columns if 'NAME' in str(c).upper() or 'DESIGN' in str(c).upper()]
            if potential_cols: model_col = potential_cols[0]
            else: raise HTTPException(status_code=400, detail="Excel must have a name/model column (e.g., 'DESIGN' or 'PRODUCT NAME').")

        rate_col = get_col(['MRP', 'STD RATE', 'RATE', 'PRICE', 'AMOUNT'])
        stock_col = get_col(['STOCK', 'CLOSING QTY', 'QTY', 'QUANTITY', 'CLOSING BALANCE', 'BALANCE'])
        color_col = get_col(['COLOR NAME', 'COLOUR', 'COLOR', 'SHADE', 'VARIANT']) 
        barcode_col = get_col(['SKU', 'BARCODE', 'ITEM CODE'])
        dept_col = get_col(['CATEGORY', 'DEPARTMENT', 'DEPT'])
        group_col = get_col(['SUB CATEGORY', 'SUB-CATEGORY', 'GROUP', 'NAME OF GROUP', 'STOCK GROUP', 'ITEM GROUP', 'PARENT GROUP'])
        item_name_col = get_col(['PRODUCT NAME', 'ITEM NAME', 'PARTICULARS']) or model_col

        images_col = get_col(['IMAGES', 'PHOTOS', 'IMAGE LINKS', 'IMAGE URLS'])
        discount_col = get_col(['DISCOUNT', 'DISCOUNT %', 'DISCOUNT PERCENTAGE'])

        # Technical columns for features
        material_col = get_col(['MAIN MATERIAL', 'MATERIAL'])
        dim_col = get_col(['DIMENTION(L W D)', 'DIMENSION', 'SIZE'])
        comp_col = get_col(['POCKET COMPARTMENT', 'POCKETS'])
        mc_col = get_col(['MAIN COMPARTMENT'])
        laptop_col = get_col(['LAPTOP COMPARTMENT', 'LAPTOP SPACE'])
        rain_cover_col = get_col(['RAIN COVER'])
        height_col = get_col(['HEIGHT', 'HEIGHT (IN)'])
        liter_col = get_col(['LITER CAPACITY', 'LITERS'])

        # Flags
        is_new_col = get_col(['IS NEW ARRIVAL', 'NEW ARRIVAL', 'IS NEW'])
        is_featured_col = get_col(['IS BEST SELLER', 'BEST SELLER', 'IS FEATURED'])
        is_upcoming_col = get_col(['IS UPCOMING', 'UPCOMING'])

        def get_category_slug(dept, group, name):
            combined = f"{str(dept or '')} {str(group or '')} {str(name or '')}".upper()
            if any(k in combined for k in ['BACKPACK', 'COLLEGE', 'SCHOOL', 'BAG PACK']): return 'backpacks'
            if any(k in combined for k in ['DUFFLE', 'DUFFEL', 'GYM']): return 'duffle-bags'
            if any(k in combined for k in ['TRAVEL', 'TROLLEY', 'LUGGAGE']): return 'travelling-bag'
            if any(k in combined for k in ['OFFICE', 'LAPTOP', 'PROFESSIONAL', 'MESSENGER', 'BRIEFCASE']): return 'office-bags'
            if any(k in combined for k in ['LUNCH', 'TIFFIN']): return 'lunch-bags'
            
            # Fallback: Use explicit Excel category if available
            if dept and str(dept).strip() and str(dept).lower() not in ('nan', 'none', ''):
                return str(dept).strip().lower().replace(' ', '-')
            if group and str(group).strip() and str(group).lower() not in ('nan', 'none', ''):
                return str(group).strip().lower().replace(' ', '-')

            return 'backpacks' # Default


        products_upserted = 0

        # Pre-process DF to extract colors from ITEM_NAME if they aren't in a separate column
        common_colors = [
            'PINK', 'TURQUOISE BLUE', 'TURQOISE BLUE', 'RED', 'DARK GREY', 'NAVY BLUE', 
            'ROYAL BLUE', 'YELLOW', 'BLACK', 'DARK GREEN', 'MINT GREEN', 'LIGHT PINK', 
            'LAVENDER', 'BEIGE', 'ARCTIC BLUE', 'SKY BLUE', 'AIRPORT BLUE', 'BLUSH PINK', 
            'NEON ORANGE', 'NEON GREEN', 'LIGHT PARROT GREEN', 'LIGHT GREY', 
            'FUTURE DUSK', 'LIGHT FUTURE DUSK', 'PLUM', 'MAROON', 'BROWN', 
            'MUD BROWN', 'GREY', 'WHITE', 'OLIVE', 'TAN', 'ORANGE', 'PURPLE',
            'CREAM', 'STANDARD'
        ]

        def extract_info(row):
            full_name = ""
            if item_name_col:
                full_name = str(row.get(item_name_col, '')).strip()
                # User Request: Append Sub-Category to Name
                if group_col and pd.notnull(row.get(group_col)):
                    sub_cat = str(row.get(group_col, '')).strip()
                    # specific check to avoid "Laptop Bag Laptop Bag"
                    if sub_cat and sub_cat.upper() not in full_name.upper():
                        full_name = f"{full_name} {sub_cat}".strip()
            else:
                # Fallback: Construct name from Categories
                p_group = str(row.get(group_col, '')).strip()
                p_cat3 = str(row.get(cat3_col, '') if 'cat3_col' in locals() else '').strip() 
                p_dept = str(row.get(dept_col, '')).strip()
                full_name = f"{p_group} {p_cat3} {p_dept}".strip()

            base_name = full_name
            detected_color = 'Standard'

            name_upper = full_name.upper()

            # Check for common full-name colors (BLACK, NAVY BLUE) at end
            color_found = False
            for color in sorted(common_colors, key=len, reverse=True):
                if name_upper.endswith(f" {color}"):
                    detected_color = color.capitalize()
                    base_name = full_name[:-len(color)].strip() # STRIP IT
                    color_found = True
                    break

            # Check for 3-4 Letter Suffixes (LPNK, BPNK) if no standard color found
            if not color_found:
                parts = full_name.split()
                if len(parts) > 1:
                    last_word = parts[-1].strip().upper()
                    # If it's a known code or 3-4 uppercase letters
                    if last_word in COLOR_CODE_MAP:
                        detected_color = COLOR_CODE_MAP[last_word]
                        base_name = " ".join(parts[:-1]).strip()
                    elif last_word.isupper() and 3 <= len(last_word) <= 4 and last_word.isalpha() and last_word not in ['BAG', 'PACK', 'KIT', 'SET', 'BOX', 'NEW', 'PRO', 'MAX']:
                        # Try to map unknown codes to 'Standard' if not alpha enough, or keep as is
                        detected_color = last_word
                        base_name = " ".join(parts[:-1]).strip()

            # If color column exists (Category 6), use it OVERRIDE
            if color_col and pd.notnull(row.get(color_col)):
                raw_color = str(row.get(color_col)).strip().upper()
                mapped_parts = []
                for part in raw_color.replace('/', '+').split('+'):
                    part = part.strip()
                    mapped_parts.append(COLOR_CODE_MAP.get(part, part.capitalize()))
                detected_color = "+".join(mapped_parts)

            # Normalize Base Name to title case to avoid "Bag" vs "bag" duplicates
            # Use .upper() for internal grouping key to be absolutely safe
            grouping_key = " ".join(base_name.upper().split())
            
            # Preserve a "Pretty" version for display
            pretty_name = " ".join([p.capitalize() for p in base_name.split()])

            return pd.Series([grouping_key, detected_color, pretty_name])

        # Create temporary columns for grouping
        df[['_grouping_key', '_extracted_color', '_pretty_name']] = df.apply(extract_info, axis=1)

        # Group by the normalized key (Case-Insensitive)
        grouped = df.groupby('_grouping_key')

        for group_key, group in grouped:
            if not group_key or str(group_key).strip() == "": continue

            first_row = group.iloc[0]
            model_name = first_row.get('_pretty_name', group_key)
            colors_dict = {} # Name -> Color Object
            total_stock = 0

            for _, row in group.iterrows():
                color_name = str(row['_extracted_color']).strip().upper()
                if not color_name: color_name = "STANDARD"

                # Enhanced Hex Lookup: Handle single or first of multi-color
                hex_code = get_color_hex(color_name)

                qty = 0
                if stock_col:
                    try:
                        raw_stock = str(row.get(stock_col, '0'))
                        import re
                        clean_stock = re.sub(r'[^0-9.]', '', raw_stock)
                        qty = int(float(clean_stock))
                    except: qty = 0 
                
                total_stock += qty

                if color_name not in colors_dict:
                    colors_dict[color_name] = {
                        "name": color_name, 
                        "hex": hex_code,
                        "sku": str(row.get(barcode_col, '')) if barcode_col else f"{model_name}-{color_name}",
                        "image": "", 
                        "stock": qty
                    }
                else:
                    # Aggregate stock for duplicate color entries in Excel
                    colors_dict[color_name]['stock'] += qty

            # USER REQUEST: If not in file, remove from portal.
            # We filter for stock > 0 to "remove" them, or just rely on the fact that 
            # only colors from the current Excel are in colors_dict.
            colors = list(colors_dict.values())
            
            # Re-calculate total from the aggregated colors
            total_stock = sum(c['stock'] for c in colors)

            # Extract price (MRP)
            price_val = 0
            if rate_col:
                try: 
                    raw_price = str(first_row.get(rate_col, '0'))
                    import re
                    clean_price = re.sub(r'[^0-9.]', '', raw_price)
                    price_val = float(clean_price)
                except: pass


            # Get discount from Excel if provided, otherwise 0
            discount_pct = 0
            if discount_col and pd.notnull(first_row.get(discount_col)):
                try: 
                    discount_pct = float(first_row.get(discount_col, 0))
                except: pass

            # Build features from tech columns
            features = []
            def add_feature(label, raw_val):
                if pd.notnull(raw_val):
                    s_val = str(raw_val).strip()
                    # Deep nan check (pd.notnull alone sometimes fails for mixed types)
                    if s_val and s_val.lower() not in ('nan', 'none', '-', 'null', 'n/a', '.', 'false', '0'):
                        features.append(f"{label}: {s_val}")

            if material_col: add_feature("Material", first_row.get(material_col))
            if dim_col: add_feature("Size", first_row.get(dim_col))
            if comp_col: add_feature("Compartments", first_row.get(comp_col))
            if laptop_col: add_feature("Laptop Space", first_row.get(laptop_col))
            if mc_col: add_feature("Main Compartment", first_row.get(mc_col))
            if rain_cover_col: add_feature("Rain Cover", first_row.get(rain_cover_col))
            if height_col: add_feature("Height", first_row.get(height_col))

            # Flags parsing
            def parse_bool(val):
                if pd.isna(val): return False
                s = str(val).strip().upper()
                return s in ['YES', 'TRUE', '1', 'Y', 'YES ARRIVAL', 'BEST SELLER']

            is_new = parse_bool(first_row.get(is_new_col)) if is_new_col else True
            is_featured = parse_bool(first_row.get(is_featured_col)) if is_featured_col else False
            is_upcoming = parse_bool(first_row.get(is_upcoming_col)) if is_upcoming_col else False

            effective_price = price_val - (price_val * discount_pct / 100)

            # Extract Images (including Network Paths)
            final_images = []
            if images_col and pd.notnull(first_row.get(images_col)):
                raw_img_path = str(first_row.get(images_col)).strip()
                logging.info(f"📁 Processing images for {model_name}: {raw_img_path}")
                final_images = await resolve_image_path(raw_img_path)

            # Clean Sub-Category (Strip " Bag" suffix for consistency)
            def clean_sub_cat(val):
                if pd.isna(val): return "College" 
                s = str(val).strip().upper()
                if not s or s.lower() in ('nan', 'none', ''): return "College"
                
                # USER REQUEST: "REMOVE HARD LUGGAGE AND PUT TRAVELLING baG"
                if "HARD LUGGAGE" in s:
                    return "Travelling Bag"
                
                import re
                res = re.sub(r'(?i)\s+bags?$', '', s)
                return " ".join([p.capitalize() for p in res.split()])

            product_data = {
                "name": str(model_name).strip(),
                "description": "",
                "category": get_category_slug(first_row.get(dept_col), first_row.get(group_col), model_name),
                "sub_category": clean_sub_cat(first_row.get(group_col)),
                "design_group": str(first_row.get(design_col_explicit, first_row.get(group_col, 'College Bags'))).strip(),
                "colors": colors,
                "mrp": round(price_val),
                "price": round(effective_price),
                "discount_percentage": discount_pct,
                "stock": total_stock,
                "availability": "In Stock" if total_stock > 0 else "Out of Stock", 
                "images": final_images,
                "features": features,
                "liter_capacity": str(first_row.get(liter_col)).strip() if liter_col and pd.notnull(first_row.get(liter_col)) and str(first_row.get(liter_col)).strip().lower() not in ('nan', 'none', '', '-', 'null', '0') else '',
                "is_featured": is_featured,
                "is_upcoming": is_upcoming,
                "is_new": is_new,
                "created_at": datetime.now(timezone.utc)
            }
            
            # SAFEGUARD: Don't overwrite existing images with empty list if Excel has no images
            if not final_images:
                del product_data['images']

            await db.products.update_one(
                {"name": product_data["name"]}, # Fix: Key by Unique Name, NOT Design Group (which is shared)
                {"$set": product_data, "$setOnInsert": {"id": str(uuid.uuid4())}},
                upsert=True
            )
            products_upserted += 1

        return {"success": True, "message": f"Successfully imported {products_upserted} Priority products."}
    except Exception as e:
        import traceback
        logging.error(f"Import Error: {str(e)}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Import failed: {str(e)}")


_ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
_MAX_IMAGE_SIZE = 10 * 1024 * 1024   # 10 MB
_MAX_EXCEL_SIZE = 10 * 1024 * 1024   # 10 MB
_MAX_ZIP_SIZE   = 200 * 1024 * 1024  # 200 MB (bulk zip is larger by design)

def _validate_upload(content: bytes, allowed_types: set, max_size: int, content_type: str):
    if len(content) > max_size:
        raise HTTPException(status_code=413, detail=f"File too large. Maximum allowed size is {max_size // (1024*1024)} MB.")
    if content_type not in allowed_types:
        raise HTTPException(status_code=415, detail=f"Unsupported file type '{content_type}'. Allowed: {', '.join(allowed_types)}")

@api_router.post("/upload")
async def upload_image(file: UploadFile = File(...), current_user: User = Depends(get_admin_user)):
    try:
        logging.info(f"📸 Upload request from user: {current_user.email} (role: {current_user.role})")
        logging.info(f"   File: {file.filename}, Content-Type: {file.content_type}")

        # Read content first (to reuse for both Cloudinary or Local)
        content = await file.read()
        _validate_upload(content, _ALLOWED_IMAGE_TYPES, _MAX_IMAGE_SIZE, file.content_type or "")

        # Try Cloudinary upload
        if os.environ.get('CLOUDINARY_API_KEY'):
            upload_result = cloudinary.uploader.upload(content)
            url = upload_result.get("secure_url")
            logging.info(f"   ✅ Cloudinary upload success: {url}")
            return {"url": url}

        # Local upload (Fallback)
        file_extension = os.path.splitext(file.filename)[1]
        new_filename = f"{uuid.uuid4()}{file_extension}"
        file_path = UPLOAD_DIR / new_filename

        logging.info(f"   Saving locally (Fallback): {file_path}")

        with open(file_path, "wb") as buffer:
            buffer.write(content)

        url = f"/uploads/{new_filename}"
        return {"url": url}
    except Exception as e:
        logging.error(f"❌ Upload failed: {str(e)}")
        import traceback
        logging.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Upload failed: {str(e)}")

@api_router.post("/fetch-external")
async def fetch_external_image(data: dict = Body(...), current_user: User = Depends(get_admin_user)):
    logging.info(f"🛒 Incoming manual fetch request for URL: {data.get('url')}")
    url = data.get('url')
    if not url:
        raise HTTPException(status_code=400, detail="URL is required")
    
    urls = await resolve_image_path(url)
    if not urls:
        raise HTTPException(status_code=400, detail="Could not resolve any images from the provided path")
    
    return {"url": ",".join(urls)}

# Export Reports
@api_router.get("/reports/products/template")
async def download_product_template(current_user: User = Depends(get_admin_user)):
    # Create a sample dataframe with standard headers
    data = {
        'PRODUCT NAME': ['Infinity Backpack', 'Classic Duffel'],
        'MRP': [2499, 1899],
        'CATEGORY': ['Backpacks', 'Duffle Bags'],
        'GROUP': ['College Bags', 'Travel'],
        'STOCK': [100, 50],
        'COLOR NAME': ['Black', 'Blue'],
        'IMAGE URLS': ['https://example.com/img1.jpg, https://example.com/img2.jpg', ''],
        'MAIN MATERIAL': ['Polyester', 'Nylon'],
        'DIMENSION': ['18x12x8', '20x10x10'],
        'HEIGHT': ['18', '20'],
        'LITER CAPACITY': ['35L', '45L'],
        'MAIN COMPARTMENT': ['2', '1'],
        'POCKET COMPARTMENT': ['3', '2'],
        'LAPTOP SPACE': ['Yes', 'No'],
        'RAIN COVER': ['Included', 'None'],
        'IS NEW ARRIVAL': ['Yes', 'No'],
        'IS BEST SELLER': ['No', 'Yes'],
        'IS UPCOMING': ['No', 'No']
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Products')

    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=product_import_template.xlsx"}
    )

@api_router.get("/reports/distributors/template")
async def download_distributor_template(current_user: User = Depends(get_admin_user)):
    data = {
        'Party': ['ABC Enterprises', 'XYZ Traders'],
        'Sales Representative': ['Raj Kumar', 'Priya Sharma'],
        'Location': ['Mumbai', 'Delhi'],
        'Email': ['abc@example.com', 'xyz@example.com'],
        'Whatsapp Number': ['9876543210', '9876543211'],
        'Address': ['123 Main St, Andheri West', '456 Ring Road, Saket'],
        'Gst': ['27AAAAA0000A1Z5', '07AAAAA0000A1Z5'],
        'Password': ['Priority@123', 'Priority@456'],
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Distributors')
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=priority_bags_distributor_template.xlsx"}
    )

@api_router.get("/reports/warehouse/template")
async def download_warehouse_template(current_user: User = Depends(get_admin_user)):
    return await get_users_template(role="warehouse")

@api_router.get("/reports/sales/template")
async def download_sales_template(current_user: User = Depends(get_admin_user)):
    return await get_users_template(role="sales")

async def get_users_template(role: str):
    data = {
        'PARTY NAME': ['John Doe', 'Jane Smith'],
        'EMAIL': [f'john_{role}@example.com', f'jane_{role}@example.com'],
        'PASSWORD': ['Priority@123', 'Priority@456'],
        'PHONE': ['9876543210', '9876543211'],
        'CITY': ['Mumbai', 'Delhi'],
        'STATE': ['Maharashtra', 'Delhi'],
        'ZONE': ['West', 'North'],
        'GST NUMBER': ['27AAAAA0000A1Z5', '07AAAAA0000A1Z5']
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name=f'{role.capitalize()}s')

    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=priority_bags_{role}_template.xlsx"}
    )

@api_router.get("/reports/price-update/template")
async def download_price_update_template(current_user: User = Depends(get_admin_user)):
    # Create a sample dataframe with standard headers for price updates
    data = {
        'DESIGN GROUP': ['Example Series 1', 'Example Series 2'],
        'CATEGORY': ['Backpacks', 'Executive Bags'],
        'SUB CATEGORY': ['Standard', 'Premium'],
        'MRP': [2999, 4999],
        'NEW PRICE': [967, 1612]
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Price Update')

    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=price_update_template.xlsx"}
    )

@api_router.get("/reports/orders/excel")
async def download_orders_excel(current_user: User = Depends(get_admin_user), start: str = None, end: str = None):

    query = {}
    if start or end:
        query["created_at"] = {}
        if start:
            query["created_at"]["$gte"] = start
        if end:
            # End of day for comparison
            query["created_at"]["$lte"] = f"{end}T23:59:59.999Z"

    orders = await db.orders.find(query, {"_id": 0}).to_list(10000)
    if not orders:
        raise HTTPException(status_code=404, detail="No orders found")

    # Fetch products for lookup to show real names and categories
    all_products = await db.products.find({}, {"_id": 0, "id": 1, "name": 1, "category": 1, "sub_category": 1, "design_group": 1}).to_list(10000)
    product_map = {p.get('id'): p for p in all_products if p.get('id')}

    # Fetch all distributors to get Zone and accurate Email
    all_users = await db.users.find({"role": "distributor"}, {"_id": 0, "id": 1, "email": 1, "zone": 1}).to_list(10000)
    user_map = {u.get('id'): u for u in all_users if u.get('id')}

    # Process orders for better Excel format: One row per item
    processed_orders = []
    for order in orders:
        items = order.get('items', [])
        address = order.get('shipping_address', {})
        user_info = user_map.get(order.get('user_id'), {})
        
        for item in items:
            p_info = product_map.get(item['product_id'], {})
            processed_orders.append({
                "Order Number": order.get('order_number'),
                "Order Date": order.get('created_at', '')[:19] if order.get('created_at') else '',
                "Customer Name": order.get('user_name'),
                "Distributor Email": user_info.get('email', order.get('user_email')),
                "Zone": user_info.get('zone', 'N/A'),
                "Category": p_info.get('category', 'N/A'),
                "Sub-Category": p_info.get('sub_category', 'N/A'),
                "Article Name": p_info.get('design_group', 'N/A'),
                "Product Name": p_info.get('name', 'Unknown'),
                "Color": item.get('color', 'N/A'),
                "Quantity": item.get('quantity', 0),
                "Unit Price": round(item.get('price', 0)),
                "Subtotal": round(item.get('price', 0) * item.get('quantity', 0)),
                "Total Amount": round(order.get('total_amount')),
                "Status": order.get('status'),
                "Punched to ERP": "YES" if order.get('is_punched') else "NO",
                "Shipping Address": address.get('address', ''),
                "City": address.get('city', ''),
                "State": address.get('state', ''),
                "Pincode": address.get('pincode', ''),
                "Phone": address.get('phone', '')
            })

    df = pd.DataFrame(processed_orders)

    # Create Excel in memory
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Orders Report')
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=priority_bags_orders_report.xlsx"}
    )

@api_router.get("/reports/products/excel")
async def download_products_excel(current_user: User = Depends(get_admin_user)):
    products = await db.products.find({}, {"_id": 0}).to_list(10000)
    if not products:
        raise HTTPException(status_code=404, detail="No products found")

    processed_products = []
    for p in products:
        # Extract technical specs from features
        features = p.get('features', [])
        material = next((f.split(': ')[1] for f in features if 'Material' in f), '')
        size = next((f.split(': ')[1] for f in features if 'Size' in f or 'Dimension' in f), '')
        compartments = next((f.split(': ')[1] for f in features if 'Compartment' in f and 'Laptop' not in f), '')
        laptop = next((f.split(': ')[1] for f in features if 'Laptop' in f), '')

        # Products without color variants still need a row, using product-level stock
        colors = list(p.get('colors') or [{"name": "", "sku": p.get('sku', ''), "stock": p.get('stock', 0)}])
        # Stock synced at product level (e.g. assorted items) isn't split across colours;
        # emit the remainder as its own row so the Stock column always sums to the product total
        unassigned = (p.get('stock') or 0) - sum((c.get('stock') or 0) for c in colors)
        if unassigned > 0:
            if len(colors) == 1:
                colors[0] = {**colors[0], "stock": (colors[0].get('stock') or 0) + unassigned}
            else:
                colors.append({"name": "Unassigned", "sku": "", "stock": unassigned})
        for color in colors:
            processed_products.append({
                "Product Name": p.get('name'),
                "Category": p.get('category'),
                "Sub-Category": p.get('sub_category'),
                "Design Group": p.get('design_group'),
                "Color": color.get('name'),
                "SKU": color.get('sku'),
                "Price": p.get('price'),
                "Discount %": p.get('discount_percentage', 0),
                "Stock": color.get('stock', 0),
                "Total Stock": p.get('stock'),
                "Main Material": material,
                "Pocket Compartment": compartments,
                "Laptop Compartment": laptop,
                "Dimension": size
            })

    df = pd.DataFrame(processed_products)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Products Report')
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=priority_bags_products_report.xlsx"}
    )

@api_router.get("/reports/distributors/excel")
async def download_distributors_excel(current_user: User = Depends(get_admin_user)):
    return await download_users_excel(role="distributor")

@api_router.get("/reports/warehouse/excel")
async def download_warehouse_excel(current_user: User = Depends(get_admin_user)):
    return await download_users_excel(role="warehouse")

@api_router.get("/reports/sales/excel")
async def download_sales_excel(current_user: User = Depends(get_admin_user)):
    return await download_users_excel(role="sales")

async def download_users_excel(role: str):
    users = await db.users.find({"role": role}, {"_id": 0, "hashed_password": 0}).to_list(1000)
    if not users:
        raise HTTPException(status_code=404, detail=f"No {role} users found")

    processed_users = []
    for u in users:
        joined_date = u.get('created_at', '')
        if isinstance(joined_date, datetime):
            joined_date = joined_date.strftime("%Y-%m-%d %H:%M:%S")
        elif isinstance(joined_date, str):
            joined_date = joined_date[:19].replace('T', ' ')

        processed_users.append({
            "Party Name": u.get('name', ''),
            "Email": u.get('email', ''),
            "Phone": u.get('phone', ''),
            "City": u.get('city', ''),
            "Joined Date": joined_date
        })

    df = pd.DataFrame(processed_users)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name=f'{role.capitalize()} Report')
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=priority_bags_{role}_report.xlsx"}
    )

@api_router.get("/reports/secondary-sales/excel")
async def download_secondary_sales_excel(current_user: User = Depends(get_admin_user), start: str = None, end: str = None):
    query = {}
    if start or end:
        query["created_at"] = {}
        if start:
            query["created_at"]["$gte"] = start
        if end:
            query["created_at"]["$lte"] = f"{end}T23:59:59.999Z"

    sales = await db.secondary_sales.find(query).sort("created_at", -1).to_list(1000)
    
    if not sales:
        raise HTTPException(status_code=404, detail="No sales found for the selected period")

    processed_sales = []
    for sale in sales:
        for item in sale.get('items', []):
            processed_sales.append({
                "Date": sale.get('created_at', '').isoformat()[:10] if isinstance(sale.get('created_at'), datetime) else str(sale.get('created_at', ''))[:10],
                "Distributor Name": sale.get('distributor_name'),
                "Customer Name": sale.get('customer_name'),
                "Customer Phone": sale.get('customer_phone'),
                "Product Name": item.get('product_name'),
                "Quantity": item.get('quantity'),
                "Unit Price": item.get('price'),
                "Total Price": item.get('quantity', 0) * item.get('price', 0),
                "Sale Total": sale.get('total_amount')
            })

    df = pd.DataFrame(processed_sales)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Secondary Sales')
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=secondary_sales_report.xlsx"}
    )

@api_router.get("/sales/secondary/template")
async def download_secondary_sales_template(current_user: User = Depends(get_current_user)):
    data = {
        'CUSTOMER NAME': ['Alice', 'Bob'],
        'AREA': ['Mumbai', 'Delhi'],
        'DEPARTMENT': ['College Bag', 'Duffle Bag'],
        'ARTICLE NAME': ['Infinity Backpack', 'Classic Duffle'],
        'QUANTITY': [1, 2],
        'UNIT PRICE': [2000, 1500]
    }
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Secondary Sales Import')
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=secondary_sales_import_template.xlsx"}
    )

@api_router.post("/sales/secondary/import")
async def import_secondary_sales_excel(file: UploadFile = File(...), current_user: User = Depends(get_current_user)):
    if current_user.role != "distributor":
        raise HTTPException(status_code=403, detail="Only distributors can import sales")
    
    try:
        content = await file.read()
        df = pd.read_excel(io.BytesIO(content))
        
        # Normalize columns
        cols = {str(c).strip().upper(): c for c in df.columns}
        def get_col(options):
            for opt in options:
                clean = opt.replace(' ', '').upper()
                for k, orig in cols.items():
                    if clean == k.replace(' ', ''): return orig
            return None

        cust_col = get_col(['CUSTOMER NAME', 'CUSTOMER'])
        area_col = get_col(['AREA', 'CUSTOMER AREA', 'LOCATION'])
        dept_col = get_col(['DEPARTMENT', 'SUB CATEGORY', 'CATEGORY'])
        prod_col = get_col(['ARTICLE NAME', 'PRODUCT NAME', 'ITEM NAME'])
        qty_col = get_col(['QUANTITY', 'QTY', 'QTY PER PIECE'])
        price_col = get_col(['UNIT PRICE', 'PRICE', 'RATE', 'AMOUNT'])

        if not all([cust_col, prod_col, qty_col, price_col]):
            raise HTTPException(status_code=400, detail="Missing required columns (Customer Name, Article Name, Qty, Unit Price). Please use the template.")

        success_count = 0
        errors = []

        for _, row in df.iterrows():
            try:
                c_name = str(row.get(cust_col, 'Unknown')).strip()
                c_area = str(row.get(area_col, '')).strip()
                p_cat = str(row.get(dept_col, 'General')).strip()
                p_name = str(row.get(prod_col, '')).strip()
                
                qty_val = row.get(qty_col, 0)
                try: qty = int(float(qty_val))
                except: qty = 0
                
                price_val = row.get(price_col, 0)
                try: price = float(price_val)
                except: price = 0.0

                if qty <= 0 or price < 0: continue
                
                item = SecondarySaleItem(
                    product_id=None,
                    sub_category=p_cat,
                    product_name=p_name,
                    quantity=qty,
                    price=price
                )
                
                sale = SecondarySale(
                    distributor_id=current_user.id,
                    distributor_name=current_user.name,
                    customer_name=c_name,
                    customer_area=c_area,
                    customer_phone=None,
                    items=[item],
                    total_amount=qty * price
                )
                
                await db.secondary_sales.insert_one(sale.model_dump())
                success_count += 1
            except Exception as row_err:
                errors.append(f"Row error: {str(row_err)}")

        return {"message": f"Successfully imported {success_count} sales", "errors": errors}

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Import failed: {str(e)}")
@api_router.post("/feedback")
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

@api_router.get("/admin/feedbacks")
async def get_all_feedbacks(current_user: User = Depends(get_admin_user)):
    feedbacks = await db.feedbacks.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return feedbacks

@api_router.put("/admin/feedbacks/{feedback_id}/read")
async def mark_feedback_read(feedback_id: str, current_user: User = Depends(get_admin_user)):
    await db.feedbacks.update_one({"id": feedback_id}, {"$set": {"is_read": True}})
    return {"message": "Marked as read"}

# Include router

# Interakt WhatsApp API Routes
@api_router.post("/interakt/test")
async def test_interakt_connection(current_user: User = Depends(get_admin_user)):
    """Test if the Interakt API is connected and can send messages."""
    result = interakt_service.test_connection()
    if result.get("ok"):
        return {"success": True, "message": "Interakt is connected!", "details": result}
    else:
        raise HTTPException(status_code=400, detail=result.get("error", "Interakt connection failed"))

@api_router.post("/interakt/notify")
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

@api_router.post("/interakt/broadcast-new-launch")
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
        logging.info(f"📢 Broadcasted New Launch via Interakt to {count} distributors")

    background_tasks.add_task(send_broadcast)
    return {"message": f"New launch broadcast started for {len(distributors)} distributors"}

@api_router.post("/interakt/broadcast-offer")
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
        logging.info(f"📢 Broadcasted Offer via Interakt to {count} distributors")

    background_tasks.add_task(send_broadcast)
    return {"message": f"Offer broadcast started for {len(distributors)} distributors"}

@api_router.get("/interakt/status")
async def interakt_status(current_user: User = Depends(get_admin_user)):
    """Get current Interakt connection status."""
    return {"ok": bool(os.getenv("INTERAKT_API_KEY")), "admin_phone": bool(os.getenv("WHATSAPP_ADMIN_NUMBER"))}

# ── Price Approval Routes ─────────────────────────────────────────────────────

async def send_price_approval_email(approval: PriceApproval):
    sender_email = "Rateapproval@prioritybags.com"
    management_emails_raw = os.environ.get('MANAGEMENT_EMAIL', '')
    recipients = [e.strip() for e in management_emails_raw.split(',') if e.strip()]
    if not recipients or not resend.api_key:
        logging.warning("⚠️ Price approval email skipped — no MANAGEMENT_EMAIL or RESEND_API_KEY")
        return
    discount_pct = round((1 - approval.proposed_amount / approval.original_amount) * 100, 1) if approval.original_amount else 0
    
    item_rows = ""
    if hasattr(approval, 'items_approval') and approval.items_approval:
        item_rows = """
        <h3 style="font-size:14px;color:#374151;margin:20px 0 10px 0;">Item Breakdown</h3>
        <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:12px;">
          <tr style="background:#f3f4f6;">
            <th style="padding:6px;border:1px solid #e5e7eb;text-align:left;">Product</th>
            <th style="padding:6px;border:1px solid #e5e7eb;text-align:right;">Qty</th>
            <th style="padding:6px;border:1px solid #e5e7eb;text-align:right;">Orig MRP</th>
            <th style="padding:6px;border:1px solid #e5e7eb;text-align:right;">New MRP</th>
          </tr>"""
        for item in approval.items_approval:
            item_rows += f"""
          <tr>
            <td style="padding:6px;border:1px solid #e5e7eb;">{item.product_name}</td>
            <td style="padding:6px;border:1px solid #e5e7eb;text-align:right;">{item.quantity}</td>
            <td style="padding:6px;border:1px solid #e5e7eb;text-align:right;">₹{item.original_mrp:,.0f}</td>
            <td style="padding:6px;border:1px solid #e5e7eb;text-align:right;color:#dc2626;font-weight:bold;">₹{item.proposed_mrp:,.0f}</td>
          </tr>"""
        item_rows += "</table>"

    html = f"""<div style="font-family:sans-serif;max-width:600px;margin:auto;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
      <h2 style="color:#1d4ed8;margin-bottom:4px;">Price Approval Request</h2>
      <p style="color:#6b7280;font-size:13px;margin-top:0;">Priority Bags Portal</p>
      <table style="width:100%;border-collapse:collapse;margin:20px 0;">
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:40%;">Salesperson</td><td style="padding:8px 12px;">{approval.salesperson_name}</td></tr>
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Order #</td><td style="padding:8px 12px;">{approval.order_number}</td></tr>
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Distributor</td><td style="padding:8px 12px;">{approval.distributor_name}</td></tr>
        <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Original Amount</td><td style="padding:8px 12px;">₹{approval.original_amount:,.0f}</td></tr>
        <tr><td style="padding:8px 12px;background:#f3f4f6;font-weight:bold;color:#dc2626;">Proposed Amount</td><td style="padding:8px 12px;color:#dc2626;font-weight:bold;">₹{approval.proposed_amount:,.0f} ({discount_pct}% discount)</td></tr>
        {'<tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Reason</td><td style="padding:8px 12px;">' + (approval.reason or '—') + '</td></tr>' if approval.reason else ''}
      </table>
      {item_rows}
      <p style="color:#6b7280;font-size:12px;">Please log in to the Management Dashboard to approve or reject this request.</p>
    </div>"""
    try:
        for recipient in recipients:
            resend.Emails.send({
                "from": sender_email,
                "to": recipient,
                "subject": f"[Approval Required] Price Change for Order #{approval.order_number} — {approval.salesperson_name}",
                "html": html
            })
        logging.info(f"✅ Price approval email sent for order #{approval.order_number}")
    except Exception as e:
        logging.error(f"❌ Failed to send price approval email: {e}")


async def send_price_decision_notifications(approval: dict, decision: str, decided_by: str, rejection_reason: str = None):
    """Notify salesperson via WhatsApp and email when their price request is decided."""
    salesperson_id = approval.get("salesperson_id")
    order_number = approval.get("order_number", "?")
    proposed_amount = approval.get("proposed_amount", 0)
    distributor_name = approval.get("distributor_name", "—")
    salesperson_name = approval.get("salesperson_name", "Sales Rep")

    user = await db.users.find_one({"id": salesperson_id}, {"_id": 0, "phone": 1, "email": 1, "name": 1})
    if not user:
        logging.warning(f"Price decision notification: salesperson {salesperson_id} not found")
        return

    phone = user.get("phone")
    email = user.get("email")

    if decision == "approved":
        approved_amount = approval.get("approved_amount", proposed_amount)
        wa_message = (
            f"Price Approved\n\n"
            f"Your price request for Order #{order_number} has been approved.\n"
            f"Approved Amount: Rs.{approved_amount:,.0f}\n"
            f"Approved by: {decided_by}"
        )
        email_subject = f"Price Approved — Order #{order_number}"
        status_color = "#16a34a"
        status_label = "Approved"
        decision_row = (
            f"<tr><td style='padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:40%;'>Approved Amount</td>"
            f"<td style='padding:8px 12px;color:#16a34a;font-weight:bold;'>&#8377;{proposed_amount:,.0f}</td></tr>"
        )
    else:
        reason_text = rejection_reason or "No reason provided"
        wa_message = (
            f"Price Request Rejected\n\n"
            f"Your price request for Order #{order_number} has been rejected.\n"
            f"Reason: {reason_text}\n"
            f"Decided by: {decided_by}"
        )
        email_subject = f"Price Request Rejected — Order #{order_number}"
        status_color = "#dc2626"
        status_label = "Rejected"
        decision_row = (
            f"<tr><td style='padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:40%;'>Rejection Reason</td>"
            f"<td style='padding:8px 12px;color:#dc2626;'>{reason_text}</td></tr>"
        )

    if phone:
        interakt_service.send_template_message(
            phone=phone,
            template_name="admin_alert",
            body_values=[wa_message]
        )

    sender_email = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
    if email and resend.api_key and sender_email:
        html = f"""
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
          <h2 style="color:{status_color};margin-bottom:4px;">Price Request {status_label}</h2>
          <p style="color:#6b7280;font-size:13px;margin-top:0;">Priority Bags Portal</p>
          <table style="width:100%;border-collapse:collapse;margin:20px 0;">
            <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;width:40%;">Salesperson</td><td style="padding:8px 12px;">{salesperson_name}</td></tr>
            <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Order #</td><td style="padding:8px 12px;">{order_number}</td></tr>
            <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Distributor</td><td style="padding:8px 12px;">{distributor_name}</td></tr>
            <tr><td style="padding:8px 12px;background:#f9fafb;font-weight:bold;color:#374151;">Decided By</td><td style="padding:8px 12px;">{decided_by}</td></tr>
            {decision_row}
          </table>
        </div>"""
        try:
            resend.Emails.send({
                "from": sender_email,
                "to": email,
                "subject": email_subject,
                "html": html
            })
            logging.info(f"Price decision email sent to {email} for order #{order_number}")
        except Exception as e:
            logging.error(f"Failed to send price decision email: {e}")


@api_router.post("/price-approvals", response_model=PriceApproval)
async def request_price_approval(
    data: PriceApprovalCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_sales_user)
):
    order = await db.orders.find_one({"id": data.order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if data.proposed_amount <= 0:
        raise HTTPException(status_code=400, detail="Proposed amount must be greater than 0")
    if data.proposed_amount >= order["total_amount"]:
        raise HTTPException(status_code=400, detail="Proposed amount must be less than the original amount")

    existing = await db.price_approvals.find_one({"order_id": data.order_id, "status": "processing"})
    if existing:
        raise HTTPException(status_code=400, detail="A processing approval already exists for this order")

    order_items = order.get("items", [])
    total_quantity = sum(item.get("quantity", 0) for item in order_items)

    approval = PriceApproval(
        order_id=data.order_id,
        order_number=order["order_number"],
        distributor_id=order["user_id"],
        distributor_name=order["user_name"],
        salesperson_id=current_user.id,
        salesperson_name=current_user.name,
        salesperson_zone=getattr(current_user, "zone", None),
        original_amount=order["total_amount"],
        proposed_amount=data.proposed_amount,
        items=order_items,
        items_approval=data.items_approval,
        total_quantity=total_quantity,
        reason=data.reason
    )
    doc = approval.model_dump()
    doc["requested_at"] = doc["requested_at"].isoformat()
    await db.price_approvals.insert_one(doc)
    background_tasks.add_task(send_price_approval_email, approval)
    return approval


@api_router.get("/price-approvals")
async def list_price_approvals(
    status: Optional[str] = None,
    current_user: User = Depends(get_management_user)
):
    query = {}
    if status:
        query["status"] = status
    approvals = await db.price_approvals.find(query, {"_id": 0}).sort("requested_at", -1).to_list(200)
    return approvals


@api_router.get("/price-approvals/my")
async def my_price_approvals(current_user: User = Depends(get_sales_user)):
    approvals = await db.price_approvals.find(
        {"salesperson_id": current_user.id}, {"_id": 0}
    ).sort("requested_at", -1).to_list(100)
    return approvals


@api_router.post("/price-approvals/{approval_id}/approve")
async def approve_price(
    approval_id: str,
    data: Optional[PriceApprovalDecision] = None,
    background_tasks: BackgroundTasks = BackgroundTasks(),
    current_user: User = Depends(get_management_user)
):
    approval = await db.price_approvals.find_one({"id": approval_id}, {"_id": 0})
    if not approval:
        raise HTTPException(status_code=404, detail="Approval request not found")
    if approval["status"] != "processing":
        raise HTTPException(status_code=400, detail="This request has already been decided")

    now = datetime.now(timezone.utc).isoformat()
    final_amount = data.custom_amount if data and data.custom_amount else approval["proposed_amount"]
    
    await db.price_approvals.update_one(
        {"id": approval_id},
        {"$set": {
            "status": "approved", 
            "decided_at": now, 
            "decided_by": current_user.name,
            "approved_amount": final_amount # Keep track of what was actually approved
        }}
    )
    await db.orders.update_one(
        {"id": approval["order_id"]},
        {"$set": {"total_amount": final_amount}}
    )
    background_tasks.add_task(send_price_decision_notifications, dict(approval), "approved", current_user.name)
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "price_approved",
        "target_id": approval_id,
        "order_id": approval["order_id"],
        "proposed_amount": approval["proposed_amount"],
        "approved_amount": final_amount,
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {"message": "Price approved and order updated"}


@api_router.post("/price-approvals/{approval_id}/reject")
async def reject_price(
    approval_id: str,
    data: PriceApprovalDecision,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_management_user)
):
    approval = await db.price_approvals.find_one({"id": approval_id}, {"_id": 0})
    if not approval:
        raise HTTPException(status_code=404, detail="Approval request not found")
    if approval["status"] != "processing":
        raise HTTPException(status_code=400, detail="This request has already been decided")

    now = datetime.now(timezone.utc).isoformat()
    await db.price_approvals.update_one(
        {"id": approval_id},
        {"$set": {"status": "rejected", "decided_at": now, "decided_by": current_user.name, "rejection_reason": data.rejection_reason}}
    )
    background_tasks.add_task(send_price_decision_notifications, dict(approval), "rejected", current_user.name, data.rejection_reason)
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "action": "price_rejected",
        "target_id": approval_id,
        "order_id": approval["order_id"],
        "proposed_amount": approval["proposed_amount"],
        "rejection_reason": data.rejection_reason,
        "performed_by": current_user.id,
        "performed_by_name": current_user.name,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {"message": "Price request rejected"}


# ── Management Dashboard Data Routes ─────────────────────────────────────────

@api_router.get("/management/dashboard")
async def management_dashboard(current_user: User = Depends(get_management_user)):
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    orders = await db.orders.find({}, {"_id": 0, "total_amount": 1, "status": 1, "created_at": 1, "user_id": 1}).to_list(5000)

    month_orders = [o for o in orders if o.get("created_at") and (
        datetime.fromisoformat(o["created_at"].replace("Z", "+00:00")) if isinstance(o["created_at"], str)
        else o["created_at"].replace(tzinfo=timezone.utc)
    ) >= month_start]

    active_distributor_ids = {o["user_id"] for o in month_orders}
    total_gmv = sum(o["total_amount"] for o in month_orders if o["status"] in ["confirmed", "shipped"])
    avg_order_value = total_gmv / len(month_orders) if month_orders else 0

    processing_approvals = await db.price_approvals.count_documents({"status": "processing"})

    status_counts = {}
    for o in orders:
        status_counts[o["status"]] = status_counts.get(o["status"], 0) + 1

    return {
        "total_gmv_month": round(total_gmv, 2),
        "active_distributors_month": len(active_distributor_ids),
        "avg_order_value": round(avg_order_value, 2),
        "processing_approvals": processing_approvals,
        "order_status_counts": status_counts,
    }


@api_router.get("/management/salesperson-performance")
async def salesperson_performance(current_user: User = Depends(get_management_user)):
    orders = await db.orders.find(
        {"status": {"$in": ["confirmed", "shipped"]}},
        {"_id": 0, "confirmed_by": 1, "total_amount": 1, "created_at": 1}
    ).to_list(5000)

    sales_users = await db.users.find({"role": "sales"}, {"_id": 0, "id": 1, "name": 1, "zone": 1}).to_list(100)
    name_map = {u["id"]: u["name"] for u in sales_users}
    zone_map = {u["id"]: u.get("zone", "") for u in sales_users}

    perf = {}
    for o in orders:
        sp = o.get("confirmed_by") or "Unassigned"
        display = name_map.get(sp, sp)
        if display not in perf:
            perf[display] = {"name": display, "zone": zone_map.get(sp, ""), "orders": 0, "gmv": 0}
        perf[display]["orders"] += 1
        perf[display]["gmv"] += o["total_amount"]

    result = sorted(perf.values(), key=lambda x: x["gmv"], reverse=True)
    for r in result:
        r["gmv"] = round(r["gmv"], 2)
    return result


@api_router.get("/management/order-trend")
async def order_trend(current_user: User = Depends(get_management_user)):
    from collections import defaultdict
    from datetime import timedelta
    now = datetime.now(timezone.utc)
    thirty_days_ago = now - timedelta(days=30)
    orders = await db.orders.find(
        {},
        {"_id": 0, "created_at": 1, "total_amount": 1}
    ).to_list(5000)
    # Filter in Python to handle both datetime and ISO-string stored values
    def _ts(v):
        if isinstance(v, str):
            return datetime.fromisoformat(v.replace("Z", "+00:00"))
        return v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v
    orders = [o for o in orders if o.get("created_at") and _ts(o["created_at"]) >= thirty_days_ago]

    daily = defaultdict(lambda: {"orders": 0, "gmv": 0})
    for o in orders:
        try:
            dt = datetime.fromisoformat(o["created_at"].replace("Z", "+00:00")) if isinstance(o["created_at"], str) else o["created_at"]
            day = dt.strftime("%d %b")
            daily[day]["orders"] += 1
            daily[day]["gmv"] += o["total_amount"]
        except Exception:
            continue

    sorted_days = sorted(daily.items(), key=lambda x: datetime.strptime(x[0], "%d %b"))
    return [{"date": k, "orders": v["orders"], "gmv": round(v["gmv"], 2)} for k, v in sorted_days]


@api_router.get("/management/top-products")
async def top_products(current_user: User = Depends(get_management_user)):
    from collections import defaultdict
    orders = await db.orders.find(
        {"status": {"$in": ["confirmed", "shipped"]}},
        {"_id": 0, "items": 1}
    ).to_list(5000)

    product_sales = defaultdict(lambda: {"units": 0, "revenue": 0})
    for order in orders:
        for item in (order.get("items") or []):
            name = item.get("product_name") or "Unknown"
            product_sales[name]["units"] += item.get("quantity", 0)
            product_sales[name]["revenue"] += item.get("price", 0) * item.get("quantity", 0)

    top = sorted(product_sales.items(), key=lambda x: x[1]["units"], reverse=True)[:10]
    return [{"name": k, "units": v["units"], "revenue": round(v["revenue"], 2)} for k, v in top]


@api_router.get("/management/top-distributors")
async def top_distributors(current_user: User = Depends(get_management_user)):
    from collections import defaultdict
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    all_orders = await db.orders.find(
        {"status": {"$in": ["confirmed", "shipped"]}},
        {"_id": 0, "user_name": 1, "total_amount": 1, "created_at": 1}
    ).to_list(5000)
    def _ts(v):
        if isinstance(v, str):
            return datetime.fromisoformat(v.replace("Z", "+00:00"))
        return v.replace(tzinfo=timezone.utc) if v.tzinfo is None else v
    orders = [o for o in all_orders if o.get("created_at") and _ts(o["created_at"]) >= month_start]

    dist_map = defaultdict(lambda: {"orders": 0, "gmv": 0})
    for o in orders:
        name = o.get("user_name", "Unknown")
        dist_map[name]["orders"] += 1
        dist_map[name]["gmv"] += o["total_amount"]

    top = sorted(dist_map.items(), key=lambda x: x[1]["gmv"], reverse=True)[:10]
    return [{"name": k, "orders": v["orders"], "gmv": round(v["gmv"], 2)} for k, v in top]


app.include_router(api_router)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "http://localhost:5173,https://prioritybags.com,https://www.prioritybags.com").split(","),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-Requested-With"],
)


# Scheduler Init
scheduler = AsyncIOScheduler()

# Track the last processed email time to prevent re-processing old stock files
last_processed_email_time = None

async def fetch_and_update_stock_from_email():
    global last_processed_email_time
    """Background task to fetch stock file from email and update DB directly."""
    email_user = os.environ.get('EMAIL_USER_STOCK')
    email_pass = os.environ.get('EMAIL_PASS_STOCK')
    imap_server = os.environ.get('EMAIL_IMAP_SERVER', 'outlook.office365.com')
    subject_keyword = os.environ.get('EMAIL_SUBJECT_KEYWORD', 'Stock Update')
    
    if not email_user or not email_pass:
        logging.warning("⚠️ Stock Automation Skipped: Missing EMAIL_USER_STOCK or EMAIL_PASS_STOCK env vars")
        return

    try:
        logging.info("📧 Checking for Stock Update Emails...")
        mail = imaplib.IMAP4_SSL(imap_server)
        mail.login(email_user, email_pass)
        mail.select("inbox")

        today = datetime.now(timezone.utc).strftime("%d-%b-%Y")
        try:
            status, messages = mail.search(None, f'(SUBJECT "{subject_keyword}" SINCE "{today}")')
        except:
            # Fallback for different IMAP implementations
            status, messages = mail.search(None, f'(SUBJECT "{subject_keyword}")')

        if not messages or not messages[0]:
            logging.info("ℹ️ No stock emails found.")
            mail.logout()
            return

        # Get the latest email
        email_ids = messages[0].split()
        latest_email_id = email_ids[-1]
        res, msg_data = mail.fetch(latest_email_id, "(RFC822)")
        
        file_content = None

        for response_part in msg_data:
            if isinstance(response_part, tuple):
                msg = email.message_from_bytes(response_part[1])
                email_date_str = msg.get("Date")
                
                # Parse Email Date
                try:
                    email_dt = email.utils.parsedate_to_datetime(email_date_str)
                except Exception as e:
                    logging.warning(f"⚠️ Could not parse email date: {email_date_str}")
                    email_dt = datetime.now(timezone.utc)

                # Check if this email is newer than the last one we processed
                if last_processed_email_time and email_dt <= last_processed_email_time:
                    logging.info(f"ℹ️ Skipping old email from {email_dt} (Last processed: {last_processed_email_time})")
                    mail.logout()
                    return
                
                logging.info(f"✅ Found New Stock Email from {email_dt}")

                for part in msg.walk():
                    if part.get_content_maintype() == 'multipart': continue
                    if part.get('Content-Disposition') is None: continue
                    
                    filename = part.get_filename()
                    if filename and filename.endswith('.xlsx'):
                        file_content = part.get_payload(decode=True)
                        logging.info(f"   📎 Found Attachment: {filename}")
                        break
        
        mail.logout()

        if file_content:
            try:
                logging.info("📄 Processing Excel content...")
                df = pd.read_excel(io.BytesIO(file_content))
                
                # Use the shared, robust logic
                result = await process_stock_dataframe(df, admin_email=os.environ.get('SENDGRID_TO_EMAIL')) # Default admin email
                
                logging.info(f"🚀 Cloud Automation: {result.get('message')}")
                last_processed_email_time = email_dt
                
            except Exception as e:
                    import traceback
                    logging.error(f"❌ Failed to process Excel: {e}\n{traceback.format_exc()}")

    except Exception as e:
        logging.error(f"❌ Email Check Failed: {e}")

# Check every hour
scheduler.add_job(fetch_and_update_stock_from_email, 'interval', minutes=5)

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("startup")
async def start_email_scheduler():
    # Scheduler moved to the first startup function, or kept here if separated by design
    # But since user wants to combine:
    scheduler.start()
    logging.info("⏰ Background Schedulers Running!")

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
    scheduler.shutdown()

@app.get("/privacy", tags=["Public"])
async def privacy_policy():
    """Returns a simple HTML Privacy Policy for Meta App Verification"""
    from fastapi.responses import HTMLResponse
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

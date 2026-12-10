import uuid
from datetime import datetime, timezone
from typing import List, Optional, Any
from pydantic import BaseModel, Field, ConfigDict, EmailStr, field_validator


def _validate_password_strength(v: str) -> str:
    if len(v) < 8:
        raise ValueError("Password must be at least 8 characters")
    if not any(c.isdigit() for c in v):
        raise ValueError("Password must contain at least one number")
    return v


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
    password_text: Optional[str] = None  # no longer filled: passwords are stored only as hashes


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
    sku: Optional[str] = None  # the colour's ERP item code: tells same-name colours apart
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
    item_edit_remarks: Optional[List[dict]] = Field(default_factory=list)


class InvoiceSyncItem(BaseModel):
    product_id: Optional[str] = None
    product_name: Optional[str] = None
    color: Optional[str] = "Standard"
    sku: Optional[str] = None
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
    # Generated once per checkout by the browser; a resubmission returns the same order.
    request_id: Optional[str] = Field(default=None, max_length=64)


class Feedback(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    user_name: str
    user_email: Optional[str] = None
    product_id: str
    product_name: str
    feedback_text: str
    audio_url: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    is_read: bool = False
    distributor_unread: bool = False
    replies: List[dict] = Field(default_factory=list)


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


class ForgotPasswordRequest(BaseModel):
    identifier: str  # email or username


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def password_strength(cls, v):
        return _validate_password_strength(v)


class SyncFolderRequest(BaseModel):
    folder_path: str

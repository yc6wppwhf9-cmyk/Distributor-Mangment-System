import os
import logging
from pathlib import Path
from dotenv import load_dotenv
from cryptography.fernet import Fernet
import cloudinary
import resend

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

_RESET_TOKEN_EXPIRE_MINUTES = 30

# Cloudinary Configuration
cloudinary.config(
    cloud_name=os.environ.get('CLOUDINARY_CLOUD_NAME'),
    api_key=os.environ.get('CLOUDINARY_API_KEY'),
    api_secret=os.environ.get('CLOUDINARY_API_SECRET'),
    secure=True
)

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
COLOR_MAP = COLOR_CODE_MAP  # Alias for backward compatibility in stock processing
COMMON_COLORS = [c.upper() for c in set(COLOR_CODE_MAP.values())]  # List of full color names for suffix matching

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

    return "#94A3B8"  # Default slate


# File type/size constants
_ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
_ALLOWED_EXCEL_TYPES = {
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-excel",
    "application/octet-stream",
}
_ALLOWED_ZIP_TYPES = {"application/zip", "application/x-zip-compressed", "application/octet-stream"}
_MAX_IMAGE_SIZE = 10 * 1024 * 1024   # 10 MB
_MAX_EXCEL_SIZE = 10 * 1024 * 1024   # 10 MB
_MAX_ZIP_SIZE   = 200 * 1024 * 1024  # 200 MB (bulk zip is larger by design)


def _validate_upload(content: bytes, allowed_types: set, max_size: int, content_type: str):
    from fastapi import HTTPException
    if len(content) > max_size:
        raise HTTPException(status_code=413, detail=f"File too large. Maximum allowed size is {max_size // (1024*1024)} MB.")
    if content_type not in allowed_types:
        raise HTTPException(status_code=415, detail=f"Unsupported file type '{content_type}'. Allowed: {', '.join(allowed_types)}")

from datetime import datetime, timezone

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

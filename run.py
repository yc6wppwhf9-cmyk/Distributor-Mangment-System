import sys
import os

# Add the repo root to sys.path so that 'backend' is importable as a package
# when Render's root directory is set to backend/
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.main import app  # noqa: E402 — path must be set first

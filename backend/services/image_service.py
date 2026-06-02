import os
import logging
import uuid
import asyncio
import zipfile
import shutil

import cloudinary.uploader

from ..config import UPLOAD_DIR
from ..database import db
from ..interakt_service import interakt_service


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

    logging.info(f"Resolving images for: {path_str}")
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
                        logging.info(f"   Google Drive link detected, using direct URL: {url_to_fetch}")

                resp = requests.get(url_to_fetch, headers={'User-Agent': 'Mozilla/5.0'}, timeout=15)
                if resp.status_code == 200:
                    # Check if it's actually an image or just a login/HTML page
                    content_type = resp.headers.get('Content-Type', '')
                    if 'text/html' in content_type:
                        logging.warning(f"   [HTTP] Received HTML instead of image. Check if Google Drive file is public.")
                        continue

                    url = await single_upload(resp.content, p.split('/')[-1].split('?')[0] or "downloaded_image.jpg")
                    results.append(url)
                    logging.info(f"   Fetched HTTP: {url}")
                else:
                    logging.error(f"   [HTTP] Failed to fetch {url_to_fetch}: {resp.status_code}")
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
                            logging.warning(f"   [LOCAL] Path NOT found: {local_path}")
                            continue

                    # Log accessibility
                    try:
                        local_path.lstat()
                    except PermissionError:
                        logging.error(f"   [LOCAL] Permission Denied: {local_path}")
                        continue

                    if local_path.is_file():
                        logging.info(f"   [LOCAL] File detected: {local_path.name}")
                        with open(local_path, "rb") as f:
                            url = await single_upload(f.read(), local_path.name)
                            results.append(url)
                            logging.info(f"   [LOCAL] Upload successful: {url}")
                    elif local_path.is_dir():
                        logging.info(f"   [LOCAL] Directory detected, scanning recursively...")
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
                                    logging.error(f"      Failed to read {img_f.name}: {e}")

                        logging.info(f"   [LOCAL] Total images retrieved: {found_count}")
                except Exception as access_err:
                    logging.error(f"   [LOCAL] System error accessing {p}: {access_err}")
        except Exception as e:
            logging.error(f"   Error resolving path {p}: {e}")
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
            logging.info(f"Deleted Cloudinary image: {public_id}")
    except Exception as e:
        logging.error(f"Failed to delete Cloudinary image {url}: {e}")


async def background_process_bulk_upload(zip_path, extract_path, original_filename=None):
    try:
        # 1. Extract — guard against Zip Slip path traversal
        try:
            abs_extract = os.path.abspath(extract_path)
            with zipfile.ZipFile(zip_path, 'r') as zip_ref:
                for member in zip_ref.infolist():
                    dest = os.path.abspath(os.path.join(abs_extract, member.filename))
                    if not dest.startswith(abs_extract + os.sep) and dest != abs_extract:
                        logging.error(f"Zip Slip attempt blocked: {member.filename}")
                        raise ValueError(f"Unsafe zip entry: {member.filename}")
                zip_ref.extractall(extract_path)
        except zipfile.BadZipFile:
            logging.error("Invalid Zip File in Background Task")
            return
        except ValueError:
            logging.error("Zip extraction aborted due to path traversal attempt")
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

        from pathlib import Path as _Path
        # Iterate all directories recursively
        for root, dirs, files in os.walk(extract_path):
            folder_name = os.path.basename(root)

            # Determine match target
            clean_folder = folder_name.strip().upper()

            # Special Handling for Root Directory (Use Zip Filename)
            if root == str(extract_path):
                if original_filename:
                    clean_folder = _Path(original_filename).stem.strip().upper()
                else:
                    continue  # Skip root if no filename context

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
                    logging.info(f"Skipping '{folder_name}' - Product '{matched_product.get('name')}' already has images.")
                    continue

                logging.info(f"Matched '{clean_folder}' -> Product '{matched_product.get('name')}'")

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
                f"Bulk Asset Upload Complete!\nSource: {original_filename or 'Zip'}\nUpdated: {updated_count}\nErrors: {len(errors)}"
            )
        except Exception as e:
            logging.error(f"Failed to send Interakt notification: {e}")

    except Exception as e:
        logging.error(f"Bulk Upload Failed: {e}")
    finally:
        # Cleanup Validation
        if os.path.exists(zip_path):
            try: os.remove(zip_path)
            except: pass
        if os.path.exists(extract_path):
            try: shutil.rmtree(extract_path)
            except: pass


async def background_sync_local_folder(folder_path):
    try:
        logging.info(f"Starting Local Sync for: {folder_path}")
        if not os.path.exists(folder_path):
            logging.error(f"Path not found: {folder_path}")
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
                    logging.info(f"Skipping '{folder_name}' - Product already has images.")
                    continue

                logging.info(f"Matched '{clean_folder}' -> Product '{matched_product.get('name')}'")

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
                f"Local Sync Complete!\nPath: {folder_path}\nUpdated: {updated_count}\nErrors: {len(errors)}"
            )
        except Exception as e:
            logging.error(f"Failed to send Interakt notification: {e}")

    except Exception as e:
        logging.error(f"Local Sync Error: {e}")

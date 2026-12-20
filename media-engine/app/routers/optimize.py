import io
import json
import logging
import re
import secrets
import time
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Header
from fastapi.concurrency import run_in_threadpool
from typing import Optional

from app.config import settings
from app.models import OptimizeResponse
from app.services.detector import get_image_info, is_animated
from app.services.image import optimize as process_image
from app.services.storage import upload, is_configured as r2_configured

logger = logging.getLogger("media-engine")
router = APIRouter()

ALLOWED_FOLDER_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,32}$")


def _require_internal_token(x_internal_token: str) -> None:
    """Guard for internal endpoints. Enforces token with constant-time comparison."""
    token = settings.MEDIA_ENGINE_TOKEN
    # In production, MEDIA_ENGINE_TOKEN is strictly required to prevent unauthorized uploads
    if not settings.DEBUG:
        if not token:
            logger.error("MEDIA_ENGINE_TOKEN is not configured in production. Rejecting request.")
            raise HTTPException(status_code=401, detail="Internal authentication token not configured")
        if not x_internal_token or not secrets.compare_digest(x_internal_token, token):
            raise HTTPException(status_code=401, detail="Unauthorized")
    else:
        # In debug mode, if token is set, enforce it
        if token and (not x_internal_token or not secrets.compare_digest(x_internal_token, token)):
            raise HTTPException(status_code=401, detail="Unauthorized")


@router.post("/internal/optimize", response_model=OptimizeResponse)
async def optimize(
    image: UploadFile = File(...),
    folder: str = Form("general"),
    max_width: int = Form(1200, ge=16, le=4096),
    quality: int = Form(80, ge=1, le=100),
    keep_animation: bool = Form(True),
    crop: Optional[str] = Form(default=None),
    x_internal_token: str = Header(default=""),
):
    """
    Optimize an image and upload it to R2.

    - Detects animation (GIF/WebP animado)
    - Resizes proportionally to fit within max_width
    - Converts to WebP (static or animated)
    - Uploads to Cloudflare R2
    - Returns public URL
    """
    start = time.time()

    # Internal auth guard (strictly enforced in production)
    _require_internal_token(x_internal_token)

    # Sanitize folder parameter to prevent path traversal in S3/R2 keys
    clean_folder = folder.strip().lower()
    if not ALLOWED_FOLDER_PATTERN.match(clean_folder):
        clean_folder = "general"

    # Read the file in chunks so oversized payloads cannot OOM the worker
    max_bytes = 5 * 1024 * 1024
    chunks: list[bytes] = []
    original_size = 0
    while True:
        chunk = await image.read(64 * 1024)
        if not chunk:
            break
        original_size += len(chunk)
        if original_size > max_bytes:
            raise HTTPException(status_code=413, detail="File exceeds 5MB limit")
        chunks.append(chunk)
    file_bytes = b"".join(chunks)

    if original_size == 0:
        raise HTTPException(status_code=400, detail="Empty file")

    # Validate MIME type (or infer from magic bytes when sent as octet-stream)
    allowed_mimes = ("image/jpeg", "image/png", "image/webp", "image/gif")
    if image.content_type not in allowed_mimes:
        if image.content_type in (None, "", "application/octet-stream"):
            info = get_image_info(file_bytes)
            if info.get("format") not in ("JPEG", "PNG", "WEBP", "GIF"):
                raise HTTPException(status_code=400, detail=f"Unsupported format: {image.content_type}")
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported format: {image.content_type}")

    # Parse optional crop payload safely
    parsed_crop: Optional[dict] = None
    if crop:
        try:
            raw_crop = json.loads(crop)
            if isinstance(raw_crop, dict):
                parsed_crop = {
                    "x": max(0.0, min(1.0, float(raw_crop.get("x", 0.0)))),
                    "y": max(0.0, min(1.0, float(raw_crop.get("y", 0.0)))),
                    "width": max(0.01, min(1.0, float(raw_crop.get("width", 1.0)))),
                    "height": max(0.01, min(1.0, float(raw_crop.get("height", 1.0)))),
                    "rotation": int(raw_crop.get("rotation", 0) or 0) % 360,
                    "flip_h": bool(raw_crop.get("flipH", raw_crop.get("flip_h", False))),
                    "flip_v": bool(raw_crop.get("flipV", raw_crop.get("flip_v", False))),
                    "output_width": int(raw_crop["outputWidth"]) if raw_crop.get("outputWidth") else None,
                    "output_height": int(raw_crop["outputHeight"]) if raw_crop.get("outputHeight") else None,
                }
        except (ValueError, TypeError):
            parsed_crop = None

    # Process the image off the event loop (CPU-bound Pillow work)
    try:
        result = await run_in_threadpool(
            process_image,
            file_bytes,
            max_width=max_width,
            quality=quality,
            keep_animation=keep_animation,
            crop=parsed_crop,
        )
    except Exception as e:
        logger.error(f"Image processing failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Image processing error")

    # Upload to R2 off the event loop (blocking boto3 call)
    buffer = result["buffer"]
    animated = result["animated"]
    fmt = result["format"]

    content_type = "image/webp"

    try:
        storage_result = await run_in_threadpool(upload, buffer, clean_folder, content_type)
    except RuntimeError as e:
        logger.warning(f"R2 upload failed (fallback considered): {e}", exc_info=True)
        raise HTTPException(status_code=502, detail="Storage upload failed")
    except Exception as e:
        logger.error(f"R2 upload error: {e}", exc_info=True)
        raise HTTPException(status_code=502, detail="Storage upload failed")

    # Tag animated WebP URLs so downstream plan gates and cropper detect animation
    if animated and "animated=" not in storage_result:
        sep = "&" if "?" in storage_result else "?"
        storage_result = f"{storage_result}{sep}animated=true"

    elapsed = round((time.time() - start) * 1000, 1)

    logger.info(
        f"[Optimize] {image.filename or 'unknown'}: "
        f"{original_size / 1024:.1f}KB → {len(buffer) / 1024:.1f}KB "
        f"({result['reduction_pct']}% reduction) "
        f"| {'animated' if animated else 'static'} {fmt} "
        f"| {elapsed}ms"
    )

    return OptimizeResponse(
        status="ok",
        url=storage_result,
        format=fmt,
        size_bytes=len(buffer),
        original_size_bytes=original_size,
        width=result["width"],
        height=result["height"],
        animated=animated,
    )


@router.get("/internal/optimize/health")
async def optimize_health(x_internal_token: str = Header(default="")):
    """Health check with R2 status."""
    _require_internal_token(x_internal_token)
    return {
        "status": "ok",
        "r2_configured": r2_configured(),
    }

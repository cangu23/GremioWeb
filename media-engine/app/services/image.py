import io
from PIL import Image

from app.config import settings
from app.services.detector import is_animated, get_frame_count, get_image_info


def _apply_crop_and_transforms(
    frame: Image.Image,
    crop: dict,
    max_width: int = 1920,
) -> Image.Image:
    """Apply flips, rotation, normalized crop box [0..1], and optional target resize."""
    if crop.get("flip_h"):
        frame = frame.transpose(Image.FLIP_LEFT_RIGHT)
    if crop.get("flip_v"):
        frame = frame.transpose(Image.FLIP_TOP_BOTTOM)

    rotation = int(crop.get("rotation", 0) or 0) % 360
    if rotation:
        # Pillow rotate() is counter-clockwise; negate to match CSS clockwise degrees
        frame = frame.rotate(-rotation, expand=True)

    w, h = frame.size
    nx = max(0.0, min(1.0, float(crop.get("x", 0.0))))
    ny = max(0.0, min(1.0, float(crop.get("y", 0.0))))
    nw = max(0.01, min(1.0 - nx, float(crop.get("width", 1.0))))
    nh = max(0.01, min(1.0 - ny, float(crop.get("height", 1.0))))

    left = max(0, min(w - 1, int(round(nx * w))))
    top = max(0, min(h - 1, int(round(ny * h))))
    right = max(left + 1, min(w, int(round((nx + nw) * w))))
    bottom = max(top + 1, min(h, int(round((ny + nh) * h))))
    frame = frame.crop((left, top, right, bottom))

    out_w = crop.get("output_width")
    out_h = crop.get("output_height")
    if out_w and out_h:
        ow = int(out_w)
        oh = int(out_h)
        if ow > 0 and oh > 0:
            cap = min(max_width, 1920)
            if ow > cap or oh > cap:
                ratio = min(cap / ow, cap / oh)
                ow = max(1, int(round(ow * ratio)))
                oh = max(1, int(round(oh * ratio)))
            frame = frame.resize((ow, oh), Image.LANCZOS)
    elif frame.width > max_width or frame.height > max_width:
        ratio = min(max_width / frame.width, max_width / frame.height)
        frame = frame.resize(
            (max(1, int(round(frame.width * ratio))), max(1, int(round(frame.height * ratio)))),
            Image.LANCZOS,
        )

    return frame


def compress_static(
    file_bytes: bytes,
    max_width: int = 1200,
    quality: int = 80,
    crop: dict | None = None,
) -> tuple[bytes, str, int, int]:
    """
    Process a static image:
    1. Apply optional crop/rotation/flip
    2. Resize proportionally to fit within max_width (downscale only)
    3. Convert to WebP with specified quality
    Returns (buffer, format, width, height)
    """
    img = Image.open(io.BytesIO(file_bytes))

    # Convert RGBA/PA to RGB if needed (WebP supports alpha, but cleaner to handle)
    if img.mode in ("P", "PA"):
        img = img.convert("RGBA")
    elif img.mode == "CMYK":
        img = img.convert("RGB")

    if crop:
        img = _apply_crop_and_transforms(img, crop, max_width=max_width)
    else:
        # Resize: fit inside max_width square preserving aspect ratio
        original_w, original_h = img.size
        if original_w > max_width or original_h > max_width:
            ratio = min(max_width / original_w, max_width / original_h)
            new_w = int(original_w * ratio)
            new_h = int(original_h * ratio)
            img = img.resize((new_w, new_h), Image.LANCZOS)

    # Save as WebP (lossy compression, alpha channel preserved automatically)
    buf = io.BytesIO()
    save_kwargs: dict = {"format": "WEBP", "quality": quality, "lossless": False}

    img.save(buf, **save_kwargs)
    buf.seek(0)

    return buf.getvalue(), "webp", img.width, img.height


def compress_animated(
    file_bytes: bytes,
    max_width: int = 800,
    quality: int = 70,
    crop: dict | None = None,
) -> tuple[bytes, str, int, int]:
    """
    Process an animated image (GIF/WebP):
    1. Extract all frames
    2. Apply optional crop/rotation/flip or resize proportionally
    3. Save as Animated WebP (loop=0)
    Returns (buffer, format, width, height)
    """
    img = Image.open(io.BytesIO(file_bytes))

    # Get original size
    original_w, original_h = img.size
    if original_w > max_width or original_h > max_width:
        ratio = min(max_width / original_w, max_width / original_h)
        new_w = int(original_w * ratio)
        new_h = int(original_h * ratio)
    else:
        new_w, new_h = original_w, original_h

    # Extract and resize/crop all frames
    frames = []
    durations = []
    try:
        while True:
            # Convert to RGBA for consistency
            frame = img.convert("RGBA")
            if crop:
                frame = _apply_crop_and_transforms(frame, crop, max_width=max_width)
            elif new_w != original_w or new_h != original_h:
                frame = frame.resize((new_w, new_h), Image.LANCZOS)
            frames.append(frame)
            # Get frame duration in ms (Pillow stores in centiseconds for GIF)
            try:
                duration = img.info.get("duration", 50)
                # GIF stores duration in centiseconds (cs) → convert to ms
                if img.format == "GIF" and duration < 100:
                    duration = duration * 10
                durations.append(max(duration, 20))  # minimum 20ms
            except Exception:
                durations.append(50)

            img.seek(img.tell() + 1)
    except EOFError:
        pass  # End of frames

    if len(frames) <= 1:
        # Fallback: process as static
        return compress_static(file_bytes, max_width, quality, crop=crop)

    final_w, final_h = frames[0].size

    # Save as Animated WebP
    buf = io.BytesIO()
    frames[0].save(
        buf,
        format="WEBP",
        save_all=True,
        append_images=frames[1:],
        duration=durations,
        loop=0,  # Infinite loop
        quality=quality,
        lossless=False,
    )
    buf.seek(0)

    return buf.getvalue(), "webp", final_w, final_h


def optimize(
    file_bytes: bytes,
    max_width: int = 1200,
    quality: int = 80,
    keep_animation: bool = True,
    crop: dict | None = None,
) -> dict:
    """
    Main optimization entry point.
    Detects animation and dispatches to the appropriate processor.
    Returns dict with: buffer, format, width, height, animated, original_size, compressed_size
    """
    info = get_image_info(file_bytes)
    original_size = len(file_bytes)

    if info.get("animated") and keep_animation:
        # Process as animated
        anim_quality = settings.WEBP_QUALITY_ANIMATED
        anim_max_width = min(max_width, settings.MAX_GIF_DIMENSION)
        buffer, fmt, w, h = compress_animated(file_bytes, anim_max_width, anim_quality, crop=crop)
        animated = True
    else:
        # Process as static
        buffer, fmt, w, h = compress_static(file_bytes, max_width, quality, crop=crop)
        animated = False

    compressed_size = len(buffer)

    return {
        "buffer": buffer,
        "format": fmt,
        "width": w,
        "height": h,
        "animated": animated,
        "original_size_bytes": original_size,
        "compressed_size_bytes": compressed_size,
        "reduction_pct": round((1 - compressed_size / original_size) * 100, 1) if original_size > 0 else 0,
    }

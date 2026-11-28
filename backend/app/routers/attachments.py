"""Chart screenshot / image attachment upload and deletion router."""

from __future__ import annotations

from pathlib import Path
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.database import get_db, get_uploads_dir
from app.models import Attachment, Message, Trade, utcnow
from app.schemas import AttachmentOut
from app.services.serializers import serialize_attachment

router = APIRouter(prefix="/attachments", tags=["attachments"])

ALLOWED_MIME_TYPES: dict[str, str] = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
MAX_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB


@router.post("", response_model=AttachmentOut, status_code=status.HTTP_201_CREATED)
async def upload_attachment(
    file: UploadFile = File(...),
    message_id: Optional[int] = Form(default=None),
    trade_id: Optional[int] = Form(default=None),
    db: Session = Depends(get_db),
) -> AttachmentOut:
    mime = (file.content_type or "").lower()
    if mime not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{mime}'. Allowed: {', '.join(sorted(ALLOWED_MIME_TYPES))}",
        )

    if message_id is not None and db.get(Message, message_id) is None:
        raise HTTPException(status_code=404, detail="Referenced message not found")
    if trade_id is not None and db.get(Trade, trade_id) is None:
        raise HTTPException(status_code=404, detail="Referenced trade not found")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds 15 MB limit")

    now = utcnow()
    month_dir = now.strftime("%Y-%m")
    ext = ALLOWED_MIME_TYPES[mime]
    filename = f"{uuid.uuid4().hex}{ext}"

    uploads_root = get_uploads_dir()
    target_dir = uploads_root / month_dir
    target_dir.mkdir(parents=True, exist_ok=True)
    disk_path = target_dir / filename
    disk_path.write_bytes(content)

    web_path = f"/uploads/{month_dir}/{filename}"
    att = Attachment(
        message_id=message_id,
        trade_id=trade_id,
        file_path=web_path,
        original_name=file.filename or f"upload{ext}",
        mime_type=mime,
        created_at=now,
    )
    db.add(att)
    db.commit()
    db.refresh(att)
    return serialize_attachment(att)


@router.delete("/{attachment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_attachment(
    attachment_id: int,
    db: Session = Depends(get_db),
) -> Response:
    att = db.get(Attachment, attachment_id)
    if att is None:
        raise HTTPException(status_code=404, detail="Attachment not found")

    rel = att.file_path.lstrip("/")
    if rel.startswith("uploads/"):
        rel = rel[len("uploads/") :]
    uploads_root = get_uploads_dir().resolve()
    disk_path = (uploads_root / rel).resolve()
    try:
        disk_path.relative_to(uploads_root)
        if disk_path.is_file():
            disk_path.unlink()
    except ValueError:
        pass

    db.delete(att)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

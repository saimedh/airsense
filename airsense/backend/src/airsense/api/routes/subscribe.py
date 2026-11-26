"""Subscription management routes for Telegram air quality alerts."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from airsense.api.deps import enforce_rate_limit, get_db
from airsense.api.schemas import (
    DeleteResponse,
    SubscribeRequest,
    SubscriptionItemSchema,
    SubscriptionsListResponse,
    SubscriptionToggleRequest,
)
from airsense.models_db import Subscription
from airsense.services.locality import LocalityNotFoundError, resolve_locality

router = APIRouter(dependencies=[Depends(enforce_rate_limit)])


@router.get("/subscribe", response_model=SubscriptionsListResponse)
def list_subscriptions(
    db: Annotated[Session, Depends(get_db)],
    chat_id: Annotated[str | None, Query()] = None,
) -> SubscriptionsListResponse:
    """List alert subscriptions (optionally filtered by Telegram chat_id)."""
    stmt = select(Subscription).order_by(Subscription.created_at.desc())
    if chat_id:
        stmt = stmt.where(Subscription.chat_id == chat_id)
    rows = db.scalars(stmt).all()
    items = [
        SubscriptionItemSchema(
            id=r.id,
            chat_id=r.chat_id,
            locality=r.locality,
            threshold=r.threshold,
            last_alert_at=r.last_alert_at,
            active=r.active,
            created_at=r.created_at,
        )
        for r in rows
    ]
    return SubscriptionsListResponse(subscriptions=items, as_of=datetime.now(UTC))


@router.post("/subscribe", response_model=SubscriptionItemSchema, status_code=201)
def create_subscription(
    payload: SubscribeRequest,
    db: Annotated[Session, Depends(get_db)],
) -> SubscriptionItemSchema:
    """Create a Telegram AQI threshold alert subscription for a Hyderabad locality."""
    try:
        loc = resolve_locality(payload.locality)
    except LocalityNotFoundError as exc:
        raise HTTPException(
            status_code=422,
            detail={"message": str(exc), "suggestions": exc.suggestions},
        ) from exc

    sub = Subscription(
        chat_id=payload.chat_id.strip(),
        locality=loc.name,
        threshold=payload.threshold,
        active=True,
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)

    return SubscriptionItemSchema(
        id=sub.id,
        chat_id=sub.chat_id,
        locality=sub.locality,
        threshold=sub.threshold,
        last_alert_at=sub.last_alert_at,
        active=sub.active,
        created_at=sub.created_at,
    )


@router.patch("/subscribe/{sub_id}", response_model=SubscriptionItemSchema)
def toggle_subscription(
    sub_id: int,
    payload: SubscriptionToggleRequest,
    db: Annotated[Session, Depends(get_db)],
) -> SubscriptionItemSchema:
    """Toggle a subscription active/paused state."""
    sub = db.get(Subscription, sub_id)
    if sub is None:
        raise HTTPException(status_code=404, detail=f"Subscription {sub_id} not found.")
    sub.active = payload.active
    db.commit()
    db.refresh(sub)
    return SubscriptionItemSchema(
        id=sub.id,
        chat_id=sub.chat_id,
        locality=sub.locality,
        threshold=sub.threshold,
        last_alert_at=sub.last_alert_at,
        active=sub.active,
        created_at=sub.created_at,
    )


@router.delete("/subscribe/{sub_id}", response_model=DeleteResponse)
def delete_subscription(
    sub_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> DeleteResponse:
    """Delete an alert subscription by ID."""
    sub = db.get(Subscription, sub_id)
    if sub is None:
        raise HTTPException(status_code=404, detail=f"Subscription {sub_id} not found.")
    db.delete(sub)
    db.commit()
    return DeleteResponse(deleted=True, id=sub_id, as_of=datetime.now(UTC))

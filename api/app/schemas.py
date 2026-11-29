from datetime import datetime, timezone, timedelta
from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, Field, field_validator

_IST = timezone(timedelta(hours=5, minutes=30))


def _validate_not_past_due(v: str | None) -> str | None:
    if not v:
        return v
    date_part = str(v).strip()[:10]
    try:
        parsed = datetime.strptime(date_part, "%Y-%m-%d").date()
    except ValueError:
        raise ValueError("Invalid due date format")
    today_ist = datetime.now(_IST).date()
    if parsed < today_ist:
        raise ValueError("Due date cannot be in the past.")
    return v


class NewClientIn(BaseModel):
    name: str = Field(min_length=1)
    phone: str | None = None
    address: str | None = None
    notes: str | None = None


class ClientCreateIn(BaseModel):
    client_name: str = Field(min_length=1)
    phone_no: str | None = None
    address: str | None = None
    notes: str | None = None


class ClientUpdateIn(BaseModel):
    client_name: str | None = None
    phone_no: str | None = None
    address: str | None = None
    notes: str | None = None


class OrderGarmentIn(BaseModel):
    garment_type_id: int
    work_type: Literal["New", "Alteration"]
    due_date: str | None = None
    cost: float | None = Field(default=None, ge=0)
    measurements: dict[str, Any] = Field(default_factory=dict)
    details: str | None = None
    sketches: list[dict[str, Any]] | None = None

    @field_validator("due_date")
    @classmethod
    def check_due_date(cls, v: str | None) -> str | None:
        return _validate_not_past_due(v)


class OrderAdvanceIn(BaseModel):
    amount: float = Field(gt=0)
    method: Literal["Cash", "UPI", "Card", "Bank Transfer", "Other"]
    date: str | None = None
    notes: str | None = None
    request_id: UUID


class OrderCreateIn(BaseModel):
    client_id: int | None = None
    new_client: NewClientIn | None = None
    order_date: str | None = None
    discount: float = Field(default=0, ge=0)
    notes: str | None = None
    garments: list[OrderGarmentIn]
    advance: OrderAdvanceIn | None = None
    request_id: UUID


class CancelRefundIn(BaseModel):
    amount: float = Field(gt=0)
    method: Literal["Cash", "UPI", "Card", "Bank Transfer", "Other"]
    date: str | None = None
    notes: str | None = None
    request_id: UUID


class OrderCancelIn(BaseModel):
    note: str | None = None
    refund: CancelRefundIn | None = None


class GarmentPatchIn(BaseModel):
    garment_cost: float | None = Field(default=None, ge=0)
    due_date: str | None = None
    details: str | None = None
    measurements: dict[str, Any] | None = None
    sketches: list[dict[str, Any]] | None = None
    work_type: Literal["New", "Alteration"] | None = None
    garment_type_id: int | None = None

    @field_validator("due_date")
    @classmethod
    def check_due_date(cls, v: str | None) -> str | None:
        return _validate_not_past_due(v)

    @field_validator("garment_cost")
    @classmethod
    def check_finite(cls, v: float | None) -> float | None:
        if v is not None and (v != v or v == float("inf") or v == float("-inf")):
            raise ValueError("Cost must be a finite number")
        return v


class GarmentStatusIn(BaseModel):
    garment_ids: list[int] = Field(min_length=1)
    status: str
    note: str | None = None


class DeliveryPaymentPreviewIn(BaseModel):
    amount: float = Field(ge=0)
    method: Literal["Cash", "UPI", "Card", "Bank Transfer", "Other"] = "Cash"
    order_id: int | None = None


class DeliveryPreviewIn(BaseModel):
    client_id: int
    garment_prices: dict[int, float] | None = None
    payment: DeliveryPaymentPreviewIn | None = None


class DeliveryPaymentConfirmIn(BaseModel):
    amount: float = Field(gt=0)
    method: Literal["Cash", "UPI", "Card", "Bank Transfer", "Other"]
    date: str | None = None
    notes: str | None = None
    order_id: int | None = None
    request_id: UUID


class DeliveryConfirmIn(BaseModel):
    client_id: int
    garment_ids: list[int] = Field(default_factory=list)
    garment_prices: dict[int, float] | None = None
    payment: DeliveryPaymentConfirmIn | None = None


class PaymentCreateIn(BaseModel):
    client_id: int
    amount: float = Field(gt=0)
    order_id: int | None = None
    method: Literal["Cash", "UPI", "Card", "Bank Transfer", "Other"]
    date: str | None = None
    notes: str | None = None
    request_id: UUID


class RefundCreateIn(BaseModel):
    client_id: int
    order_id: int | None = None
    refund_of_payment_id: int | None = None
    amount: float = Field(gt=0)
    method: Literal["Cash", "UPI", "Card", "Bank Transfer", "Other"]
    date: str | None = None
    notes: str | None = None
    request_id: UUID


class RevokeIn(BaseModel):
    reason: str

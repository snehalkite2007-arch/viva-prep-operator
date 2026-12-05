from datetime import datetime, timezone
from typing import Optional
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .database import Base, engine, get_db
from .models import Card, Module, Subject
from .scheduler import calculate_next_review

Base.metadata.create_all(bind=engine)

app = FastAPI(title="Exam & Lab Viva Prep Operator", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CardCreate(BaseModel):
    module_id: int
    question: str
    answer: str
    code_snippet: Optional[str] = None
    difficulty: str = "Medium"


class ReviewRequest(BaseModel):
    rating: str


@app.get("/subjects")
def list_subjects(db: Session = Depends(get_db)):
    subjects = db.query(Subject).all()
    result = []
    for subj in subjects:
        modules_data = []
        for mod in subj.modules:
            total = len(mod.cards)
            mastered = sum(1 for c in mod.cards if c.repetitions >= 2)
            modules_data.append({
                "id": mod.id,
                "title": mod.title,
                "category": mod.category,
                "total_cards": total,
                "mastered_cards": mastered,
            })
        result.append({
            "id": subj.id,
            "name": subj.name,
            "code": subj.code,
            "modules": modules_data,
        })
    return result


@app.get("/cards/due")
def get_due_cards(subject_id: Optional[int] = None, db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    query = db.query(Card).join(Module)
    if subject_id:
        query = query.filter(Module.subject_id == subject_id)

    return (
        query.filter(Card.next_review_at <= now)
        .order_by(Card.next_review_at.asc())
        .all()
    )


@app.post("/cards")
def create_card(payload: CardCreate, db: Session = Depends(get_db)):
    module = db.query(Module).filter(Module.id == payload.module_id).first()
    if not module:
        raise HTTPException(status_code=404, detail="Module not found")
    card = Card(**payload.model_dump())
    db.add(card)
    db.commit()
    db.refresh(card)
    return card


@app.post("/cards/{card_id}/review")
def review_card(card_id: int, payload: ReviewRequest, db: Session = Depends(get_db)):
    card = db.query(Card).filter(Card.id == card_id).first()
    if not card:
        raise HTTPException(status_code=404, detail="Card not found")
    try:
        calculate_next_review(card, payload.rating)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    db.commit()
    db.refresh(card)
    return {
        "id": card.id,
        "interval_days": card.interval_days,
        "repetitions": card.repetitions,
        "next_review_at": card.next_review_at,
    }
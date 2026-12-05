import io
import re
from datetime import datetime, timedelta, timezone
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pypdf import PdfReader
from sqlalchemy.orm import Session

from .database import Base, engine, get_db
from .models import Card, Module, StudyMaterial, Subject

Base.metadata.create_all(bind=engine)

app = FastAPI(title="Exam & Lab Viva Prep Operator")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SubjectCreate(BaseModel):
    name: str
    code: str | None = None


class CardCreate(BaseModel):
    module_id: int
    question: str
    answer: str
    code_snippet: str | None = None
    difficulty: str = "Medium"


class ReviewRequest(BaseModel):
    rating: str  # "again", "good", "easy"


def apply_sm2(card: Card, rating: str) -> None:
    rating_key = rating.lower().strip()
    if rating_key not in {"again", "good", "easy"}:
        raise HTTPException(status_code=400, detail="Invalid rating. Use again, good, or easy.")

    now = datetime.now(timezone.utc).replace(tzinfo=None)

    if rating_key == "again":
        card.repetitions = 0
        card.interval_days = 0.0
        card.ease_factor = max(1.3, card.ease_factor - 0.2)
        card.next_review_at = now
    elif rating_key == "good":
        if card.repetitions == 0:
            card.interval_days = 1.0
        elif card.repetitions == 1:
            card.interval_days = 6.0
        else:
            card.interval_days = round(card.interval_days * card.ease_factor, 1)
        card.repetitions += 1
        card.next_review_at = now + timedelta(days=card.interval_days)
    elif rating_key == "easy":
        if card.repetitions == 0:
            card.interval_days = 4.0
        else:
            card.interval_days = round(card.interval_days * card.ease_factor * 1.3, 1)
        card.ease_factor = min(3.0, card.ease_factor + 0.15)
        card.repetitions += 1
        card.next_review_at = now + timedelta(days=card.interval_days)


def extract_pdf_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    pages: list[str] = []
    for idx, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            pages.append(f"[Page {idx}] {text}")
    return "\n\n".join(pages)


def chunk_text(text: str, max_chars: int = 700) -> list[str]:
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    chunks: list[str] = []
    current = ""

    for para in paragraphs:
        if len(current) + len(para) + 2 <= max_chars:
            current = f"{current}\n\n{para}".strip()
        else:
            if current:
                chunks.append(current)
            current = para[:max_chars]

    if current:
        chunks.append(current)
    return chunks


def build_pdf_only_cards(
    chunks: list[str], filename: str, max_cards: int = 6
) -> list[tuple[str, str]]:
    cards: list[tuple[str, str]] = []
    for chunk in chunks:
        if len(cards) >= max_cards:
            break
        sentences = [
            s.strip()
            for s in re.split(r"(?<=[.!?])\s+", re.sub(r"\s+", " ", chunk))
            if len(s.strip()) > 30
        ]
        if not sentences:
            continue

        ground_truth = sentences[0]
        page_match = re.search(r"\[Page \d+\]", chunk)
        page_tag = f" ({page_match.group(0)})" if page_match else ""

        question = (
            f'According to "{filename}"{page_tag}, what does the notes state about: '
            f'"{ground_truth[:60].rstrip(".,;:")}..."?'
        )
        answer = f"{ground_truth}"
        cards.append((question, answer))

    return cards


@app.get("/")
def root():
    return {"status": "ok", "app": "Exam & Lab Viva Prep Operator"}


@app.get("/subjects")
def get_subjects(db: Session = Depends(get_db)):
    subjects = db.query(Subject).all()
    result = []
    for s in subjects:
        modules_data = []
        for m in s.modules:
            total_cards = len(m.cards)
            mastered_cards = sum(1 for c in m.cards if c.repetitions >= 2)
            modules_data.append(
                {
                    "id": m.id,
                    "title": m.title,
                    "category": m.category,
                    "total_cards": total_cards,
                    "mastered_cards": mastered_cards,
                }
            )
        result.append(
            {
                "id": s.id,
                "name": s.name,
                "code": s.code,
                "modules": modules_data,
            }
        )
    return result


@app.post("/subjects", status_code=201)
def create_subject(payload: SubjectCreate, db: Session = Depends(get_db)):
    existing = db.query(Subject).filter(Subject.name == payload.name.strip()).first()
    if existing:
        raise HTTPException(status_code=400, detail="Subject already exists.")

    subject = Subject(name=payload.name.strip(), code=payload.code)
    db.add(subject)
    db.commit()
    db.refresh(subject)

    default_module = Module(
        subject_id=subject.id,
        title="General Notes & Viva",
        category="Theory",
    )
    db.add(default_module)
    db.commit()

    return {"id": subject.id, "name": subject.name, "code": subject.code}


@app.get("/cards/due")
def get_due_cards(subject_id: int | None = None, db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    query = db.query(Card).join(Module).filter(Card.next_review_at <= now)
    if subject_id is not None:
        query = query.filter(Module.subject_id == subject_id)

    cards = query.order_by(Card.next_review_at.asc(), Card.id.asc()).all()
    return [
        {
            "id": c.id,
            "module_id": c.module_id,
            "question": c.question,
            "answer": c.answer,
            "code_snippet": c.code_snippet,
            "difficulty": c.difficulty,
            "interval_days": c.interval_days,
            "ease_factor": c.ease_factor,
            "repetitions": c.repetitions,
        }
        for c in cards
    ]


@app.post("/cards", status_code=201)
def create_card(payload: CardCreate, db: Session = Depends(get_db)):
    module = db.query(Module).filter(Module.id == payload.module_id).first()
    if not module:
        raise HTTPException(status_code=404, detail="Module not found.")

    card = Card(
        module_id=payload.module_id,
        question=payload.question,
        answer=payload.answer,
        code_snippet=payload.code_snippet,
        difficulty=payload.difficulty,
    )
    db.add(card)
    db.commit()
    db.refresh(card)
    return {"id": card.id, "question": card.question}


@app.post("/cards/{card_id}/review")
def review_card(card_id: int, payload: ReviewRequest, db: Session = Depends(get_db)):
    card = db.query(Card).filter(Card.id == card_id).first()
    if not card:
        raise HTTPException(status_code=404, detail="Card not found.")

    apply_sm2(card, payload.rating)
    db.commit()
    db.refresh(card)
    return {
        "id": card.id,
        "interval_days": card.interval_days,
        "ease_factor": card.ease_factor,
        "repetitions": card.repetitions,
    }


@app.post("/materials/upload-pdf", status_code=201)
async def upload_pdf_material(
    module_id: int = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a valid .pdf file.")

    module = db.query(Module).filter(Module.id == module_id).first()
    if not module:
        raise HTTPException(status_code=404, detail="Module not found.")

    pdf_bytes = await file.read()
    extracted = extract_pdf_text(pdf_bytes)

    if not extracted.strip():
        raise HTTPException(
            status_code=400,
            detail="No selectable text found in this PDF. If it is a scanned image PDF, OCR is required first.",
        )

    material = StudyMaterial(
        module_id=module.id,
        filename=file.filename,
        extracted_text=extracted,
    )
    db.add(material)
    db.flush()

    chunks = chunk_text(extracted)
    qa_pairs = build_pdf_only_cards(chunks, file.filename, max_cards=6)

    created_cards = []
    for q, a in qa_pairs:
        card = Card(
            module_id=module.id,
            question=q,
            answer=a,
            difficulty="Medium",
        )
        db.add(card)
        created_cards.append(card)

    db.commit()
    for c in created_cards:
        db.refresh(c)

    return {
        "material_id": material.id,
        "filename": material.filename,
        "chunks_indexed": len(chunks),
        "generated_cards_count": len(created_cards),
        "cards": [{"id": c.id, "question": c.question} for c in created_cards],
    }
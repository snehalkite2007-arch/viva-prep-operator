from datetime import datetime, timedelta, timezone


def calculate_next_review(card, rating: str):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    rating = rating.lower().strip()

    if rating == "again":
        card.repetitions = 0
        card.interval_days = 0.0
        card.ease_factor = max(1.3, card.ease_factor - 0.2)
        card.next_review_at = now + timedelta(minutes=10)
    elif rating == "good":
        if card.repetitions == 0:
            card.interval_days = 1.0
        elif card.repetitions == 1:
            card.interval_days = 3.0
        else:
            card.interval_days = round(card.interval_days * card.ease_factor, 1)
        card.repetitions += 1
        card.next_review_at = now + timedelta(days=card.interval_days)
    elif rating == "easy":
        if card.repetitions == 0:
            card.interval_days = 2.0
        else:
            card.interval_days = round(card.interval_days * card.ease_factor * 1.3, 1)
        card.repetitions += 1
        card.ease_factor = min(3.0, card.ease_factor + 0.15)
        card.next_review_at = now + timedelta(days=card.interval_days)
    else:
        raise ValueError("Rating must be 'again', 'good', or 'easy'")

    return card
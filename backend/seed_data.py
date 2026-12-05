from app.database import Base, SessionLocal, engine
from app.models import Card, Module, Subject

Base.metadata.create_all(bind=engine)
db = SessionLocal()

if db.query(Subject).count() == 0:
    coa = Subject(name="Computer Organization & Architecture", code="CSC303")
    dsa = Subject(name="Data Structures & Algorithms", code="CSC301")
    db.add_all([coa, dsa])
    db.flush()

    m1 = Module(subject_id=coa.id, title="Pipelining & Hazards", category="Theory")
    m2 = Module(subject_id=dsa.id, title="Circular Queue & Trees Lab", category="Lab")
    db.add_all([m1, m2])
    db.flush()

    cards = [
        Card(
            module_id=m1.id,
            question="What is a structural hazard in instruction pipelining?",
            answer="It occurs when two instructions require the same hardware resource (e.g., single memory port for instruction fetch and data access) during the same clock cycle.",
            difficulty="Medium",
        ),
        Card(
            module_id=m1.id,
            question="How does operand forwarding resolve RAW data hazards?",
            answer="It routes the ALU output directly from the EX/MEM pipeline register back to the ALU input of the dependent instruction without waiting for Write-Back.",
            difficulty="Hard",
        ),
        Card(
            module_id=m2.id,
            question="How do you check if a circular queue of size N is full?",
            answer="Using modulo arithmetic: (rear + 1) % N == front.",
            code_snippet="bool isFull(int front, int rear, int N) {\n    return (rear + 1) % N == front;\n}",
            difficulty="Easy",
        ),
    ]
    db.add_all(cards)
    db.commit()
    print("Seed data inserted successfully.")
else:
    print("Database already seeded.")

db.close()
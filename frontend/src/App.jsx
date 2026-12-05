import { useEffect, useRef, useState } from "react";
import "./App.css";

const API_BASE =
  import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "to", "of", "in", "on", "at", "for", "from", "with", "by", "as",
  "and", "or", "but", "if", "then", "else", "when", "what", "which",
  "who", "how", "why", "where", "this", "that", "these", "those", "it",
  "its", "we", "you", "your", "they", "them", "their", "i", "my", "me",
  "can", "could", "should", "would", "do", "does", "did", "have", "has",
  "had", "not", "into", "using", "use", "used", "about", "state", "notes",
  "according", "page"
]);

function extractKeywords(text = "") {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s+%-]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(words)];
}

function evaluateVivaAttempt(attemptText, card) {
  const referenceParts = [card.answer || "", card.code_snippet || ""].join(" ");
  const keywords = extractKeywords(referenceParts);
  const normalizedAttempt = (attemptText || "").toLowerCase();

  if (!normalizedAttempt.trim()) {
    return {
      score: 0,
      matched: [],
      missing: keywords.slice(0, 6),
      summary: "No answer entered yet. Try explaining the core idea in your own words.",
    };
  }

  const matched = keywords.filter((kw) => normalizedAttempt.includes(kw));
  const missing = keywords.filter((kw) => !normalizedAttempt.includes(kw));
  const score = keywords.length
    ? Math.round((matched.length / keywords.length) * 100)
    : 100;

  let summary = "Needs revision — review the key concepts in the reference answer.";
  if (score >= 70) {
    summary = "Strong viva explanation — you covered most of the key terms.";
  } else if (score >= 35) {
    summary = "Partial match — good start, check the missing points below.";
  }

  return {
    score,
    matched,
    missing: missing.slice(0, 6),
    summary,
  };
}

export default function App() {
  const [subjects, setSubjects] = useState([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [dueCards, setDueCards] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [vivaAttempt, setVivaAttempt] = useState("");
  const [vivaFeedback, setVivaFeedback] = useState(null);
  const [isListening, setIsListening] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  // New subject form
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectCode, setNewSubjectCode] = useState("");

  // New card form
  const [moduleId, setModuleId] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [codeSnippet, setCodeSnippet] = useState("");
  const [difficulty, setDifficulty] = useState("Medium");

  // PDF upload form
  const [pdfModuleId, setPdfModuleId] = useState("");
  const [pdfFile, setPdfFile] = useState(null);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const fileInputRef = useRef(null);

  const allModules = subjects.flatMap((s) =>
    (s.modules || []).map((m) => ({
      ...m,
      label: `${s.name} — ${m.title}`,
    }))
  );

  async function loadSubjects(preferredSubjectId = selectedSubjectId) {
    try {
      const res = await fetch(`${API_BASE}/subjects`);
      if (!res.ok) throw new Error("Failed to load subjects.");
      const data = await res.json();
      setSubjects(data);

      const firstModId =
        data.flatMap((s) => s.modules || [])[0]?.id?.toString() || "";
      if (!moduleId && firstModId) setModuleId(firstModId);
      if (!pdfModuleId && firstModId) setPdfModuleId(firstModId);

      if (
        preferredSubjectId &&
        !data.some((s) => s.id.toString() === preferredSubjectId.toString())
      ) {
        setSelectedSubjectId("");
      }
    } catch (err) {
      setStatusMessage(err.message || "Error loading subjects.");
    }
  }

  async function loadDueCards(subjectIdFilter = selectedSubjectId) {
    try {
      const query = subjectIdFilter ? `?subject_id=${subjectIdFilter}` : "";
      const res = await fetch(`${API_BASE}/cards/due${query}`);
      if (!res.ok) throw new Error("Failed to load due cards.");
      const data = await res.json();
      setDueCards(data);
      setCurrentIndex(0);
      setShowAnswer(false);
      setVivaAttempt("");
      setVivaFeedback(null);
    } catch (err) {
      setStatusMessage(err.message || "Error loading due cards.");
    }
  }

  useEffect(() => {
    loadSubjects();
    loadDueCards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubjectFilterChange(e) {
    const val = e.target.value;
    setSelectedSubjectId(val);
    await loadDueCards(val);
  }

  async function handleCreateSubject(e) {
    e.preventDefault();
    if (!newSubjectName.trim()) return;

    try {
      const res = await fetch(`${API_BASE}/subjects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newSubjectName.trim(),
          code: newSubjectCode.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Could not create subject.");
      }

      setNewSubjectName("");
      setNewSubjectCode("");
      setStatusMessage(`Created subject "${data.name}".`);
      await loadSubjects();
    } catch (err) {
      setStatusMessage(err.message || "Error creating subject.");
    }
  }

  async function handleCreateCard(e) {
    e.preventDefault();
    if (!moduleId || !question.trim() || !answer.trim()) return;

    try {
      const res = await fetch(`${API_BASE}/cards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module_id: Number(moduleId),
          question: question.trim(),
          answer: answer.trim(),
          code_snippet: codeSnippet.trim() || null,
          difficulty,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Could not create card.");
      }

      setQuestion("");
      setAnswer("");
      setCodeSnippet("");
      setStatusMessage("Added new viva/exam card.");
      await Promise.all([loadSubjects(), loadDueCards()]);
    } catch (err) {
      setStatusMessage(err.message || "Error adding card.");
    }
  }

  async function handleUploadPdf(e) {
    e.preventDefault();
    if (!pdfModuleId || !pdfFile) {
      setStatusMessage("Choose a module and a PDF file first.");
      return;
    }

    setUploadingPdf(true);
    try {
      const formData = new FormData();
      formData.append("module_id", String(pdfModuleId));
      formData.append("file", pdfFile);

      const res = await fetch(`${API_BASE}/materials/upload-pdf`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "PDF upload failed.");
      }

      setPdfFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setStatusMessage(
        `Indexed "${data.filename}" (${data.chunks_indexed} chunks) and generated ${data.generated_cards_count} cards.`
      );
      await Promise.all([loadSubjects(), loadDueCards()]);
    } catch (err) {
      setStatusMessage(err.message || "Error uploading PDF.");
    } finally {
      setUploadingPdf(false);
    }
  }

  function handleCheckVivaAnswer() {
    const currentCard = dueCards[currentIndex];
    if (!currentCard) return;
    setVivaFeedback(evaluateVivaAttempt(vivaAttempt, currentCard));
  }

  function handleSpeakAnswer() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStatusMessage(
        "Speech recognition is not supported in this browser. Try Chrome or Edge."
      );
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setIsListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      setVivaAttempt((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.onerror = () => {
      setStatusMessage("Could not capture audio. Check microphone permissions.");
    };
    recognition.onend = () => {
      setIsListening(false);
    };

    recognition.start();
  }

  async function handleRateCard(rating) {
    const currentCard = dueCards[currentIndex];
    if (!currentCard) return;

    try {
      const res = await fetch(`${API_BASE}/cards/${currentCard.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to submit review.");
      }

      setStatusMessage(
        `Rated "${rating}" -> Next review in ${data.interval_days} day(s) (reps: ${data.repetitions})`
      );
      await Promise.all([loadSubjects(), loadDueCards()]);
    } catch (err) {
      setStatusMessage(err.message || "Error submitting review.");
    }
  }

  const currentCard = dueCards[currentIndex] || null;

  return (
    <div className="container">
      <header className="header">
        <h1>Exam &amp; Lab Viva Prep Operator</h1>
        <select
          aria-label="Filter by subject"
          value={selectedSubjectId}
          onChange={handleSubjectFilterChange}
        >
          <option value="">All Subjects</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} {s.code ? `(${s.code})` : ""}
            </option>
          ))}
        </select>
      </header>

      {statusMessage && <p className="status">{statusMessage}</p>}

      <div className="grid">
        <section className="panel">
          <h2>Due for Review ({dueCards.length})</h2>
          {!currentCard ? (
            <p>No cards due right now. Add cards or upload a PDF to generate more.</p>
          ) : (
            <div className="card">
              <span className="badge">{currentCard.difficulty}</span>
              <h3>{currentCard.question}</h3>

              <div className="viva-practice-box">
                <label htmlFor="viva-attempt">
                  <strong>Interactive Viva Self-Check</strong> — Explain your answer
                  before flipping:
                </label>
                <textarea
                  id="viva-attempt"
                  rows={3}
                  placeholder="Type how you would answer this in an exam or lab viva..."
                  value={vivaAttempt}
                  onChange={(e) => setVivaAttempt(e.target.value)}
                />
                <div className="viva-actions">
                  <button type="button" onClick={handleCheckVivaAnswer}>
                    Check My Answer
                  </button>
                  <button
                    type="button"
                    onClick={handleSpeakAnswer}
                    disabled={isListening}
                  >
                    {isListening ? "Listening..." : "Speak Answer"}
                  </button>
                  <button type="button" onClick={() => setShowAnswer((prev) => !prev)}>
                    {showAnswer ? "Hide Answer" : "Reveal Answer"}
                  </button>
                </div>
              </div>

              {vivaFeedback && (
                <div className="feedback-box">
                  <p>
                    <strong>Keyword Match:</strong> {vivaFeedback.score}% —{" "}
                    {vivaFeedback.summary}
                  </p>
                  {vivaFeedback.matched.length > 0 && (
                    <p>
                      <strong>Hit keywords:</strong> {vivaFeedback.matched.join(", ")}
                    </p>
                  )}
                  {vivaFeedback.missing.length > 0 && (
                    <p>
                      <strong>Consider mentioning:</strong>{" "}
                      {vivaFeedback.missing.join(", ")}
                    </p>
                  )}
                </div>
              )}

              {showAnswer && (
                <div className="answer-box">
                  <p>
                    <strong>Reference Answer:</strong> {currentCard.answer}
                  </p>
                  {currentCard.code_snippet && (
                    <pre>
                      <code>{currentCard.code_snippet}</code>
                    </pre>
                  )}
                  <div className="ratings">
                    <button type="button" onClick={() => handleRateCard("again")}>
                      Again
                    </button>
                    <button type="button" onClick={() => handleRateCard("good")}>
                      Good
                    </button>
                    <button type="button" onClick={() => handleRateCard("easy")}>
                      Easy
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="panel">
          <h2>Subjects &amp; Modules</h2>
          {subjects.length === 0 ? (
            <p>No subjects yet.</p>
          ) : (
            subjects.map((s) => (
              <div key={s.id} className="subject-block">
                <h3>
                  {s.name} {s.code ? `(${s.code})` : ""}
                </h3>
                <ul>
                  {(s.modules || []).map((m) => (
                    <li key={m.id}>
                      {m.title} [{m.category}] — {m.mastered_cards}/{m.total_cards}{" "}
                      mastered
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>

        <section className="panel">
          <h2>Upload College Notes (PDF Only)</h2>
          <form onSubmit={handleUploadPdf} className="card-form">
            <select
              aria-label="Target module for PDF"
              value={pdfModuleId}
              onChange={(e) => setPdfModuleId(e.target.value)}
            >
              {allModules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
            />
            <button type="submit" disabled={uploadingPdf}>
              {uploadingPdf ? "Extracting & Generating..." : "Generate Questions from PDF"}
            </button>
          </form>
        </section>

        <section className="panel">
          <h2>Add New Subject</h2>
          <form onSubmit={handleCreateSubject} className="card-form">
            <input
              type="text"
              placeholder="Subject name (e.g., Operating Systems)"
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
            />
            <input
              type="text"
              placeholder="Optional subject code (e.g., CSC305)"
              value={newSubjectCode}
              onChange={(e) => setNewSubjectCode(e.target.value)}
            />
            <button type="submit">Create Subject</button>
          </form>
        </section>
      </div>

      <section className="panel add-card-panel">
        <h2>Add Manual Viva / Exam Card</h2>
        <form onSubmit={handleCreateCard} className="card-form">
          <select
            aria-label="Module for new card"
            value={moduleId}
            onChange={(e) => setModuleId(e.target.value)}
          >
            {allModules.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Viva or exam question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <textarea
            rows={3}
            placeholder="Reference answer"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <textarea
            rows={3}
            placeholder="Optional code snippet"
            value={codeSnippet}
            onChange={(e) => setCodeSnippet(e.target.value)}
          />
          <select
            aria-label="Card difficulty"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>
          <button type="submit">Add Card</button>
        </form>
      </section>
    </div>
  );
}
"use client";

import { useEffect, useMemo, useState } from "react";
import { renderLatex } from "@/lib/latex";
import { useRouter, useSearchParams } from "next/navigation";
import { api, apiBlob } from "@/lib/api";
import { pdfFileSuffix, pdfQuery } from "@/lib/pdf";
import { Course, courseLabel, fetchCourses } from "@/lib/courses";
import { toast } from "sonner";
import ConfirmModal from "@/components/ConfirmModal";
import PdfCustomizeModal, { ExportFormat, PdfOptions } from "@/components/PdfCustomizeModal";

/* =====================
   Types
===================== */

type Subject = { id: string; name: string };
type Topic = { id: string; name: string; subjectId: string };

type Difficulty = "easy" | "medium" | "hard";
type QType = "MULTIPLE_CHOICE" | "TRUE_FALSE" | "OPEN" | "FILL_IN" | "MULTI_TRUE_FALSE";

type Question = {
  id: string;
  subjectId?: string | null;
  topicId?: string | null;
  type?: QType;
  difficulty?: Difficulty;
  statement?: string;
  options?: string[] | null;
  usedInExams?: number;
  usedInCourse?: boolean;
};

type ExamItem = {
  order?: number | null;
  points?: number | null;
  questionId?: string | null;
  question?: Question | null;
};

type Exam = {
  id: string;
  title?: string | null;
  description?: string | null;

  subjectId?: string | null;
  topicId?: string | null;

  items?: ExamItem[] | null;
  questions?: Question[] | null;
  headerFields?: string[] | null;
  courseId?: string | null;
  examDate?: string | null;
};

/* =====================
   Helpers
===================== */

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function SelectPretty({
  value,
  onChange,
  disabled,
  className,
  children,
}: {
  value: string | number;
  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("relative", disabled && "opacity-60", className)}>
      <select
        value={value}
        onChange={onChange}
        disabled={disabled}
        className="h-10 w-full appearance-none rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 pr-11 text-sm text-gray-900 dark:text-white outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
      >
        {children}
      </select>

      <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
        <svg
          width="16"
          height="16"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="text-gray-500"
          aria-hidden="true"
        >
          <path d="M5.5 7.5a1 1 0 0 1 1.6-.8L10 9.1l2.9-2.4a1 1 0 1 1 1.2 1.6l-3.5 2.9a1 1 0 0 1-1.2 0l-3.5-2.9a1 1 0 0 1-.4-.8z" />
        </svg>
      </div>
    </div>
  );
}

function useDebouncedValue<T>(value: T, delayMs: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

function labelType(t?: string) {
  if (!t) return "—";
  if (t === "MULTIPLE_CHOICE") return "Multiple choice";
  if (t === "TRUE_FALSE") return "Verdadero / Falso";
  if (t === "MULTI_TRUE_FALSE") return "Múltiple V/F";
  if (t === "FILL_IN") return "Completar";
  if (t === "OPEN") return "De desarrollo";
  return t;
}

function labelDifficulty(d?: Difficulty) {
  if (!d) return "—";
  if (d === "easy") return "Fácil";
  if (d === "medium") return "Medio";
  return "Difícil";
}

function safeName(name: string) {
  return (name || "exam").replace(/[^a-z0-9\\-_ ]/gi, "").trim() || "exam";
}

function resolveFromExam(exam: Exam): {
  subjectId?: string;
  topicIds: string[];
  questionIds: string[];
  headerFields?: string[] | null;
} {
  let subjectId = exam.subjectId ?? undefined;
  const topicIds: string[] = [];
  const questionIds: string[] = [];

  if (Array.isArray(exam.questions) && exam.questions.length) {
    for (const q of exam.questions) {
      if (!q?.id) continue;
      questionIds.push(q.id);
      if (!subjectId && q.subjectId) subjectId = q.subjectId;
      if (q.topicId && !topicIds.includes(q.topicId)) topicIds.push(q.topicId);
    }
    if (exam.topicId) return { subjectId, topicIds: [exam.topicId], questionIds, headerFields: exam.headerFields };
    return { subjectId, topicIds, questionIds, headerFields: exam.headerFields };
  }

  if (Array.isArray(exam.items) && exam.items.length) {
    const items = exam.items.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const it of items) {
      const qid = (it.questionId ?? it.question?.id ?? null) as string | null;
      if (qid) questionIds.push(qid);

      const q = it.question ?? null;
      if (q) {
        if (!subjectId && q.subjectId) subjectId = q.subjectId;
        if (q.topicId && !topicIds.includes(q.topicId)) topicIds.push(q.topicId);
      }
    }
    if (exam.topicId) return { subjectId, topicIds: [exam.topicId], questionIds, headerFields: exam.headerFields };
    return { subjectId, topicIds, questionIds, headerFields: exam.headerFields };
  }

  if (exam.topicId) topicIds.push(exam.topicId);
  return { subjectId, topicIds, questionIds, headerFields: exam.headerFields };
}

async function tryUpdateExam(id: string, payload: any) {
  return api<any>(`/exams/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}

async function tryCreateExam(payload: any) {
  const res = await api<any>("/exams/manual", { method: "POST", body: JSON.stringify(payload) });
  const id = res?.id || res?.exam?.id;
  if (!id) throw new Error("Respuesta inesperada creando el examen");
  return { id, usedPath: "/exams/manual" };
}

/* =====================
   Page
===================== */

export default function Page() {
  const router = useRouter();
  const sp = useSearchParams();

  const from = sp.get("from");
  const mode = sp.get("mode");
  const editId = sp.get("id");

  const isDuplicate = !!from && mode === "duplicate";
  const isEdit = !!editId && mode === "edit";

  const [error, setError] = useState("");

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);

  const [subjectId, setSubjectId] = useState("");
  const [topicIds, setTopicIds] = useState<string[]>([]);

  const [title, setTitle] = useState("Nuevo examen");
  const [description, setDescription] = useState("");
  const [headerFieldsText, setHeaderFieldsText] = useState("");
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState("");
  const [examDate, setExamDate] = useState("");
  const [hideUsedInCourse, setHideUsedInCourse] = useState(false);

  const [bankLoading, setBankLoading] = useState(false);
  const [bank, setBank] = useState<Question[]>([]);
  const [search, setSearch] = useState("");
  const dSearch = useDebouncedValue(search, 200);

  const [typeFilter, setTypeFilter] = useState<QType | "ALL">("ALL");
  const [diffFilter, setDiffFilter] = useState<Difficulty | "ALL">("ALL");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  // Puntaje por pregunta (texto del input, para permitir vacío / decimales con coma)
  const [points, setPoints] = useState<Record<string, string>>({});
  const [bulkPoints, setBulkPoints] = useState("");

  const [confirmSubjectChange, setConfirmSubjectChange] = useState<{
    isOpen: boolean;
    pendingId: string;
  }>({ isOpen: false, pendingId: "" });

  const [createdExamId, setCreatedExamId] = useState<string | null>(null);
  const [showCustomizeModal, setShowCustomizeModal] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  /* Load subjects */
  useEffect(() => {
    fetchCourses().then(setCourses).catch(() => setCourses([]));
    api<Subject[]>("/subjects")
      .then(setSubjects)
      .catch((e: any) => setError(e?.message ?? "Error cargando materias"));
  }, []);

  /* Load exam if duplicating or editing */
  useEffect(() => {
    const targetId = isEdit ? editId : from;
    if (!targetId) return;

    (async () => {
      setError("");
      setCreatedExamId(null);
      try {
        const full = await api<any>(`/exams/${targetId}`);
        const exam = (full?.exam ?? full) as Exam;

        const baseTitle = exam.title ?? "Examen";
        if (isDuplicate) {
          setTitle(`${baseTitle} (copia)`);
        } else {
          setTitle(baseTitle);
        }

        setDescription(exam.description ?? "");
        if (!isDuplicate) {
          setCourseId(exam.courseId ?? "");
          setExamDate(exam.examDate ? exam.examDate.slice(0, 10) : "");
        }

        const parsed = resolveFromExam(exam);

        if (parsed.subjectId) setSubjectId(parsed.subjectId);
        if (parsed.topicIds.length) setTopicIds(parsed.topicIds);
        if (parsed.questionIds.length) setSelectedIds(parsed.questionIds);

        // Puntajes guardados
        const loadedPoints: Record<string, string> = {};
        for (const it of exam.items ?? []) {
          const qid = it.questionId ?? it.question?.id;
          if (qid && typeof it.points === "number") loadedPoints[qid] = String(it.points).replace(".", ",");
        }
        setPoints(loadedPoints);

        if (parsed.headerFields && Array.isArray(parsed.headerFields)) {
          setHeaderFieldsText(parsed.headerFields.join("\n"));
        } else {
          setHeaderFieldsText("");
        }

        if (isEdit) {
          setCreatedExamId(editId);
        }
      } catch (e: any) {
        setError(e?.message ?? "Error cargando examen base");
      }
    })();
  }, [from, editId, isEdit, isDuplicate]);

  /* Load topics when subject changes */
  useEffect(() => {
    if (!subjectId) {
      setTopics([]);
      setTopicIds([]);
      setBank([]);
      setCreatedExamId(null);
      return;
    }

    api<Topic[]>(`/topics/subject/${subjectId}`)
      .then((data) => setTopics(data))
      .catch((e: any) => setError(e?.message ?? "Error cargando temas"));
  }, [subjectId]);

  /* Load bank questions when subject/topic changes */
  useEffect(() => {
    if (!subjectId) {
      setBank([]);
      return;
    }

    (async () => {
      setError("");
      setBankLoading(true);
      try {
        // La API devuelve hasta 100 por página: se recorren todas
        const fetchAll = async (base: string) => {
          const out: Question[] = [];
          for (let page = 1; ; page++) {
            const r = await api<{ data: Question[]; meta: { totalPages: number } }>(
              `${base}&limit=100&page=${page}${courseId ? `&courseId=${courseId}` : ""}`
            );
            out.push(...(r.data ?? []));
            if (page >= (r.meta?.totalPages ?? 1)) break;
          }
          return out;
        };

        const all = topicIds.length
          ? (await Promise.all(topicIds.map((tid) => fetchAll(`/questions?subjectId=${subjectId}&topicId=${tid}`)))).flat()
          : await fetchAll(`/questions?subjectId=${subjectId}`);

        setBank(all);
      } catch (e: any) {
        setError(e?.message ?? "Error cargando preguntas");
        setBank([]);
      } finally {
        setBankLoading(false);
      }
    })();
  }, [subjectId, topicIds, courseId]);

  const filteredBank = useMemo(() => {
    let list = [...bank];

    if (typeFilter !== "ALL") list = list.filter((q) => q.type === typeFilter);
    if (diffFilter !== "ALL") list = list.filter((q) => q.difficulty === diffFilter);
    if (hideUsedInCourse) list = list.filter((q) => !q.usedInCourse);

    const needle = dSearch.trim().toLowerCase();
    if (needle) {
      list = list.filter((q) => (q.statement ?? "").toLowerCase().includes(needle));
    }

    return list;
  }, [bank, typeFilter, diffFilter, dSearch, hideUsedInCourse]);

  const selectedQuestions = useMemo(() => {
    const map = new Map(bank.map((q) => [q.id, q]));
    return selectedIds.map((id) => map.get(id) ?? ({ id, statement: "(pregunta no cargada)" } as any));
  }, [selectedIds, bank]);

  function touch() {
    if (createdExamId && !isEdit) setCreatedExamId(null);
    setHasChanges(true);
  }

  function toggleTopic(id: string) {
    touch();
    setTopicIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelect(questionId: string) {
    touch();
    setSelectedIds((prev) =>
      prev.includes(questionId) ? prev.filter((x) => x !== questionId) : [...prev, questionId]
    );
  }

  function moveSelected(id: string, dir: -1 | 1) {
    touch();
    setSelectedIds((prev) => {
      const i = prev.indexOf(id);
      if (i === -1) return prev;
      const j = i + dir;
      if (j < 0 || j >= prev.length) return prev;
      const copy = prev.slice();
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
      return copy;
    });
  }

  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  function reorderSelected(fromId: string, toId: string) {
    if (fromId === toId) return;
    touch();
    setSelectedIds((prev) => {
      const from = prev.indexOf(fromId);
      const to = prev.indexOf(toId);
      if (from === -1 || to === -1) return prev;
      const copy = prev.slice();
      copy.splice(from, 1);
      copy.splice(to, 0, fromId);
      return copy;
    });
  }

  function removeSelected(id: string) {
    touch();
    setSelectedIds((prev) => prev.filter((x) => x !== id));
  }

  function parsePoints(raw: string | undefined): number | null {
    if (raw === undefined || raw.trim() === "") return null;
    const n = Number(raw.replace(",", "."));
    return Number.isFinite(n) ? n : NaN;
  }

  const totalPoints = useMemo(
    () =>
      selectedIds.reduce((sum, id) => {
        const n = parsePoints(points[id]);
        return sum + (n !== null && Number.isFinite(n) ? n : 0);
      }, 0),
    [selectedIds, points]
  );

  function setQuestionPoints(id: string, value: string) {
    touch();
    setPoints((prev) => ({ ...prev, [id]: value }));
  }

  function applyBulkPoints() {
    if (parsePoints(bulkPoints) === null || Number.isNaN(parsePoints(bulkPoints))) return;
    touch();
    setPoints((prev) => {
      const next = { ...prev };
      for (const id of selectedIds) next[id] = bulkPoints;
      return next;
    });
  }

  function validate(): string | null {
    for (const id of selectedIds) {
      const n = parsePoints(points[id]);
      if (n !== null && (Number.isNaN(n) || n < 0 || n > 1000)) {
        return "Revisá los puntajes: deben ser números entre 0 y 1000.";
      }
    }
    if (!title.trim()) return "Poné un título.";
    if (!subjectId) return "Elegí una materia.";
    if (selectedIds.length === 0) return "Seleccioná al menos una pregunta.";
    return null;
  }

  async function submit() {
    setError("");
    const err = validate();
    if (err) {
      setError(err);
      toast.error(err);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || undefined,
        questionIds: selectedIds,
        headerFields: headerFieldsText.split("\n").map(s => s.trim()).filter(Boolean),
        courseId: courseId || null,
        examDate: examDate || null,
        points: Object.fromEntries(selectedIds.map((id) => [id, parsePoints(points[id])])),
      };

      if (isEdit && editId) {
        await tryUpdateExam(editId, payload);
        toast.success("Cambios guardados correctamente");
        // No reseteamos createdExamId, se mantiene el del editId
      } else {
        const created = await tryCreateExam(payload);
        setCreatedExamId(created.id);
        toast.success(isDuplicate ? "Examen duplicado" : "Examen creado");
      }
      setHasChanges(false);
    } catch (e: any) {
      const action = isEdit ? "actualizando" : "creando";
      setError(e?.message ?? `Error ${action} examen`);
      toast.error(e?.message ?? `Error ${action} examen`);
    } finally {
      setSaving(false);
    }
  }

  async function downloadPdf(options?: PdfOptions, format: ExportFormat = "pdf") {
    setError("");
    if (!createdExamId) return;

    try {
      // Construir query params si hay opciones
      let url = `/exams/${createdExamId}/export/pdf`;
      url = `${url.replace(/\/pdf$/, `/${format}`)}${pdfQuery(options)}`;

      const blob = await apiBlob(url);
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `${safeName(title)}${pdfFileSuffix(options)}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(blobUrl);
      toast.success("PDF descargado");
    } catch (e: any) {
      setError(e?.message ?? "Error descargando PDF");
      toast.error(e?.message ?? "Error descargando PDF");
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900 dark:text-white">
            {isEdit ? "Editar examen" : (isDuplicate ? "Duplicar examen" : "Generador Manual")}
          </h1>
          <p className="mt-1 text-sm text-gray-600 dark:text-slate-400">
            {isEdit ? "Modificá el título, descripción o selección de preguntas." : "Seleccioná preguntas manualmente desde tu banco."}
          </p>
        </div>

        <div className="flex flex-col items-end gap-2">
          {(!title.trim() || !subjectId) && (
            <span className="text-xs text-amber-600 dark:text-amber-400">
              Falta {!title.trim() && !subjectId ? "el título y la materia" : !title.trim() ? "el título" : "la materia"} para continuar
            </span>
          )}
          <div className="flex gap-3">
            <a
              href="/exams"
              className="inline-flex h-9 items-center rounded-md border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-medium text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700 transition"
            >
              Volver
            </a>
            <button
              onClick={submit}
              disabled={saving || !title.trim() || !subjectId || (isEdit && !hasChanges)}
              className="inline-flex h-9 items-center rounded-md bg-blue-600 px-4 text-sm font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition"
            >
              {saving ? "Guardando..." : (isEdit ? "Guardar cambios" : (isDuplicate ? "Duplicar examen" : "Crear examen"))}
            </button>
          </div>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-6 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 p-4 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {/* Success */}
      {createdExamId && (
        <div className="mb-6 rounded-lg border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-900/20 p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="text-sm text-blue-900 dark:text-blue-400">
              <b>Examen creado:</b>{" "}
              <span className="font-mono text-xs text-blue-800 dark:text-blue-300">{createdExamId}</span>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => downloadPdf()}
                className="inline-flex h-8 items-center rounded-md border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-700 transition"
              >
                PDF estándar
              </button>
              <button
                type="button"
                onClick={() => setShowCustomizeModal(true)}
                className="inline-flex h-8 items-center rounded-md border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-700 transition"
              >
                Personalizar
              </button>
              <button
                type="button"
                onClick={() => router.push("/exams")}
                className="inline-flex h-8 items-center rounded-md border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-700 transition"
              >
                Ir a exámenes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Form */}
      <section className="mb-6 rounded-2xl border border-gray-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/50 backdrop-blur p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">1</span>
          <div>
            <h2 className="text-lg font-semibold leading-tight text-gray-900 dark:text-white">Datos del examen</h2>
            <p className="text-sm text-gray-500 dark:text-slate-400">
              Completá el título y la materia para poder elegir preguntas.
            </p>
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-6">
          <label className="grid gap-1.5 md:col-span-4">
            <span className="text-sm font-medium text-gray-700 dark:text-slate-300">Título <span className="text-red-500">*</span></span>
            <input
              value={title}
              onChange={(e) => {
                touch();
                setTitle(e.target.value);
              }}
              placeholder="Ej: Parcial de Fracciones"
              className="h-11 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-gray-900 dark:text-white outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </label>

          <label className="grid gap-1.5 md:col-span-2">
            <span className="text-sm font-medium text-gray-700 dark:text-slate-300">Materia <span className="text-red-500">*</span></span>
            <SelectPretty
              value={subjectId}
              onChange={(e) => {
                const newVal = e.target.value;
                if (selectedIds.length > 0 && newVal !== subjectId) {
                  setConfirmSubjectChange({ isOpen: true, pendingId: newVal });
                } else {
                  touch();
                  setSubjectId(newVal);
                }
              }}
            >
              <option value="">— Seleccionar —</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </SelectPretty>
          </label>

          <label className="grid gap-1.5 md:col-span-6">
            <span className="text-sm font-medium text-gray-700 dark:text-slate-300">Descripción <span className="font-normal text-gray-400">(opcional)</span></span>
            <input
              value={description}
              onChange={(e) => {
                touch();
                setDescription(e.target.value);
              }}
              placeholder="Ej: Unidad 3, primer cuatrimestre"
              className="h-11 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-gray-900 dark:text-white outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </label>

          <label className="grid gap-1.5 md:col-span-3">
            <span className="text-sm font-medium text-gray-700 dark:text-slate-300">
              Curso <span className="font-normal text-gray-400">(opcional)</span>
              <span className="text-gray-300"> · </span>
              <a href="/courses" className="font-normal text-blue-600 hover:underline">administrar</a>
            </span>
            <select
              value={courseId}
              onChange={(e) => {
                touch();
                setCourseId(e.target.value);
              }}
              className="h-11 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-gray-900 dark:text-white outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">— Sin curso —</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {courseLabel(c)}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1.5 md:col-span-3">
            <span className="text-sm font-medium text-gray-700 dark:text-slate-300">Fecha del examen <span className="font-normal text-gray-400">(opcional)</span></span>
            <input
              type="date"
              value={examDate}
              onChange={(e) => {
                touch();
                setExamDate(e.target.value);
              }}
              className="h-11 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-gray-900 dark:text-white outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </label>

          <label className="grid gap-1.5 md:col-span-6">
            <span className="text-sm font-medium text-gray-700 dark:text-slate-300">Encabezado de la hoja <span className="font-normal text-gray-400">(opcional)</span></span>
            <textarea
              value={headerFieldsText}
              onChange={(e) => {
                touch();
                setHeaderFieldsText(e.target.value);
              }}
              rows={2}
              className="rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-gray-900 dark:text-white outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              placeholder="Docente:&#10;Alumno:&#10;Fecha:"
            />
            <span className="text-xs text-gray-500 dark:text-slate-400">
              Un campo por línea. Salen arriba del examen para que el alumno los complete.
            </span>
          </label>
        </div>
      </section>

      {/* Main content */}
      <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        {/* Bank */}
        <section className="rounded-2xl border border-gray-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/50 backdrop-blur p-6 shadow-sm">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">2</span>
            <div>
              <h2 className="text-lg font-semibold leading-tight text-gray-900 dark:text-white">Banco de preguntas</h2>
              <p className="text-sm text-gray-500 dark:text-slate-400">Tildá las que quieras en tu examen.</p>
            </div>
          </div>

          {/* Topics */}
          {topics.length > 0 && (
            <div className="mb-4">
              <div className="text-xs font-medium text-gray-500 dark:text-slate-500 mb-2">Temas</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {topics.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={topicIds.includes(t.id)}
                      onChange={() => toggleTopic(t.id)}
                      className="h-4 w-4 rounded border-gray-300 dark:border-slate-700 text-blue-600 focus:ring-2 focus:ring-blue-500/20"
                    />
                    <span className="text-gray-700 dark:text-slate-300">{t.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <label className="grid gap-2">
              <span className="text-xs font-medium text-gray-500 dark:text-slate-500">Buscar</span>
              <input
                value={search}
                onChange={(e) => {
                  touch();
                  setSearch(e.target.value);
                }}
                placeholder="Escribí y filtra..."
                className="h-10 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-gray-900 dark:text-white outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
            </label>

            <label className="grid gap-2">
              <span className="text-xs font-medium text-gray-500 dark:text-slate-500">Tipo</span>
              <SelectPretty
                value={typeFilter}
                onChange={(e) => {
                  touch();
                  setTypeFilter(e.target.value as any);
                }}
              >
                <option value="ALL">Todos</option>
                <option value="MULTIPLE_CHOICE">Multiple choice</option>
                <option value="TRUE_FALSE">Verdadero / Falso</option>
                <option value="MULTI_TRUE_FALSE">Múltiple V/F</option>
                <option value="FILL_IN">Completar</option>
                <option value="OPEN">De desarrollo</option>
              </SelectPretty>
            </label>

            <label className="grid gap-2">
              <span className="text-xs font-medium text-gray-500 dark:text-slate-500">Dificultad</span>
              <SelectPretty
                value={diffFilter}
                onChange={(e) => {
                  touch();
                  setDiffFilter(e.target.value as any);
                }}
              >
                <option value="ALL">Todas</option>
                <option value="easy">Fácil</option>
                <option value="medium">Medio</option>
                <option value="hard">Difícil</option>
              </SelectPretty>
            </label>
          </div>

          {courseId && (
            <label className="mb-3 flex items-center gap-2 text-sm text-gray-700 dark:text-slate-300">
              <input type="checkbox" checked={hideUsedInCourse} onChange={(e) => setHideUsedInCourse(e.target.checked)} />
              Ocultar las preguntas que ya le tomaste a este curso
            </label>
          )}

          {/* Questions */}
          {bankLoading ? (
            <div className="text-sm text-gray-600 dark:text-slate-400">Cargando preguntas...</div>
          ) : (
            <div className="grid gap-2 max-h-[600px] overflow-y-auto">
              {filteredBank.map((q) => (
                <label
                  key={q.id}
                  className="flex items-start gap-3 rounded-lg border border-gray-200 dark:border-slate-800 p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800 transition"
                >
                  <input
                    type="checkbox"
                    checked={selectedSet.has(q.id)}
                    onChange={() => toggleSelect(q.id)}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 dark:border-slate-700 text-blue-600 focus:ring-2 focus:ring-blue-500/20"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">{renderLatex(q.statement)}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-slate-500">
                      <span>{labelType(q.type)} · {labelDifficulty(q.difficulty)}</span>
                      {q.usedInCourse ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                          ya la tomaste a este curso
                        </span>
                      ) : q.usedInExams ? (
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 dark:bg-slate-800">
                          usada en {q.usedInExams} examen{q.usedInExams === 1 ? "" : "es"}
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">nueva</span>
                      )}
                    </div>
                  </div>
                </label>
              ))}
              {filteredBank.length === 0 && (
                <div className="text-sm text-gray-600 dark:text-slate-400">No hay preguntas con esos filtros.</div>
              )}
            </div>
          )}
        </section>

        {/* Selected */}
        <section className="self-start rounded-2xl border border-gray-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/50 backdrop-blur p-6 shadow-sm lg:sticky lg:top-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">3</span>
              <div>
                <h2 className="text-lg font-semibold leading-tight text-gray-900 dark:text-white">
                  Tu examen ({selectedIds.length})
                </h2>
                <p className="text-sm text-gray-500 dark:text-slate-400">Ordená y asigná puntaje.</p>
              </div>
            </div>
            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  Total: {String(Math.round(totalPoints * 100) / 100).replace(".", ",")} pts
                </span>
                <input
                  value={bulkPoints}
                  onChange={(e) => setBulkPoints(e.target.value)}
                  inputMode="decimal"
                  placeholder="pts"
                  aria-label="Puntaje para todas"
                  className="h-7 w-14 rounded border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs text-gray-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={applyBulkPoints}
                  className="h-7 rounded border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 font-medium text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700"
                >
                  Aplicar a todas
                </button>
              </div>
            )}
          </div>

          {selectedIds.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-300 dark:border-slate-700 px-4 py-10 text-center text-sm text-gray-500 dark:text-slate-400">
              Todavía no elegiste preguntas.
              <br />
              Tildalas en el banco y aparecerán acá.
            </div>
          ) : (
            <ol className="grid gap-3 max-h-[600px] overflow-y-auto">
              {selectedQuestions.map((q: any, idx) => (
                <li
                  key={q.id}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    setOverId(q.id);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId) reorderSelected(dragId, q.id);
                    setDragId(null);
                    setOverId(null);
                  }}
                  className={`rounded-lg border p-3 transition ${
                    dragId === q.id
                      ? "opacity-40 border-gray-200 dark:border-slate-800"
                      : overId === q.id && dragId
                        ? "border-blue-500 ring-2 ring-blue-500/30"
                        : "border-gray-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <span
                      draggable
                      title="Arrastrá para reordenar"
                      aria-label="Arrastrar para reordenar"
                      onDragStart={(e) => {
                        const li = (e.currentTarget as HTMLElement).closest("li");
                        if (li) e.dataTransfer.setDragImage(li, 16, 16);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", q.id);
                        setDragId(q.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverId(null);
                      }}
                      className="mt-0.5 flex h-6 w-5 shrink-0 cursor-grab select-none items-center justify-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-slate-800 active:cursor-grabbing"
                    >
                      ⠿
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-gray-900 dark:text-white">
                        {idx + 1}. {q.statement ? renderLatex(q.statement) : "(sin enunciado)"}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="mr-auto flex items-center gap-1.5 text-xs text-gray-600 dark:text-slate-400">
                      Puntaje
                      <input
                        value={points[q.id] ?? ""}
                        onChange={(e) => setQuestionPoints(q.id, e.target.value)}
                        inputMode="decimal"
                        placeholder="—"
                        className="h-7 w-16 rounded border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs text-gray-900 dark:text-white"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => moveSelected(q.id, -1)}
                      disabled={idx === 0}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSelected(q.id, 1)}
                      disabled={idx === selectedIds.length - 1}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSelected(q.id)}
                      className="inline-flex h-7 items-center rounded border border-red-300 dark:border-red-900/50 bg-white dark:bg-slate-800 px-2 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                    >
                      Quitar
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {/* PDF Customize Modal */}
      <PdfCustomizeModal
        isOpen={showCustomizeModal}
        onClose={() => setShowCustomizeModal(false)}
        onDownload={(options, format) => downloadPdf(options, format)}
      />

      <ConfirmModal
        isOpen={confirmSubjectChange.isOpen}
        title="¿Cambiar de materia?"
        message="Si cambias de materia ahora, se perderá la selección actual de preguntas. ¿Deseas continuar?"
        confirmLabel="Sí, cambiar"
        cancelLabel="No, mantener"
        tone="warning"
        onConfirm={() => {
          setSelectedIds([]);
          setTopicIds([]);
          setSubjectId(confirmSubjectChange.pendingId);
          setConfirmSubjectChange({ isOpen: false, pendingId: "" });
          touch();
        }}
        onCancel={() => setConfirmSubjectChange({ isOpen: false, pendingId: "" })}
      />
    </div>
  );
}
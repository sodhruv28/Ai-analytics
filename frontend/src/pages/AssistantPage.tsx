import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, MessageSquarePlus, Send, Wrench } from "lucide-react";
import { apiFetch } from "../api/client";
import { ChartRenderer } from "../components/ChartRenderer";
import { ChatMarkdown } from "../components/ChatMarkdown";
import { Skeleton } from "../components/Skeleton";
import type { ChatAskResponse, ChatMessage } from "../types/api";

interface ChatSessionItem {
  id: string;
  title: string;
  created_at: string;
}

const STARTERS = [
  "Compare engagement rate across Instagram, Facebook, LinkedIn, and YouTube",
  "Which content formats drive the most views and saves?",
  "What are our top website traffic channels in GA4?",
  "Summarize the uploaded Excel datasets",
];

export function AssistantPage() {
  const qc = useQueryClient();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const { data: sessions = [], isLoading: sessionsLoading } = useQuery<ChatSessionItem[]>({
    queryKey: ["chat-sessions"],
    queryFn: () => apiFetch<ChatSessionItem[]>("/api/v1/chat/sessions"),
  });

  const { data: messages = [], isLoading: messagesLoading } = useQuery<ChatMessage[]>({
    queryKey: ["chat-messages", sessionId],
    enabled: Boolean(sessionId),
    queryFn: () => apiFetch<ChatMessage[]>(`/api/v1/chat/sessions/${sessionId}/messages`),
  });

  // Scroll conversation stream cleanly to newest turn.
  useEffect(() => {
    scrollContainerRef.current?.scrollTo({
      top: scrollContainerRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, optimisticUserMsg]);

  const askMutation = useMutation({
    mutationFn: (q: string) =>
      apiFetch<ChatAskResponse>("/api/v1/chat/ask", {
        method: "POST",
        body: JSON.stringify({ question: q, session_id: sessionId }),
      }),
    onSuccess: (res) => {
      setOptimisticUserMsg(null);
      setSessionId(res.session_id);
      void qc.invalidateQueries({ queryKey: ["chat-sessions"] });
      void qc.invalidateQueries({ queryKey: ["chat-messages", res.session_id] });
    },
    onError: () => {
      setOptimisticUserMsg(null);
    },
  });

  const sendQuestion = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || askMutation.isPending) return;
    setQuestion("");
    setOptimisticUserMsg(trimmed);
    askMutation.mutate(trimmed);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendQuestion(question);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 lg:grid lg:grid-cols-4">
      {/* Mobile Session Bar */}
      <div className="flex shrink-0 items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:hidden">
        <select
          value={sessionId ?? ""}
          onChange={(e) => setSessionId(e.target.value || null)}
          aria-label="Select conversation"
          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-[#5B5CE6]"
        >
          <option value="">New conversation</option>
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setSessionId(null)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#5B5CE6] px-3 py-2 text-xs font-semibold text-white"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          New
        </button>
      </div>

      {/* Desktop Sessions Sidebar */}
      <div className="hidden min-h-0 flex-col rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:flex">
        <button
          type="button"
          onClick={() => setSessionId(null)}
          className="mb-3 flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#5B5CE6] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#4B4CD6]"
        >
          <MessageSquarePlus className="h-4 w-4" />
          New Chat
        </button>

        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
          {sessionsLoading ? (
            [1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-8 w-full rounded-xl" />
            ))
          ) : sessions.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-slate-400">
              Your conversation history will appear here.
            </p>
          ) : (
            sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSessionId(s.id)}
                className={`w-full truncate rounded-xl px-3 py-2 text-left text-xs transition ${
                  sessionId === s.id
                    ? "bg-[#EEF0FF] font-semibold text-[#5B5CE6]"
                    : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {s.title}
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Chat Conversation Panel */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-3">
        <div className="flex shrink-0 items-center gap-2.5 border-b border-slate-100 px-5 py-3.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#5B5CE6]">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">AI Analytics Copilot</h2>
            <p className="text-[11px] text-slate-400">
              Strictly grounded in PostgreSQL social, GA4, and Excel metrics
            </p>
          </div>
        </div>

        <div
          ref={scrollContainerRef}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#F8F9FC] p-5"
        >
          {!sessionId && !optimisticUserMsg && (
            <div className="mx-auto max-w-xl py-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                Ask anything about your internal company analytics
              </p>
              <div className="mt-4 grid gap-2 text-left sm:grid-cols-2">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => sendQuestion(s)}
                    className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600 shadow-2xs transition hover:border-[#5B5CE6] hover:text-slate-900"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messagesLoading && sessionId ? (
            <div className="space-y-4">
              <div className="flex justify-end">
                <Skeleton className="h-10 w-56 rounded-2xl bg-indigo-200/60" />
              </div>
              <div className="flex justify-start">
                <div className="w-full max-w-lg space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
                  <Skeleton className="h-3 w-4/5" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
              <div className="flex justify-end">
                <Skeleton className="h-10 w-44 rounded-2xl bg-indigo-200/60" />
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${
                  m.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-2xl rounded-2xl px-4 py-3 ${
                    m.role === "user"
                      ? "bg-[#5B5CE6] text-[13px] leading-relaxed text-white"
                      : "border border-slate-200/90 bg-white text-slate-800 shadow-2xs"
                  }`}
                >
                  {m.role === "user" ? (
                    <div className="whitespace-pre-wrap">{m.content}</div>
                  ) : (
                    <ChatMarkdown content={m.content} />
                  )}
                  {m.tool_calls && m.tool_calls.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
                      {m.tool_calls.map((tc, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 rounded-md bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-medium text-[#5B5CE6]"
                        >
                          <Wrench className="h-3 w-3" />
                          {tc.tool}
                        </span>
                      ))}
                    </div>
                  )}
                  {m.chart_spec && (
                    <div className="mt-3">
                      <ChartRenderer spec={m.chart_spec} height={220} />
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {optimisticUserMsg && (
            <div className="flex flex-col items-end">
              <div className="max-w-2xl rounded-2xl bg-[#5B5CE6] px-4 py-3 text-[13px] leading-relaxed text-white">
                <div className="whitespace-pre-wrap">{optimisticUserMsg}</div>
              </div>
            </div>
          )}

          {askMutation.isPending && (
            <div className="flex flex-col items-start">
              <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 shadow-2xs">
                <span className="flex gap-1">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#5B5CE6] [animation-delay:-0.3s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#5B5CE6] [animation-delay:-0.15s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#5B5CE6]" />
                </span>
                <span>Querying workspace analytics database...</span>
              </div>
            </div>
          )}

          {askMutation.isError && (
            <p className="text-xs text-rose-600">
              {(askMutation.error as Error).message}
            </p>
          )}
        </div>

        <form
          onSubmit={onSubmit}
          className="flex shrink-0 gap-2 border-t border-slate-100 bg-white p-4"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about social metrics, GA4, or Excel sheets..."
            className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
          />
          <button
            type="submit"
            disabled={askMutation.isPending || !question.trim()}
            aria-label="Send message"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#5B5CE6] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#4B4CD6] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}

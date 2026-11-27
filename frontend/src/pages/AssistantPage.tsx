import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Plus, Send, Wrench } from "lucide-react";
import { apiFetch } from "../api/client";
import { ChartRenderer } from "../components/ChartRenderer";
import type { ChatAskResponse, ChatMessage } from "../types/api";

const STARTER_PROMPTS = [
  "How did our social media and website perform over the last 30 days?",
  "Which posts went viral and what topics performed best?",
  "Compare our Instagram reach vs LinkedIn impressions.",
  "Summarize our uploaded Company Marketing KPIs Excel dataset.",
];

export function AssistantPage() {
  const queryClient = useQueryClient();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ["chat-sessions"],
    queryFn: () =>
      apiFetch<Array<{ id: string; title: string; created_at: string }>>("/api/v1/chat/sessions"),
  });

  const messagesQuery = useQuery({
    queryKey: ["chat-messages", sessionId],
    enabled: Boolean(sessionId),
    queryFn: () => apiFetch<ChatMessage[]>(`/api/v1/chat/sessions/${sessionId}/messages`),
  });

  async function askQuestion(text: string) {
    if (!text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const resp = await apiFetch<ChatAskResponse>("/api/v1/chat/ask", {
        method: "POST",
        body: JSON.stringify({ question: text.trim(), session_id: sessionId }),
      });
      setSessionId(resp.session_id);
      setQuestion("");
      await queryClient.invalidateQueries({ queryKey: ["chat-sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["chat-messages", resp.session_id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to query assistant");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid h-[calc(100vh-5rem)] gap-4 lg:grid-cols-4">
      <div className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <button
          onClick={() => setSessionId(null)}
          className="mb-3 inline-flex items-center justify-center gap-2 rounded-xl bg-[#5B5CE6] px-3 py-2 text-xs font-semibold text-white hover:bg-[#4F46E5]"
        >
          <Plus className="h-4 w-4" />
          New Chat
        </button>
        <div className="flex-1 space-y-1 overflow-y-auto">
          {(sessionsQuery.data ?? []).map((s) => (
            <button
              key={s.id}
              onClick={() => setSessionId(s.id)}
              className={`w-full truncate rounded-xl px-3 py-2 text-left text-xs font-medium ${
                sessionId === s.id
                  ? "bg-[#EEF0FF] text-[#4F46E5]"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              {s.title}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-3">
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#F8F9FC] p-5">
          {!sessionId && (
            <div className="space-y-4 py-8">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Bot className="h-5 w-5 text-[#5B5CE6]" />
                Ask your Company AI Analytics Assistant
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {STARTER_PROMPTS.map((p) => (
                  <button
                    key={p}
                    onClick={() => void askQuestion(p)}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 text-left text-xs font-medium text-slate-700 shadow-2xs hover:border-[#5B5CE6]"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(messagesQuery.data ?? []).map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-3xl rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-[#5B5CE6] text-white"
                    : "border border-slate-200 bg-white text-slate-800 shadow-2xs"
                }`}
              >
                {m.content}
              </div>
              {m.tool_calls && m.tool_calls.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {m.tool_calls.map((tc, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-500"
                    >
                      <Wrench className="h-3 w-3 text-[#5B5CE6]" />
                      {tc.tool}
                    </span>
                  ))}
                </div>
              )}
              {m.chart_spec && (
                <div className="mt-3 w-full max-w-2xl">
                  <ChartRenderer spec={m.chart_spec} height={240} />
                </div>
              )}
            </div>
          ))}

          {sending && <div className="text-xs text-slate-500">Analyzing verified metrics with Gemini...</div>}
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {error}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askQuestion(question);
          }}
          className="flex gap-2 border-t border-slate-100 bg-white p-4"
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about social posts, viral reels, GA4 traffic, or Excel KPIs..."
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#5B5CE6] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#5B5CE6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
}

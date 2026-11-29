import { useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { Subtask } from "@/types/models";

const SUGGEST_ENDPOINT = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/suggest-subtasks`;

// Reads and saves the subtasks (checklist items) of one task.
// Each change is saved to the database right away; no "Save" button needed.
export function useSubtasks(taskId?: string) {
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const supabase = useMemo(
    () =>
      createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
      ),
    []
  );

  useEffect(() => {
    if (!taskId) return;

    const fetchSubtasks = async () => {
      const { data, error } = await supabase
        .from("subtasks")
        .select("*")
        .eq("task_id", taskId)
        .order("position", { ascending: true })
        .order("created_at", { ascending: true });

      if (error) {
        console.error("Error fetching subtasks:", error);
        setError(error.message);
      } else {
        setSubtasks(data || []);
        setError(null);
      }
      setIsLoading(false);
    };

    fetchSubtasks();
  }, [taskId, supabase]);

  const addSubtask = async (title: string) => {
    const trimmed = title.trim();
    if (!taskId || !trimmed) return;

    const nextPosition =
      subtasks.length > 0
        ? Math.max(...subtasks.map((s) => s.position)) + 1
        : 0;

    const { data, error } = await supabase
      .from("subtasks")
      .insert({ task_id: taskId, title: trimmed, position: nextPosition })
      .select()
      .single();

    if (error) throw error;
    setSubtasks((prev) => [...prev, data]);
  };

  const toggleSubtask = async (subtaskId: string, done: boolean) => {
    const { error } = await supabase
      .from("subtasks")
      .update({ done })
      .eq("subtask_id", subtaskId);

    if (error) throw error;
    setSubtasks((prev) =>
      prev.map((s) => (s.subtask_id === subtaskId ? { ...s, done } : s))
    );
  };

  const deleteSubtask = async (subtaskId: string) => {
    const { error } = await supabase
      .from("subtasks")
      .delete()
      .eq("subtask_id", subtaskId);

    if (error) throw error;
    setSubtasks((prev) => prev.filter((s) => s.subtask_id !== subtaskId));
  };

  // Ask the suggest-subtasks Edge Function (OpenAI) for steps; it saves them and
  // returns the new rows.
  const suggestSubtasks = async () => {
    if (!taskId) return 0;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw new Error("Please sign in again");

    const response = await fetch(SUGGEST_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ task_id: taskId }),
    });

    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(body?.error || "Failed to suggest subtasks");
    }

    const added = (body || []) as Subtask[];
    setSubtasks((prev) => [...prev, ...added]);
    return added.length;
  };

  return {
    subtasks,
    isLoading,
    error,
    suggestSubtasks,
    addSubtask,
    toggleSubtask,
    deleteSubtask,
  };
}

"use client";

import { useState } from "react";
import { Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/hooks/use-toast";
import { useSubtasks } from "@/hooks/useSubtasks";
import { cn } from "@/lib/utils";

// The checklist shown on the task page. It sits inside the task's <form>, so the
// buttons use type="button" and Enter is caught, so they don't submit the task form.
export function SubtaskList({ taskId }: { taskId: string }) {
  const {
    subtasks,
    isLoading,
    error,
    suggestSubtasks,
    addSubtask,
    toggleSubtask,
    deleteSubtask,
  } = useSubtasks(taskId);
  const { toast } = useToast();
  const [newTitle, setNewTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [suggesting, setSuggesting] = useState(false);

  const handleSuggest = async () => {
    if (suggesting) return;
    try {
      setSuggesting(true);
      const count = await suggestSubtasks();
      toast({
        title: "✨ Steps suggested",
        description: `AI added ${count} step${count === 1 ? "" : "s"}`,
      });
    } catch (err) {
      showError("AI suggestion failed", err);
    } finally {
      setSuggesting(false);
    }
  };

  const doneCount = subtasks.filter((s) => s.done).length;

  const showError = (title: string, err: any) =>
    toast({
      title: `❌ ${title}`,
      description: err?.message || "Something went wrong",
      variant: "destructive",
    });

  const handleAdd = async () => {
    if (!newTitle.trim() || adding) return;
    try {
      setAdding(true);
      await addSubtask(newTitle);
      setNewTitle("");
    } catch (err) {
      showError("Could not add subtask", err);
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="grid w-full items-center gap-1.5">
      <Label>
        Subtasks{" "}
        {subtasks.length > 0 && (
          <span className="text-muted-foreground font-normal">
            ({doneCount}/{subtasks.length} done)
          </span>
        )}
      </Label>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading subtasks...</p>
      ) : (
        <ul className="space-y-1">
          {subtasks.map((s) => (
            <li
              key={s.subtask_id}
              className="flex items-center gap-2 rounded-md border px-3 py-2"
            >
              <Checkbox
                checked={s.done}
                onCheckedChange={(checked) =>
                  toggleSubtask(s.subtask_id, checked as boolean).catch((err) =>
                    showError("Could not update subtask", err)
                  )
                }
              />
              <span
                className={cn(
                  "flex-1 text-sm",
                  s.done && "line-through text-muted-foreground"
                )}
              >
                {s.title}
              </span>
              {s.source === "ai" && (
                <span
                  className="text-xs text-purple-600"
                  title="Suggested by AI"
                  aria-label="Suggested by AI"
                >
                  ✨ AI
                </span>
              )}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Delete subtask"
                onClick={() =>
                  deleteSubtask(s.subtask_id).catch((err) =>
                    showError("Could not delete subtask", err)
                  )
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        <Input
          placeholder="Add a subtask..."
          value={newTitle}
          maxLength={200}
          onChange={(e) => setNewTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAdd();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          onClick={handleAdd}
          disabled={!newTitle.trim() || adding}
        >
          <Plus className="mr-1 h-4 w-4" />
          Add
        </Button>
      </div>

      <Button
        type="button"
        variant="secondary"
        onClick={handleSuggest}
        disabled={suggesting || isLoading}
      >
        {suggesting ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="mr-2 h-4 w-4" />
        )}
        {suggesting ? "Thinking..." : "Suggest steps with AI"}
      </Button>
    </div>
  );
}

// suggest-subtasks: asks OpenAI to break a task into small steps and saves them as
// subtasks (source = 'ai').
//
// The browser sends { task_id }. The function reads the task with the user's own login
// token, so Row Level Security makes sure a user can only do this for their own tasks.
// The OpenAI key stays on the server (Supabase secret OPENAI_API_KEY).

// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import OpenAI from "npm:openai";
import { SUPABASE_PUBLISHABLE_KEY } from "../_shared/supabaseKeys.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");

const OPENAI_MODEL = "gpt-4o-mini";

// At most this many AI steps per click, and at most this many subtasks per task.
const MAX_NEW_STEPS = 6;
const MAX_SUBTASKS_PER_TASK = 30;
const MAX_STEP_LENGTH = 200; // same limit as the title column in 9_subtasks.sql

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Tidy one step: trim, drop list markers like "1." or "-", single spaces.
function cleanStep(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_STEP_LENGTH);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    const { task_id } = await req.json();
    if (!task_id) throw new Error("task_id is required");

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header");

    const supabaseClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
    } = await supabaseClient.auth.getUser();
    if (!user) throw new Error("No user found");

    // The task (Row Level Security: only the user's own task is found).
    const { data: task, error: taskError } = await supabaseClient
      .from("tasks")
      .select("task_id, title, description")
      .eq("task_id", task_id)
      .single();
    if (taskError || !task) throw new Error("Task not found");

    // The subtasks it already has, so the AI doesn't repeat them.
    const { data: existing, error: existingError } = await supabaseClient
      .from("subtasks")
      .select("title, position")
      .eq("task_id", task_id);
    if (existingError) throw existingError;

    const existingRows = existing ?? [];
    if (existingRows.length >= MAX_SUBTASKS_PER_TASK) {
      throw new Error(
        `This task already has ${existingRows.length} subtasks (the limit is ${MAX_SUBTASKS_PER_TASK}).`
      );
    }

    const existingTitles = existingRows.map((s: { title: string }) => s.title);
    const room = Math.min(MAX_NEW_STEPS, MAX_SUBTASKS_PER_TASK - existingRows.length);

    console.log(`🔄 Suggesting subtasks for task ${task_id}...`);

    const prompt = `You help a user break a task from their to-do list into small, concrete steps.

Task title: "${task.title}"
Task description: "${task.description ?? ""}"
Steps the user already has: ${
      existingTitles.length > 0 ? existingTitles.map((t) => `"${t}"`).join(", ") : "none"
    }

Rules:
1. Suggest between 3 and ${room} NEW steps that together finish the task, in the order to do them.
2. Do not repeat or reword the steps the user already has.
3. Each step starts with a verb, is specific, and is at most 80 characters.
4. Write the steps in the same language as the task title.

Reply with JSON only, in this form: {"steps": ["first step", "second step"]}`;

    const openai = new OpenAI({ apiKey: OPENAI_API_KEY });
    const completion = await openai.chat.completions.create({
      model: OPENAI_MODEL,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
      temperature: 0.4,
      max_tokens: 400,
    });

    const content = completion.choices[0].message.content ?? "{}";
    let rawSteps: unknown[] = [];
    try {
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed.steps)) rawSteps = parsed.steps;
    } catch {
      // Not valid JSON: handled below as "no steps".
    }

    // Clean the steps, drop empty ones and ones the user already has.
    const seen = new Set(existingTitles.map((t) => t.toLowerCase()));
    const steps: string[] = [];
    for (const raw of rawSteps) {
      const step = cleanStep(raw);
      if (!step || seen.has(step.toLowerCase())) continue;
      seen.add(step.toLowerCase());
      steps.push(step);
      if (steps.length >= room) break;
    }

    console.log(`✨ AI suggested ${steps.length} steps`);
    if (steps.length === 0) {
      throw new Error("The AI didn't suggest any new steps. Try again.");
    }

    // Save them after the existing subtasks, marked as coming from the AI.
    const startPosition =
      existingRows.length > 0
        ? Math.max(...existingRows.map((s: { position: number }) => s.position)) + 1
        : 0;

    const { data: inserted, error: insertError } = await supabaseClient
      .from("subtasks")
      .insert(
        steps.map((title, i) => ({
          task_id,
          user_id: user.id,
          title,
          position: startPosition + i,
          source: "ai",
        }))
      )
      .select()
      .order("position", { ascending: true });
    if (insertError) throw insertError;

    return jsonResponse(inserted);
  } catch (error) {
    // Errors from Supabase are not always Error objects, but have a message.
    const message = (error as { message?: string })?.message ?? String(error);
    console.error("Error in suggest-subtasks:", message);
    return jsonResponse({ error: message }, 400);
  }
});

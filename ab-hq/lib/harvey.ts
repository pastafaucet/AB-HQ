import "server-only";
import Anthropic from "@anthropic-ai/sdk";

// Harvey daily summaries → case updates (2026-11-28). Harvey (the firm's AI)
// emails Andy a daily summary of his work email. He pastes it into Work →
// Updates; this splits it into one update per development, matched to a
// case, with a proposed task where the email asks for action. Andy reviews
// every item before anything is saved: nothing here writes.

export interface HarveyItem {
  matterId: string | null; // from the provided list only, else null
  matterMentioned: string; // how the summary named the matter
  update: string;
  isDecision: boolean;
  task: { title: string; dueDate: string | null } | null;
}

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          matter_id: {
            type: ["string", "null"],
            description:
              "The id of the case this update belongs to, chosen from the CASES list. null when no case clearly matches. Never guess between two plausible cases.",
          },
          matter_mentioned: {
            type: "string",
            description: "How the summary names the matter or parties, as written (e.g. 'Hoag', 'AB 218 Group C').",
          },
          update: {
            type: "string",
            description:
              "One or two plain sentences stating what happened, in the past tense, with names, dates and amounts kept exactly. No advice, no commentary, nothing not in the summary.",
          },
          is_decision: {
            type: "boolean",
            description:
              "true only when the summary reports a decision about what we or the client will do (e.g. 'client approved settling at $50k', 'we agreed not to oppose'). A court ruling or the other side's position is an update, not a decision.",
          },
          task: {
            type: ["object", "null"],
            properties: {
              title: { type: "string", description: "A short imperative to-do, e.g. 'Send revised stipulation to OC'." },
              due_date: { type: ["string", "null"], description: "YYYY-MM-DD if the summary gives a deadline, else null." },
            },
            required: ["title", "due_date"],
            additionalProperties: false,
            description:
              "A to-do only when the email asks Andy or his team to do something, or a deadline is set for us. null for FYIs.",
          },
        },
        required: ["matter_id", "matter_mentioned", "update", "is_decision", "task"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
} as const;

const SYSTEM = `You read a daily digest of a litigation partner's work email, written by another AI (Harvey), and split it into case updates for his case files.

Rules:
- One item per distinct development on a matter. Several developments on one matter are several items. Skip pleasantries, scheduling chatter with no substance, newsletters and marketing.
- Match each item to a case from the CASES list by its name, client, parties or billing name. If none clearly matches, or two could, set matter_id to null and keep matter_mentioned as written.
- Keep facts exactly as written: names, dates, amounts, deadlines. Never add facts, advice or conclusions.
- Resolve relative dates ("Friday", "next week") against the summary date given.`;

export async function readHarveySummary(
  text: string,
  summaryDate: string,
  cases: { id: string; name: string; client: string | null; billingName: string | null }[]
): Promise<{ items: HarveyItem[]; error?: string }> {
  if (!process.env.ANTHROPIC_API_KEY) return { items: [], error: "The AI key isn't configured." };
  const list = cases
    .map((c) => `${c.id} | ${c.name}${c.client ? ` | client: ${c.client}` : ""}${c.billingName ? ` | billing: ${c.billingName}` : ""}`)
    .join("\n");
  try {
    const client = new Anthropic();
    const res = await client.messages.create({
      model: "claude-opus-5",
      max_tokens: 16000,
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: SCHEMA as unknown as Record<string, unknown> },
      },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: `Summary date: ${summaryDate}\n\nCASES (id | name | client | billing name):\n${list}\n\nHARVEY SUMMARY:\n${text}`,
        },
      ],
    });
    const block = res.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") return { items: [], error: "No answer came back." };
    const parsed = JSON.parse(block.text) as {
      items: {
        matter_id: string | null;
        matter_mentioned: string;
        update: string;
        is_decision: boolean;
        task: { title: string; due_date: string | null } | null;
      }[];
    };
    const ids = new Set(cases.map((c) => c.id));
    return {
      items: (parsed.items ?? []).map((i) => ({
        matterId: i.matter_id && ids.has(i.matter_id) ? i.matter_id : null, // only ids from the list
        matterMentioned: i.matter_mentioned ?? "",
        update: (i.update ?? "").trim(),
        isDecision: !!i.is_decision,
        task: i.task?.title
          ? { title: i.task.title.trim(), dueDate: /^\d{4}-\d{2}-\d{2}$/.test(i.task.due_date ?? "") ? i.task.due_date : null }
          : null,
      })).filter((i) => i.update),
    };
  } catch (e) {
    return { items: [], error: e instanceof Error ? e.message : "Couldn't read the summary." };
  }
}

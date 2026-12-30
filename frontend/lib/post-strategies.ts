// ─── Kinds of post ────────────────────────────────────────────────────────────
// The ids match ANGLES in backend/src/services/marketingAngles.js, which holds the
// instructions the AI follows for each one.

export const POST_KINDS = [
  { id: "educate", label: "Quick tip", hint: "One practical tip people can use today" },
  { id: "fact", label: "Did you know", hint: "A true fact about your field that most customers do not know" },
  { id: "myth-busting", label: "Bust a myth", hint: "A common belief that is wrong, and what is true instead" },
  { id: "mistakes", label: "Mistakes to avoid", hint: "What customers often get wrong, and the simple fix" },
  { id: "checklist", label: "Checklist", hint: "Short steps worth saving for later" },
  { id: "faq", label: "Answer a question", hint: "An honest answer to something customers ask before buying" },
  { id: "comparison", label: "This or that", hint: "Two options compared, and who each one suits" },
  { id: "problem-solution", label: "Solve a problem", hint: "A frustration your customers have, and how you remove it" },
  { id: "relatable-story", label: "Relatable moment", hint: "An everyday scene your customers will recognise" },
  { id: "conversation", label: "Start a conversation", hint: "A friendly question or choice people will want to answer" },
  { id: "behind-the-scenes", label: "Behind the scenes", hint: "The care and process behind what you do" },
  { id: "direct-offer", label: "Direct offer", hint: "A clear invitation to buy, book or message" },
] as const

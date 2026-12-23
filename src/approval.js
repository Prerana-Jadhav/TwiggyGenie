/** Resolve approval against the question the application actually asked. */
export function budgetReply(text, pending) {
  if (!pending || pending.expires < Date.now()) return null;
  const normalized = text
    .toLowerCase()
    .replace(/bidget|budjet/g, "budget")
    .trim();
  if (/\b(?:no|nope|cancel|don't|do not|not now)\b/.test(normalized))
    return { declined: true };
  if (/\b(?:but|if|unless|maybe|provided|not)\b/.test(normalized)) return null;
  const amounts = [...normalized.matchAll(/\d[\d,]*(?:\.\d{1,2})?/g)].map((m) =>
    Number(m[0].replaceAll(",", "")),
  );
  const yes =
    /^(?:ye+s+|yeah|yep|sure|okay|ok|haan|ha|confirmed?)(?:[\s,.!]|$)/.test(
      normalized,
    ) || /\b(?:approve|agreed|go ahead|that works)\b/.test(normalized);
  const declaration =
    /\b(?:my\s+)?budget\s+(?:is\s+|will be\s+|to\s+)?(?:₹\s*|rs\.?\s*)?\d/.test(
      normalized,
    );
  if (
    (yes || declaration) &&
    (!amounts.length || amounts.every((n) => n === pending.amount))
  )
    return { amount: pending.amount };
  return null;
}

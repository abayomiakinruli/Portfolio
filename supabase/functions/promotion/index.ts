// Tells the website which offer is running now. Read only: it takes no input, and offers are
// changed only in the dashboard, by administrators.
import { serve } from "../_shared/http.ts";
import { currentPromotion } from "../_shared/offer.ts";

// Every page asks, so one answer is reused for a few seconds. That is also the longest a closed
// offer can still be given out.
const KEEP = 5_000;
let last: { at: number; answer: ReturnType<typeof currentPromotion> } | null = null;

serve(100, async () => {
  if (!last || Date.now() - last.at > KEEP) {
    const mine = last = { at: Date.now(), answer: currentPromotion() };
    mine.answer.catch(() => { if (last === mine) last = null; }); // don't keep a failure
  }
  const { at, answer } = last, { promotion, next_change_ms } = await answer;
  const left = next_change_ms === null ? null : next_change_ms - (Date.now() - at);
  if (left !== null && left <= 0) { // it started or ended in the meantime
    last = null;
    return await currentPromotion();
  }
  return { promotion, next_change_ms: left };
});

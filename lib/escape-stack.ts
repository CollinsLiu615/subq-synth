/**
 * One Escape listener for every layer. Only the topmost layer closes, so a
 * dialog opened from a drawer does not close both at once.
 */
type Handler = () => void;

const stack: Handler[] = [];
let listening = false;

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  const handler = stack[stack.length - 1];
  if (!handler) return;
  event.preventDefault();
  event.stopPropagation();
  handler();
}

export function pushEscape(handler: Handler): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (!listening) {
    window.addEventListener("keydown", onKeyDown, true);
    listening = true;
  }
  stack.push(handler);
  return () => {
    const index = stack.lastIndexOf(handler);
    if (index >= 0) stack.splice(index, 1);
    if (stack.length === 0 && listening) {
      window.removeEventListener("keydown", onKeyDown, true);
      listening = false;
    }
  };
}

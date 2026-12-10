/** Three jack dots in the cord colours: cache, Groq, Gemini. */
export function LogoMark() {
  return (
    <span aria-hidden className="flex items-center gap-[3px]">
      {["var(--cord-cache)", "var(--cord-groq)", "var(--cord-gemini)"].map((color) => (
        <span key={color} className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}

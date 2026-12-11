/**
 * Subtle screen transition between driver screens. A CSS animation rather than
 * a JS one, so a busy main thread (or a paused JS clock) can never leave a
 * screen stuck invisible. Off with reduced motion (globals.css).
 */
export default function DriverTemplate({ children }: { children: React.ReactNode }) {
  return <div className="pf-screen-in">{children}</div>;
}

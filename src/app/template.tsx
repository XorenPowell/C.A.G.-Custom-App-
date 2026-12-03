/**
 * Re-rendered on every route change, so each screen fades in. The fade is
 * CSS only (.screen-fade in globals.css) and is off under reduced motion.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="screen-fade">{children}</div>;
}

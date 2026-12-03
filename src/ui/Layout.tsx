import type { HTMLAttributes, ReactNode } from "react";

/** Phone-first page: a single column, padded, with the bottom gap for the tab bar. */
export function Page({ children, className = "", ...rest }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return (
    <div className={`mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4 px-4 pb-6 pt-2 md:px-6 md:pt-5 ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

/** Vertical rhythm for a column of cards. */
export function Stack({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex min-w-0 flex-col gap-4 ${className}`.trim()}>{children}</div>;
}

/** Two columns from md up, one column on a phone. Pairs related panels side by side on desktop. */
export function Grid2({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 ${className}`.trim()}>{children}</div>;
}

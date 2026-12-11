"use client";
import { ThemeProvider } from "next-themes";
import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
      <Toaster position="top-center" theme="system" toastOptions={{ classNames: { toast: "!rounded-2xl !font-sans !shadow-[0_8px_30px_rgb(0_0_0/0.12)]" } }} />
    </ThemeProvider>
  );
}

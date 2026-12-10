import { cva } from "class-variance-authority";

/** Capsule buttons. Kept out of the client UI kit so server components can style links with them. */
export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[15px] font-semibold tracking-[-0.01em] transition-[background-color,color,box-shadow,transform,opacity] duration-200 ease-[var(--ease-out)] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-[18px] [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-[var(--primary-hover)]",
        secondary: "bg-field text-foreground hover:bg-[color-mix(in_oklab,var(--field),var(--foreground)_6%)]",
        outline: "bg-transparent text-foreground shadow-[inset_0_0_0_1px_var(--input)] hover:bg-field",
        ghost: "text-foreground hover:bg-field",
        danger: "bg-destructive text-destructive-foreground hover:opacity-90",
        link: "text-accent-text underline-offset-4 hover:underline px-0 h-auto active:scale-100",
      },
      size: { sm: "h-9 px-4 text-sm [&_svg]:size-4", md: "h-11 px-5", lg: "h-[52px] px-6 text-[17px]", icon: "size-10" },
      block: { true: "w-full" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

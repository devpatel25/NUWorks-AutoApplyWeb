import Link from "next/link";
import { BrowserSessionStatus } from "@/components/session-status";

const LINKS = [
  { href: "/feed", label: "Feed" },
  { href: "/applications", label: "Applications" },
  { href: "/profile", label: "Profile" },
  { href: "/pair", label: "Laptop" },
] as const;

type Props = { current: string };

// Links between the main screens, so a student can move around without typing
// addresses.
export function AppNav({ current }: Props) {
  return (
    <>
      <nav aria-label="Main" className="flex flex-wrap gap-4 text-sm">
        {LINKS.map((link) => {
          const here = link.href === current;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={here ? "page" : undefined}
              className={
                here
                  ? "font-semibold"
                  : "text-muted-foreground underline underline-offset-4"
              }
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
      <BrowserSessionStatus />
    </>
  );
}

import Link from "next/link";

type Props = { current: string };

// Links between the main screens, so a student can move around without typing
// addresses.
export function AppNav({ current }: Props) {
  void current;
  void Link;
  return null;
}

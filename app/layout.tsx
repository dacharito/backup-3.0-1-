import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Познай цената", description: "Познай цената на обяви от българския пазар." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="bg"><body>{children}</body></html>;
}

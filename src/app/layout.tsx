import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Keepa Price History",
  description: "Fetch daily Amazon price history and export to CSV",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

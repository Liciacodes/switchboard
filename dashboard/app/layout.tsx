import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import { LogoMark } from "@/components/LogoMark";
import { LogoutButton } from "@/components/LogoutButton";
import { Nav } from "@/components/Nav";
import { ProvidersStatus } from "@/components/ProvidersStatus";
import { ThemeToggle } from "@/components/ThemeToggle";
import { isDemo } from "@/lib/auth";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains-mono" });

export const metadata: Metadata = {
  title: "Switchboard",
  description: "Switchboard admin dashboard",
};

// Runs before the page paints, so a remembered theme never flashes the other one first.
const applySavedTheme = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme script may set data-theme before React loads; that difference is expected.
    <html lang="en" className={`${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: applySavedTheme }} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <header className="border-b border-line bg-panel">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 sm:px-8">
            <Link href="/" className="flex items-center gap-2.5 rounded-control py-1.5">
              <LogoMark />
              <span className="text-[17px] font-semibold tracking-tight">Switchboard</span>
            </Link>
            {isDemo() && (
              <span
                title="This dashboard shows made-up demo traffic, not real usage."
                className="-ml-5 rounded-full border border-amber/30 bg-amber/10 px-2 py-0.5 text-xs font-medium text-amber"
              >
                Demo data
              </span>
            )}
            {/* On phones the nav drops to its own row under the logo. */}
            <Nav className="order-last -mx-2 w-full sm:order-none sm:mx-0 sm:w-auto" />
            <div className="ml-auto flex items-center gap-3 sm:gap-4">
              <ProvidersStatus />
              <LogoutButton />
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-10">{children}</main>
      </body>
    </html>
  );
}

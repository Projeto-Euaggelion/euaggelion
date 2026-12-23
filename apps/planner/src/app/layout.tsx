import type { Metadata, Viewport } from "next"
import { Geist_Mono, Inter } from "next/font/google"

import { Toaster } from "@euaggelion/ui/components/sonner"
import { TooltipProvider } from "@euaggelion/ui/components/tooltip"
import { ThemeProvider } from "@euaggelion/ui/shell/theme-provider"

import { PlannerShell } from "@/components/planner-shell"
import { ServiceWorker } from "@/components/service-worker"
import { BASE_PATH, EUAGGELION_URL, railApps, railLinks } from "@/lib/links"
import "./globals.css"

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] })
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] })

export const metadata: Metadata = {
  title: { default: "Leitura Bíblica · Euaggelion", template: "%s · Leitura Bíblica" },
  description: "Planos de leitura bíblica: capa a capa, cronológico, misto, por gêneros ou do seu jeito.",
  applicationName: "Leitura Bíblica",
  appleWebApp: { capable: true, title: "Leitura Bíblica", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: `${BASE_PATH}/icon.svg`, type: "image/svg+xml" }],
    apple: `${BASE_PATH}/apple-icon.png`,
  },
}

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
  viewportFit: "cover",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${inter.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
          <TooltipProvider delayDuration={300}>
            <PlannerShell apps={railApps()} links={railLinks()} homeHref={EUAGGELION_URL || "/"}>
              {children}
            </PlannerShell>
          </TooltipProvider>
          {/* No celular, acima da barra de navegação */}
          <Toaster mobileOffset={{ bottom: "calc(5rem + env(safe-area-inset-bottom))" }} />
        </ThemeProvider>
        <ServiceWorker />
      </body>
    </html>
  )
}

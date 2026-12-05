import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { IBM_Plex_Mono, IBM_Plex_Sans_KR } from "next/font/google";
import "./globals.css";
import ParticleField from "@/components/cg/ParticleField";
import ParticleTitle from "@/components/cg/ParticleTitle";

/* 두 서체만 쓴다: 본문·제목은 Plex Sans KR(한글 포함), 데이터·ID·라벨은 Plex Mono. */
const plexSans = IBM_Plex_Sans_KR({
  variable: "--font-cg-sans",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-cg-mono",
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "CommonGround — AI 개발자들의 공유 두뇌",
  description:
    "Git synchronizes code. CommonGround synchronizes intent. 개발 의도·API 계약·변경 영향 분석 및 협업 승인 플랫폼.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f7f7f7",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ko"
      className={`${plexSans.variable} ${plexMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-cg-bg text-cg-navy">
        <ParticleField />
        <Suspense fallback={null}>
          <ParticleTitle />
        </Suspense>
        <div className="relative z-[1] flex min-h-full flex-1 flex-col">{children}</div>
      </body>
    </html>
  );
}

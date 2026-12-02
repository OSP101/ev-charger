import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "แวะชาร์จ — สถานีใกล้ฉันและแผนแบต",
  description: "ผู้ช่วยวางแผนชาร์จ NETA V จากหนองบัวลำภู ผ่าน มข. สู่รามคำแหง พร้อมจุดสำรองและบันทึกออฟไลน์",
  appleWebApp: { capable: true, title: "แวะชาร์จ", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#174e43" };
export default function RootLayout({ children }: {children: React.ReactNode}) {
  return <html lang="th"><body><a className="skip-link" href="#main-content">ข้ามไปเนื้อหา</a>{children}</body></html>;
}

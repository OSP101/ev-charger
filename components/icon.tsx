const paths: Record<string, string> = {
  bolt: "m13 2-9 12h7l-1 8L20 9h-7l1-7Z",
  route: "M5 5a2 2 0 1 0 0 .01M5 7v8a4 4 0 0 0 4 4h6M19 19a2 2 0 1 0 0 .01M19 17V9a4 4 0 0 0-4-4h-4",
  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z",
  history: "M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2",
  settings: "M4 7h16M4 17h16M8 4v6M16 14v6",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  locate: "M12 2v4m0 12v4M2 12h4m12 0h4M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  check: "m5 12 4 4L19 6",
  close: "m6 6 12 12M6 18 18 6",
  external: "M14 3h7v7m0-7L10 14M10 3H3v18h18v-7",
  battery: "M3 7h16v10H3ZM22 10v4M7 10v4m4-4v4",
  cloud: "M7 18a5 5 0 1 1 0-10 6 6 0 0 1 11-1 5.5 5.5 0 0 1 0 11M12 12v9m-3-3 3 3 3-3",
  alert: "m12 3 10 18H2L12 3ZM12 9v5m0 3h.01",
  wifi: "M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8.5 15.5a5.5 5.5 0 0 1 7 0M12 19h.01",
};
export default function Icon({ name, size = 20 }: {name: string; size?: number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] ?? paths.pin}/></svg>;
}

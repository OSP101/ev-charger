import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {name:"แวะชาร์จ — ผู้ช่วยทริป NETA V",short_name:"แวะชาร์จ",lang:"th",start_url:"/",scope:"/",display:"standalone",background_color:"#f5f6f2",theme_color:"#174e43",icons:[{src:"/icon-192.png",sizes:"192x192",type:"image/png",purpose:"any"},{src:"/icon-512.png",sizes:"512x512",type:"image/png",purpose:"any"}]};
}

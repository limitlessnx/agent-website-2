"use client";
import { usePathname } from "next/navigation";
export default function PaymentSurfaceField(){
 const pathname=usePathname();
 return <input type="hidden" name="workspace_surface" value={pathname.startsWith("/portal/")?"portal":"dashboard"}/>;
}

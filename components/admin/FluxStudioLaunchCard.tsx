import { Clapperboard } from "lucide-react";
import { DashboardCard, CardHeader, Button } from "@/components/ui/DashboardPrimitives";

export default function FluxStudioLaunchCard() {
  return <DashboardCard aria-label="Flux Studio workspace">
    <CardHeader title="Flux Studio" description="Internal media production · Limitlessmind Music" />
    <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:12}}>
      <Clapperboard size={28} aria-hidden="true"/>
      <div style={{flex:"1 1 220px",minWidth:0}}>
        <strong>YouTube content studio</strong>
        <p style={{margin:"4px 0",color:"var(--fk-text-muted)"}}>Connect your channel, manage video productions and upload or schedule finished videos.</p>
      </div>
      <Button href="/dashboard/flux-studio">Open Flux Studio</Button>
    </div>
  </DashboardCard>;
}

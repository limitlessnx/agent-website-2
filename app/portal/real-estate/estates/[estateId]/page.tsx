import Page from "@/components/real-estate/EstateDetailsPage";
export const dynamic="force-dynamic";
export default function EstatePage({params}:{params:Promise<{estateId:string}>}) { return <Page params={params} surface="portal"/>; }
